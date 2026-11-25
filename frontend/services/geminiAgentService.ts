import { GoogleGenAI } from '@google/genai';
import {
  DeckState,
  CardRecommendation,
  ManaColor,
  ScryfallCard,
  EdhrecCommanderData,
  EdhrecCardEntry
} from '../types';
import {
  fetchCardsBatch,
  searchCardsByCriteria,
  isColorIdentityLegal
} from './scryfallService';
import { fetchCommanderEdhrecData } from './edhrecService';

/**
 * Safely resolves the API key from process.env.GEMINI_API_KEY or process.env.API_KEY.
 * Throws an explicit "Falta API_KEY" error if missing.
 */
function resolveApiKey(): string {
  let key = '';
  try {
    if (process.env.GEMINI_API_KEY) {
      key = String(process.env.GEMINI_API_KEY).trim();
    }
  } catch {
    // Ignore if process is not defined as a runtime object
  }

  if (!key) {
    try {
      if (process.env.API_KEY) {
        key = String(process.env.API_KEY).trim();
      }
    } catch {
      // Ignore if process is not defined as a runtime object
    }
  }

  if (!key) {
    throw new Error('Falta API_KEY');
  }

  return key;
}

/**
 * Formats any caught error with explicit origin tag ([Fallo en Scryfall] vs [Fallo en Gemini]),
 * status, message, and full error.stack.
 */
function formatTaggedError(
  origin: '[Fallo en Scryfall]' | '[Fallo en Gemini]',
  err: unknown
): { status: string | number; message: string; stack: string; formatted: string } {
  const anyErr = err as Record<string, any> | null;
  const status =
    anyErr?.status ??
    anyErr?.statusCode ??
    anyErr?.code ??
    anyErr?.response?.status ??
    anyErr?.error?.code ??
    'N/A';
  const name = anyErr?.name || 'Error';
  const message =
    anyErr?.message ||
    anyErr?.error?.message ||
    (typeof err === 'string' ? err : 'Error desconocido al comunicarse con el servicio.');
  const stack =
    typeof anyErr?.stack === 'string' && anyErr.stack.trim().length > 0
      ? anyErr.stack
      : '(sin error.stack disponible)';

  return {
    status,
    message,
    stack,
    formatted: `${origin} ${name} (status: ${status}): ${message}\nStack:\n${stack}`
  };
}

const VALID_ROLES = new Set([
  'Rampa',
  'Robo de cartas',
  'Remoción',
  'Limpieza',
  'Sinergia Principal',
  'Tierra',
  'Finisher'
]);

function normalizeRoleCategory(role?: string): CardRecommendation['roleCategory'] {
  if (!role) return 'Sinergia Principal';
  const trimmed = role.trim();
  if (VALID_ROLES.has(trimmed)) {
    return trimmed as CardRecommendation['roleCategory'];
  }
  const lower = trimmed.toLowerCase();
  if (lower.includes('ramp') || lower.includes('acelera') || lower.includes('maná')) return 'Rampa';
  if (lower.includes('robo') || lower.includes('draw')) return 'Robo de cartas';
  if (lower.includes('remoc') || lower.includes('removal')) return 'Remoción';
  if (lower.includes('limp') || lower.includes('wipe')) return 'Limpieza';
  if (lower.includes('tierra') || lower.includes('land')) return 'Tierra';
  if (lower.includes('finish') || lower.includes('cierre')) return 'Finisher';
  return 'Sinergia Principal';
}

function mapEdhrecHeaderToRole(
  header: string,
  typeLine?: string
): CardRecommendation['roleCategory'] {
  const h = header.toLowerCase();
  const t = (typeLine || '').toLowerCase();
  if (h.includes('mana') || h.includes('ramp')) return 'Rampa';
  if (h.includes('land') || t.includes('land')) return 'Tierra';
  if (h.includes('draw')) return 'Robo de cartas';
  if (h.includes('removal')) return 'Remoción';
  if (h.includes('wipe')) return 'Limpieza';
  return 'Sinergia Principal';
}

function compactOracle(card?: ScryfallCard): string {
  if (!card) return 'Sin texto de reglas';
  const raw =
    card.oracle_text ||
    card.card_faces?.map((f) => f.oracle_text).filter(Boolean).join(' // ') ||
    'Sin texto de reglas';
  return raw.replace(/\s+/g, ' ').trim().slice(0, 180);
}

interface ParsedMarkdownOutput {
  cleanText: string;
  detectedObjective?: string;
  parsedRecs: Array<{
    cardName: string;
    roleCategory: CardRecommendation['roleCategory'];
    replacesCardName?: string;
    reason: string;
    synergyMechanic: string;
    isSideboardCandidate?: boolean;
  }>;
  suggestedPrompts: string[];
}

/**
 * Extracts structured card recommendations and follow-up suggestions from Gemini's clean Markdown.
 */
function parseMarkdownRecommendations(
  markdown: string,
  knownCandidateNames: string[],
  sideboardNamesSet: Set<string>,
  deckObjective?: string
): ParsedMarkdownOutput {
  const lines = markdown.split('\n');
  const parsedRecs: ParsedMarkdownOutput['parsedRecs'] = [];
  const seenCardNames = new Set<string>();
  const suggestedPrompts: string[] = [];
  let detectedObjective: string | undefined = undefined;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Optional objective line if Gemini includes one
    const objMatch = line.match(/^(?:[-*]\s*)?\*{0,2}Objetivo(?:\s+detectado)?\*{0,2}\s*:\s*(.+)$/i);
    if (objMatch && objMatch[1]) {
      detectedObjective = objMatch[1].replace(/\*\*/g, '').trim().slice(0, 120);
      continue;
    }

    // Optional follow-up suggestion lines
    const sugMatch = line.match(/^(?:[-*]\s*)?\*{0,2}Sugerencia\s*\d*\*{0,2}\s*:\s*(.+)$/i);
    if (sugMatch && sugMatch[1]) {
      suggestedPrompts.push(sugMatch[1].replace(/\*\*/g, '').trim());
      continue;
    }

    // Structured bullet format:
    // - **Card Name** | Rol: ... | Reemplaza a: ... — Reason...
    const structuredMatch = line.match(
      /^(?:[-*]|\d+\.)\s+\*\*([^*]+)\*\*\s*(?:\|\s*Rol:\s*([^|—\n]+))?(?:\|\s*Reemplaza\s*a:\s*([^|—\n]+))?(?:\s*[—–-]\s*|\s*:\s*|\s*\|\s*)(.+)$/i
    );
    if (structuredMatch) {
      const cardName = structuredMatch[1].trim();
      const roleRaw = structuredMatch[2]?.trim();
      const replacesRaw = structuredMatch[3]?.trim();
      const reasonRaw = structuredMatch[4]?.trim() || 'Alta sinergia con tu comandante y estrategia.';

      if (cardName && !seenCardNames.has(cardName.toLowerCase())) {
        seenCardNames.add(cardName.toLowerCase());
        const cleanReplaces =
          replacesRaw && !/^(ninguna|n\/a|ninguno|none|-)$/i.test(replacesRaw)
            ? replacesRaw.replace(/\*\*/g, '').trim()
            : undefined;

        parsedRecs.push({
          cardName,
          roleCategory: normalizeRoleCategory(roleRaw),
          replacesCardName: cleanReplaces,
          reason: reasonRaw,
          synergyMechanic: deckObjective || roleRaw || 'Sinergia Commander',
          isSideboardCandidate: sideboardNamesSet.has(cardName.toLowerCase())
        });
      }
    }
  }

  // Fallback extraction: look for **Card Name** matches against known candidates or bold bullets
  if (parsedRecs.length === 0) {
    const markdownLower = markdown.toLowerCase();
    for (const candidateName of knownCandidateNames) {
      if (markdownLower.includes(candidateName.toLowerCase()) && !seenCardNames.has(candidateName.toLowerCase())) {
        seenCardNames.add(candidateName.toLowerCase());
        parsedRecs.push({
          cardName: candidateName,
          roleCategory: 'Sinergia Principal',
          reason: `Destacada en el análisis de Urza por su sinergia con el comandante.`,
          synergyMechanic: deckObjective || 'Sinergia EDHREC',
          isSideboardCandidate: sideboardNamesSet.has(candidateName.toLowerCase())
        });
      }
      if (parsedRecs.length >= 6) break;
    }
  }

  // Second fallback: extract any **Card Name** inside bullet lines
  if (parsedRecs.length === 0) {
    for (const rawLine of lines) {
      const m = rawLine.trim().match(/^(?:[-*]|\d+\.)\s+\*\*([^*]{2,50})\*\*(.*)$/);
      if (m) {
        const name = m[1].trim();
        if (!seenCardNames.has(name.toLowerCase()) && !/^(rol|objetivo|sugerencia|reemplaza)/i.test(name)) {
          seenCardNames.add(name.toLowerCase());
          parsedRecs.push({
            cardName: name,
            roleCategory: 'Sinergia Principal',
            reason: m[2].replace(/^[\s:—–-]+/, '').trim() || 'Recomendación sinérgica de Urza.',
            synergyMechanic: deckObjective || 'Sinergia Commander',
            isSideboardCandidate: sideboardNamesSet.has(name.toLowerCase())
          });
        }
      }
      if (parsedRecs.length >= 6) break;
    }
  }

  // Strip helper meta-lines like "Sugerencia:" from conversational text if present
  const cleanDisplayLines = lines.filter(
    (l) => !/^(?:[-*]\s*)?\*{0,2}Sugerencia\s*\d*\*{0,2}\s*:/i.test(l.trim())
  );

  return {
    cleanText: cleanDisplayLines.join('\n').trim() || markdown.trim(),
    detectedObjective,
    parsedRecs,
    suggestedPrompts
  };
}

/**
 * Direct REST fallback using window.fetch without AbortSignal when SDK throws AbortError.
 */
async function callGeminiRestFallback(apiKey: string, prompt: string): Promise<string> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;

  const res = await window.fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [{ text: prompt }]
        }
      ]
    })
  });

  if (!res.ok) {
    let errText = res.statusText;
    try {
      const errJson = await res.json();
      errText = errJson?.error?.message || JSON.stringify(errJson);
    } catch {
      // Ignore non-JSON error body
    }
    const err = new Error(`REST Gemini HTTP ${res.status}: ${errText}`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  const data = await res.json();
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) {
    throw new Error('La respuesta REST de Gemini no contiene candidates[0].content.parts.');
  }

  const text = parts.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join('');
  if (!text.trim()) {
    throw new Error('La respuesta REST de Gemini llegó vacía.');
  }

  return text;
}

export async function askCommanderAgent(params: {
  deckState: DeckState;
  userPrompt: string;
  conversationHistory: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>;
  forceRethink?: boolean;
  excludedCardNames?: string[];
  themeSlug?: string;
}): Promise<{
  agentResponseText: string;
  recommendations: CardRecommendation[];
  suggestedPromptOptions: string[];
  reasonIfEmpty?: string;
  detectedObjective?: string;
  edhrecData?: EdhrecCommanderData;
  error?: string;
}> {
  const commanderName = params.deckState.commander?.name || '';
  const commanderDisplay = commanderName || 'Comandante aún no definido';
  const commanderColors: ManaColor[] = params.deckState.commander?.color_identity || [];
  const colorIdentity = commanderColors.length > 0 ? commanderColors.join(', ') : 'Incoloro (C)';

  const mainboardCards = params.deckState.cards.filter((c) => !c.isSideboard);
  const sideboardCards = params.deckState.cards.filter((c) => c.isSideboard);

  const totalMainboardCards = mainboardCards.reduce((acc, c) => acc + c.quantity, 0);
  const totalSideboardCards = sideboardCards.reduce((acc, c) => acc + c.quantity, 0);
  const isDeckComplete = totalMainboardCards >= 100;

  const currentTotalSpend = mainboardCards.reduce((acc, c) => {
    const p = parseFloat(c.scryfallData?.prices?.usd || '0');
    return acc + (isNaN(p) ? 0 : p * c.quantity);
  }, 0);

  const budgetConstraint = params.deckState.budgetConstraint;
  const isPerCardMode = budgetConstraint.mode === 'per_card';
  const cardsNeeded = Math.max(1, 100 - totalMainboardCards);
  const remainingTotalBudget = Math.max(0, budgetConstraint.maxTotalDeckUsd - currentTotalSpend);
  const effectiveMaxPerCard = isPerCardMode
    ? budgetConstraint.maxPerCardUsd
    : isDeckComplete
      ? Math.max(0.5, Number((budgetConstraint.maxTotalDeckUsd / 100).toFixed(2)))
      : Math.max(0.25, Number((remainingTotalBudget / cardsNeeded).toFixed(2)));

  const existingMainNamesSet = new Set(mainboardCards.map((c) => c.name.toLowerCase()));
  const sideboardNamesSet = new Set(sideboardCards.map((c) => c.name.toLowerCase()));
  const excludedSet = new Set((params.excludedCardNames || []).map((n) => n.toLowerCase()));

  const scryfallErrors: string[] = [];

  // Step 1A: Query EDHREC (isolated try/catch)
  const useBudgetEdhrec = effectiveMaxPerCard <= 3.0;
  let edhrecData: EdhrecCommanderData | undefined = undefined;
  if (commanderName) {
    try {
      edhrecData = await fetchCommanderEdhrecData(commanderName, useBudgetEdhrec, params.themeSlug);
    } catch (err) {
      console.warn('Error consultando EDHREC:', err);
    }
  }

  // Step 1B: Query Scryfall pre-search pool (isolated try/catch for [Fallo en Scryfall])
  let scryfallPoolRaw: ScryfallCard[] = [];
  try {
    scryfallPoolRaw = await searchCardsByCriteria({
      colors: commanderColors,
      budgetMaxUsd: effectiveMaxPerCard,
      limit: 20
    });
  } catch (err) {
    const scryErr = formatTaggedError('[Fallo en Scryfall]', err);
    scryfallErrors.push(scryErr.formatted);
    console.error(scryErr.formatted);
  }

  // Build map of EDHREC metrics by lowercase card name
  const edhrecMetricsMap = new Map<string, EdhrecCardEntry>();
  const edhrecCandidateEntries: EdhrecCardEntry[] = [];

  if (edhrecData?.ok) {
    const combined = [
      ...edhrecData.highSynergyCards,
      ...edhrecData.topCards,
      ...edhrecData.categorizedCards
    ];
    for (const entry of combined) {
      const key = entry.name.toLowerCase();
      if (!edhrecMetricsMap.has(key)) {
        edhrecMetricsMap.set(key, entry);
      }
      if (!existingMainNamesSet.has(key) && !excludedSet.has(key)) {
        if (!edhrecCandidateEntries.some((x) => x.name.toLowerCase() === key)) {
          edhrecCandidateEntries.push(entry);
        }
      }
    }
  }

  // Step 1C: Enrich top 15 EDHREC candidates via Scryfall (isolated try/catch for [Fallo en Scryfall])
  const topEdhrecToVerify = edhrecCandidateEntries.slice(0, 15);
  const verifiedEdhrecCards: Array<{
    entry: EdhrecCardEntry;
    scryfall: ScryfallCard;
    usd: number | null;
  }> = [];

  if (topEdhrecToVerify.length > 0) {
    try {
      const scryfallMatches = await fetchCardsBatch(topEdhrecToVerify.map((e) => e.name));
      for (let i = 0; i < topEdhrecToVerify.length; i++) {
        const scry = scryfallMatches[i];
        if (!scry) continue;
        if (!isColorIdentityLegal(scry.color_identity, commanderColors)) continue;
        const usd = scry.prices?.usd ? parseFloat(scry.prices.usd) : null;
        if (
          budgetConstraint.strictBudgetEnforcement &&
          usd !== null &&
          usd > effectiveMaxPerCard * 1.05
        ) {
          continue;
        }
        verifiedEdhrecCards.push({
          entry: topEdhrecToVerify[i],
          scryfall: scry,
          usd
        });
      }
    } catch (err) {
      const scryErr = formatTaggedError('[Fallo en Scryfall]', err);
      scryfallErrors.push(scryErr.formatted);
      console.error(scryErr.formatted);
    }
  }

  const scryfallBudgetPool = scryfallPoolRaw.filter(
    (c) =>
      !existingMainNamesSet.has(c.name.toLowerCase()) &&
      !excludedSet.has(c.name.toLowerCase())
  );

  // Build compact Top 15 candidate text summary with % synergy and Oracle text
  const top15Lines: string[] = [];
  const knownCandidateNames: string[] = [];

  for (const v of verifiedEdhrecCards.slice(0, 15)) {
    knownCandidateNames.push(v.scryfall.name);
    const priceLabel = v.usd !== null ? `$${v.usd.toFixed(2)}` : 'N/D';
    top15Lines.push(
      `${top15Lines.length + 1}. ${v.scryfall.name} | Sinergia EDHREC: ${
        v.entry.synergy >= 0 ? '+' : ''
      }${v.entry.synergy}% | Precio: ${priceLabel} USD | Oráculo: ${compactOracle(v.scryfall)}`
    );
  }

  if (top15Lines.length < 15) {
    for (const sc of scryfallBudgetPool) {
      if (top15Lines.length >= 15) break;
      if (knownCandidateNames.some((n) => n.toLowerCase() === sc.name.toLowerCase())) continue;
      knownCandidateNames.push(sc.name);
      const priceLabel = sc.prices?.usd ? `$${sc.prices.usd}` : 'N/D';
      top15Lines.push(
        `${top15Lines.length + 1}. ${sc.name} | EDHREC Rank #${
          sc.edhrec_rank || 'N/A'
        } | Precio: ${priceLabel} USD | Oráculo: ${compactOracle(sc)}`
      );
    }
  }

  const top15CandidatesSummary =
    top15Lines.length > 0
      ? top15Lines.join('\n')
      : '(Sin candidatas pre-cargadas; sugiere cartas económicas en identidad ' + colorIdentity + ')';

  const mainboardNamesList =
    mainboardCards.length > 0
      ? mainboardCards.map((c) => `${c.quantity}x ${c.name}`).join(', ')
      : '(Mazo vacío)';

  const sideboardNamesList =
    sideboardCards.length > 0
      ? sideboardCards.map((c) => `${c.quantity}x ${c.name}`).join(', ')
      : '(Sin sideboard)';

  const budgetDirective = isPerCardMode
    ? `Tope máximo por carta: $${budgetConstraint.maxPerCardUsd.toFixed(2)} USD.`
    : `Presupuesto total del mazo: $${budgetConstraint.maxTotalDeckUsd.toFixed(
        2
      )} USD (Gastado: $${currentTotalSpend.toFixed(
        2
      )} USD, Restante: $${remainingTotalBudget.toFixed(
        2
      )} USD para ${cardsNeeded} cartas; promedio máx ~$${effectiveMaxPerCard.toFixed(2)} USD/carta).`;

  const recentConversationSnippet = params.conversationHistory
    .slice(-4)
    .map((h) => `${h.role === 'user' ? 'Jugador' : 'Urza'}: ${h.parts?.[0]?.text || ''}`)
    .join('\n');

  const excludedNote =
    params.excludedCardNames && params.excludedCardNames.length > 0
      ? `NO repitas estas cartas ya sugeridas: ${params.excludedCardNames.join(', ')}.`
      : '';

  // Single compact plain-text prompt asking Gemini for clean Markdown
  const prompt = `Eres Urza, experto en Magic: The Gathering Commander (EDH). Responde en español en Markdown limpio y conversacional.

DATOS DEL MAZO:
- Comandante: ${commanderDisplay} (Identidad: ${colorIdentity}) | Oráculo: ${compactOracle(
    params.deckState.commander || undefined
  )}
- Estrategia actual: ${params.deckState.objective || 'Por definir'}
- Presupuesto: ${budgetDirective}
- Cartas en el mazo actual (${totalMainboardCards}/100): ${mainboardNamesList}
- Cartas en Sideboard (${totalSideboardCards}): ${sideboardNamesList}

TOP 15 CANDIDATAS DE EDHREC / SCRYFALL (% sinergia y oráculo):
${top15CandidatesSummary}

${recentConversationSnippet ? `CONTEXTO RECIENTE:\n${recentConversationSnippet}\n` : ''}PREGUNTA DEL USUARIO:
${
  params.forceRethink
    ? 'Re-recomienda entre 4 y 6 cartas diferentes con nuevas sinergias económicas y explica qué cartas reemplazar del mazo actual.'
    : params.userPrompt
}
${excludedNote}

INSTRUCCIONES DE FORMATO (Markdown limpio):
1. Da primero una breve explicación conversacional y personalizada de cómo se conecta tu estrategia con el comandante y las cartas actuales del mazo (y si falta definir mecánica, pregúntale al usuario qué mecánica desea explotar).
2. Luego lista entre 4 y 6 cartas recomendadas (respetando la identidad ${colorIdentity}, sin duplicar cartas del mazo principal, usando nombres exactos en inglés de Scryfall) usando exactamente este formato por línea:
- **Nombre Exacto en Inglés** | Rol: [Rampa | Robo de cartas | Remoción | Limpieza | Sinergia Principal | Tierra | Finisher] | Reemplaza a: [Nombre de carta del mazo a sacar o Ninguna] — Explicación clara de sinergia con el mazo actual.
3. Si alguna carta del Sideboard encaja mejor en el mazo principal, inclúyela en esa lista.
4. Al final añade 2 o 3 líneas con preguntas de seguimiento usando el formato:
Sugerencia: [pregunta breve en español]`.trim();

  // Step 2: Call Gemini API (isolated try/catch for [Fallo en Gemini])
  let geminiMarkdownText: string | null = null;
  let geminiErrorFormatted: string | null = null;

  try {
    const apiKey = resolveApiKey();
    const ai = new GoogleGenAI({ apiKey, vertexai: true });

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: {
          role: 'user',
          parts: [{ text: prompt }]
        }
      });

      const text = response.text;
      if (!text || !text.trim()) {
        throw new Error('gemini-2.5-flash devolvió una respuesta de texto vacía.');
      }
      geminiMarkdownText = text.trim();
    } catch (sdkErr: any) {
      const errName = String(sdkErr?.name || '');
      const errMsg = String(sdkErr?.message || sdkErr).toLowerCase();
      const isAbort =
        errName === 'AbortError' ||
        errMsg.includes('abort') ||
        errMsg.includes('aborted');

      if (isAbort) {
        console.warn('SDK lanzó AbortError, ejecutando fallback REST con window.fetch...');
        geminiMarkdownText = await callGeminiRestFallback(apiKey, prompt);
      } else {
        throw sdkErr;
      }
    }
  } catch (err) {
    const gemErr = formatTaggedError('[Fallo en Gemini]', err);
    geminiErrorFormatted = gemErr.formatted;
    console.error(gemErr.formatted);
  }

  // Step 3: If Gemini succeeded, parse Markdown & enrich recommended cards with Scryfall
  if (geminiMarkdownText) {
    const parsedMd = parseMarkdownRecommendations(
      geminiMarkdownText,
      knownCandidateNames,
      sideboardNamesSet,
      params.deckState.objective
    );

    const localScryfallMap = new Map<string, ScryfallCard>();
    for (const v of verifiedEdhrecCards) {
      localScryfallMap.set(v.scryfall.name.toLowerCase(), v.scryfall);
    }
    for (const sc of scryfallBudgetPool) {
      localScryfallMap.set(sc.name.toLowerCase(), sc);
    }

    const namesToFetch = parsedMd.parsedRecs
      .map((r) => r.cardName)
      .filter((name) => name && !localScryfallMap.has(name.toLowerCase()));

    if (namesToFetch.length > 0) {
      try {
        const fetched = await fetchCardsBatch(namesToFetch);
        fetched.forEach((sc, idx) => {
          if (sc) {
            localScryfallMap.set(sc.name.toLowerCase(), sc);
            localScryfallMap.set(namesToFetch[idx].toLowerCase(), sc);
          }
        });
      } catch (err) {
        const scryErr = formatTaggedError('[Fallo en Scryfall]', err);
        scryfallErrors.push(scryErr.formatted);
        console.error(scryErr.formatted);
      }
    }

    const enrichedRecs: CardRecommendation[] = [];
    for (const rec of parsedMd.parsedRecs) {
      const scryfallCard = localScryfallMap.get(rec.cardName.toLowerCase());

      if (scryfallCard && !isColorIdentityLegal(scryfallCard.color_identity, commanderColors)) {
        continue;
      }

      const actualPrice = scryfallCard?.prices?.usd ? parseFloat(scryfallCard.prices.usd) : null;
      let compliant = true;
      if (actualPrice !== null) {
        compliant = actualPrice <= effectiveMaxPerCard * 1.05;
      }

      const canonicalName = scryfallCard ? scryfallCard.name : rec.cardName;
      const isInMain = existingMainNamesSet.has(canonicalName.toLowerCase());
      if (isInMain && !rec.isSideboardCandidate) {
        continue;
      }

      const edhrecMetric = edhrecMetricsMap.get(canonicalName.toLowerCase());

      enrichedRecs.push({
        cardName: canonicalName,
        reason: rec.reason,
        synergyMechanic: rec.synergyMechanic,
        estimatedPriceUsd: scryfallCard?.prices?.usd ? `$${scryfallCard.prices.usd}` : 'N/D',
        replacesCardName: rec.replacesCardName,
        roleCategory: rec.roleCategory,
        scryfallData: scryfallCard || undefined,
        budgetCompliant: compliant,
        isSideboardCandidate: rec.isSideboardCandidate,
        edhrecSynergy: edhrecMetric?.synergy,
        edhrecInclusion: edhrecMetric?.inclusion,
        source: edhrecMetric ? 'EDHREC + Scryfall + IA' : 'Scryfall + IA'
      });
    }

    const finalRecs = budgetConstraint.strictBudgetEnforcement
      ? enrichedRecs.filter((r) => r.budgetCompliant !== false)
      : enrichedRecs;

    let finalOutputRecs = finalRecs;
    if (finalOutputRecs.length === 0 && verifiedEdhrecCards.length > 0) {
      finalOutputRecs = verifiedEdhrecCards.slice(0, 5).map((v) => ({
        cardName: v.scryfall.name,
        reason: `Recomendación de EDHREC (+${v.entry.synergy}% sinergia con ${commanderDisplay}) dentro de tu tope de $${effectiveMaxPerCard.toFixed(
          2
        )} USD.`,
        synergyMechanic: v.entry.categoryHeader,
        estimatedPriceUsd: v.usd !== null ? `$${v.usd.toFixed(2)}` : 'N/D',
        roleCategory: mapEdhrecHeaderToRole(v.entry.categoryHeader, v.scryfall.type_line),
        scryfallData: v.scryfall,
        budgetCompliant: true,
        edhrecSynergy: v.entry.synergy,
        edhrecInclusion: v.entry.inclusion,
        source: 'EDHREC + Scryfall'
      }));
    } else if (
      finalOutputRecs.length === 0 &&
      scryfallBudgetPool.length > 0 &&
      budgetConstraint.strictBudgetEnforcement
    ) {
      finalOutputRecs = scryfallBudgetPool.slice(0, 4).map((sc) => ({
        cardName: sc.name,
        reason: `Carta legal en Commander dentro de la identidad (${colorIdentity}) verificada en Scryfall bajo tu tope de $${effectiveMaxPerCard.toFixed(
          2
        )} USD.`,
        synergyMechanic: params.deckState.objective || 'Sinergia de color e interacción EDH',
        estimatedPriceUsd: sc.prices?.usd ? `$${sc.prices.usd}` : 'N/D',
        roleCategory: 'Sinergia Principal' as const,
        scryfallData: sc,
        budgetCompliant: true,
        source: 'Scryfall'
      }));
    }

    const combinedScryfallErr = scryfallErrors.length > 0 ? scryfallErrors.join('\n\n') : undefined;

    return {
      agentResponseText: parsedMd.cleanText,
      recommendations: finalOutputRecs,
      reasonIfEmpty:
        finalOutputRecs.length === 0
          ? `No se encontraron cartas dentro de la identidad (${colorIdentity}) bajo el límite de $${effectiveMaxPerCard.toFixed(
              2
            )} USD.`
          : undefined,
      detectedObjective: parsedMd.detectedObjective,
      edhrecData,
      error: combinedScryfallErr,
      suggestedPromptOptions:
        parsedMd.suggestedPrompts.length > 0
          ? parsedMd.suggestedPrompts.slice(0, 3)
          : [
              'Recomiéndame cartas de rampa y robo económicas',
              '¿Qué arquetipo de EDHREC me recomiendas explotar?',
              'Re-recomendar con un enfoque alternativo'
            ]
    };
  }

  // Gemini failed: report exact [Fallo en Gemini] + any [Fallo en Scryfall] with full error.stack
  const allDiagnostics = [geminiErrorFormatted, ...scryfallErrors]
    .filter(Boolean)
    .join('\n\n---\n\n');

  if (verifiedEdhrecCards.length > 0) {
    const edhrecFallbackRecs: CardRecommendation[] = verifiedEdhrecCards.slice(0, 6).map((v) => ({
      cardName: v.scryfall.name,
      reason: `Alta sinergia EDHREC (+${v.entry.synergy}% sinergia con ${commanderDisplay}, ${v.entry.inclusion}% inclusión) verificada en Scryfall bajo tu presupuesto.`,
      synergyMechanic: v.entry.categoryHeader,
      estimatedPriceUsd: v.usd !== null ? `$${v.usd.toFixed(2)}` : 'N/D',
      roleCategory: mapEdhrecHeaderToRole(v.entry.categoryHeader, v.scryfall.type_line),
      scryfallData: v.scryfall,
      budgetCompliant: true,
      edhrecSynergy: v.entry.synergy,
      edhrecInclusion: v.entry.inclusion,
      source: 'EDHREC + Scryfall'
    }));

    return {
      agentResponseText: `No se pudo generar el análisis conversacional de Gemini, pero obtuve estas recomendaciones verificadas directamente de EDHREC y Scryfall para ${commanderDisplay}:`,
      recommendations: edhrecFallbackRecs,
      edhrecData,
      error: allDiagnostics,
      suggestedPromptOptions: ['Reintentar análisis con Urza IA', 'Re-recomendar desde EDHREC']
    };
  }

  if (scryfallBudgetPool.length > 0) {
    const scryfallFallbackRecs: CardRecommendation[] = scryfallBudgetPool.slice(0, 6).map((sc) => ({
      cardName: sc.name,
      reason: `Carta popular en Commander (EDHREC Rank #${sc.edhrec_rank || 'N/A'}) dentro de la identidad ${colorIdentity} y tu presupuesto.`,
      synergyMechanic: params.deckState.objective || 'Sinergia EDH',
      estimatedPriceUsd: sc.prices?.usd ? `$${sc.prices.usd}` : 'N/D',
      roleCategory: 'Sinergia Principal',
      scryfallData: sc,
      budgetCompliant: true,
      source: 'Scryfall'
    }));

    return {
      agentResponseText: `No se pudo completar la llamada a Gemini, pero consulté Scryfall directamente por popularidad EDHREC dentro de tus colores y presupuesto:`,
      recommendations: scryfallFallbackRecs,
      edhrecData,
      error: allDiagnostics,
      suggestedPromptOptions: ['Reintentar análisis con Urza IA']
    };
  }

  return {
    agentResponseText:
      'No se pudo completar la consulta. Revisa el bloque de diagnóstico para ver qué servicio falló y la traza completa del error.',
    recommendations: [],
    edhrecData,
    reasonIfEmpty: allDiagnostics,
    error: allDiagnostics,
    suggestedPromptOptions: ['Reintentar análisis del mazo', 'Buscar cartas económicas de rampa']
  };
}

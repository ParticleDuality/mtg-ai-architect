import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  DeckState,
  CardRecommendation,
  ManaColor,
  ScryfallCard,
  EdhrecCommanderData,
  EdhrecCardEntry
} from '../types';
import {
  fetchCardsCollection,
  searchByOracleTag,
  searchCardsByCriteria,
  isColorIdentityLegal
} from './scryfallService';
import { fetchCommanderEdhrecData, fetchCommanderAverageDeck } from './edhrecService';
import { analyzeDeckWithSpellbook } from './commanderSpellbookService';
import { analyzeDeckRoleGapsAndFetchCandidates } from './deckRoleAnalyzerService';
import { extractDeckSynergyProfile } from './synergyTagService';
import {
  AgentUsageMetadata,
  isAgentDebugEnabled,
  recordAgentDebugLog
} from './agentDebugLogger';

const GEMINI_MODEL = 'gemini-3-flash-preview';
const AGENT_CACHE_TTL_MS = 8 * 60 * 1000;
const AGENT_CACHE_MAX_ENTRIES = 30;
const MAX_CANDIDATES_IN_PROMPT = 10;
const MAX_ORACLE_CHARS = 100;
const MAX_HISTORY_TURNS = 3;
const MAX_HISTORY_TURN_CHARS = 220;

export interface CommanderAgentResult {
  agentResponseText: string;
  recommendations: CardRecommendation[];
  suggestedPromptOptions: string[];
  reasonIfEmpty?: string;
  detectedObjective?: string;
  edhrecData?: EdhrecCommanderData;
  error?: string;
}

interface CachedAgentEntry {
  expiresAt: number;
  result: CommanderAgentResult;
}

const agentResponseCache = new Map<string, CachedAgentEntry>();
const inFlightAgentRequests = new Map<string, Promise<CommanderAgentResult>>();

function buildAgentCacheKey(params: {
  deckState: DeckState;
  userPrompt: string;
  themeSlug?: string;
}): string {
  const cmdr = params.deckState.commander?.name?.toLowerCase() || 'none';
  const cardsSig = params.deckState.cards
    .map((c) => `${c.isSideboard ? 'S' : 'M'}:${c.quantity}x${c.name.toLowerCase()}`)
    .sort()
    .join('|');
  const b = params.deckState.budgetConstraint;
  const budgetSig = `${b.mode}:${b.maxPerCardUsd}:${b.maxTotalDeckUsd}:${b.strictBudgetEnforcement}`;
  const objective = (params.deckState.objective || '').trim().toLowerCase();
  const prompt = params.userPrompt.trim().toLowerCase();
  return `${cmdr}::${budgetSig}::${objective}::${params.themeSlug || ''}::${prompt}::${cardsSig}`;
}

function getCachedAgentResult(key: string): CommanderAgentResult | null {
  const entry = agentResponseCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    agentResponseCache.delete(key);
    return null;
  }
  return entry.result;
}

function setCachedAgentResult(key: string, result: CommanderAgentResult): void {
  if (agentResponseCache.size >= AGENT_CACHE_MAX_ENTRIES) {
    const oldestKey = agentResponseCache.keys().next().value;
    if (oldestKey) agentResponseCache.delete(oldestKey);
  }
  agentResponseCache.set(key, {
    expiresAt: Date.now() + AGENT_CACHE_TTL_MS,
    result
  });
}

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

function compactOracle(card?: ScryfallCard, maxChars: number = MAX_ORACLE_CHARS): string {
  if (!card) return 'Sin texto de reglas';
  const raw =
    card.oracle_text ||
    card.card_faces?.map((f) => f.oracle_text).filter(Boolean).join(' // ') ||
    'Sin texto de reglas';
  const normalized = raw.replace(/\s+/g, ' ').trim();
  return normalized.length > maxChars ? `${normalized.slice(0, maxChars - 1)}…` : normalized;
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

  const matchedCardLineIndices = new Set<number>();

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx].trim();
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
      matchedCardLineIndices.add(lineIdx);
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

  // Strip helper meta-lines ("Sugerencia:") and structured card bullets (already rendered as visual cards below)
  const cleanDisplayLines = lines.filter((l, idx) => {
    const trimmed = l.trim();
    if (/^(?:[-*]\s*)?\*{0,2}Sugerencia\s*\d*\*{0,2}\s*:/i.test(trimmed)) return false;
    if (parsedRecs.length > 0 && matchedCardLineIndices.has(idx)) return false;
    return true;
  });

  const cleanText = cleanDisplayLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();

  return {
    cleanText:
      cleanText ||
      (parsedRecs.length > 0
        ? 'Aquí tienes mis recomendaciones principales para potenciar tu mazo:'
        : markdown.trim()),
    detectedObjective,
    parsedRecs,
    suggestedPrompts
  };
}

/**
 * Direct REST fallback using window.fetch without AbortSignal when SDK throws AbortError.
 */
async function callGeminiRestFallback(
  _apiKey: string,
  prompt: string
): Promise<{ text: string; usageMetadata?: AgentUsageMetadata }> {
  const endpoint = `https://aiplatform.googleapis.com/v1beta1/publishers/google/models/${GEMINI_MODEL}:generateContent`;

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
      ],
      generationConfig: {
        maxOutputTokens: 2048,
        temperature: 0.4,
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.LOW
        }
      }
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

  return {
    text,
    usageMetadata: data?.usageMetadata
  };
}

export async function askCommanderAgent(params: {
  deckState: DeckState;
  userPrompt: string;
  conversationHistory: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>;
  forceRethink?: boolean;
  excludedCardNames?: string[];
  themeSlug?: string;
  source?: 'chat' | 'recommendations';
  swapMode?: boolean;
}): Promise<CommanderAgentResult> {
  const source = params.source || 'chat';
  const explicitSwapIntent =
    Boolean(params.swapMode) ||
    /\b(swap|swaps|corte|cortes|reemplaz|sacar|quitar|cambiar cartas|optimiz)\b/i.test(
      params.userPrompt
    );
  const startedAt = performance.now();
  const commanderDisplay = params.deckState.commander?.name || 'Comandante aún no definido';
  const canUseCache =
    !params.forceRethink && (!params.excludedCardNames || params.excludedCardNames.length === 0);
  const cacheKey = `${explicitSwapIntent ? 'SWAP' : 'ADD'}::${buildAgentCacheKey({
    deckState: params.deckState,
    userPrompt: params.userPrompt,
    themeSlug: params.themeSlug
  })}`;

  if (canUseCache) {
    const cached = getCachedAgentResult(cacheKey);
    if (cached) {
      if (isAgentDebugEnabled()) {
        recordAgentDebugLog({
          id: `dbg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: new Date().toLocaleTimeString(),
          source,
          model: GEMINI_MODEL,
          userPrompt: params.userPrompt,
          commander: commanderDisplay,
          forceRethink: false,
          cacheHit: true,
          deduped: false,
          status: 'ok',
          durationMs: Math.round(performance.now() - startedAt),
          timings: { edhrecMs: 0, scryfallMs: 0, geminiMs: 0, enrichMs: 0 },
          edhrec: {
            ok: Boolean(cached.edhrecData?.ok),
            url: cached.edhrecData?.url,
            candidatesCount: cached.edhrecData?.categorizedCards?.length || 0,
            error: cached.edhrecData?.errorMessage
          },
          scryfall: { poolCount: 0, verifiedEdhrecCount: 0, errors: [] },
          prompt: { charLength: 0, approxTokens: 0, text: '' },
          parsing: {
            parsedCount: cached.recommendations.length,
            finalCount: cached.recommendations.length,
            filteredOut: []
          }
        });
      }
      return cached;
    }

    const existingInFlight = inFlightAgentRequests.get(cacheKey);
    if (existingInFlight) {
      const result = await existingInFlight;
      if (isAgentDebugEnabled()) {
        recordAgentDebugLog({
          id: `dbg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: new Date().toLocaleTimeString(),
          source,
          model: GEMINI_MODEL,
          userPrompt: params.userPrompt,
          commander: commanderDisplay,
          forceRethink: false,
          cacheHit: true,
          deduped: true,
          status: result.error ? 'fallback' : 'ok',
          durationMs: Math.round(performance.now() - startedAt),
          timings: { edhrecMs: 0, scryfallMs: 0, geminiMs: 0, enrichMs: 0 },
          edhrec: {
            ok: Boolean(result.edhrecData?.ok),
            url: result.edhrecData?.url,
            candidatesCount: result.edhrecData?.categorizedCards?.length || 0
          },
          scryfall: { poolCount: 0, verifiedEdhrecCount: 0, errors: [] },
          prompt: { charLength: 0, approxTokens: 0, text: '' },
          parsing: {
            parsedCount: result.recommendations.length,
            finalCount: result.recommendations.length,
            filteredOut: []
          }
        });
      }
      return result;
    }
  }

  const executionPromise = runCommanderAgentRequest(
    { ...params, swapMode: explicitSwapIntent },
    source,
    startedAt,
    canUseCache,
    cacheKey
  );

  if (canUseCache) {
    inFlightAgentRequests.set(cacheKey, executionPromise);
  }

  try {
    return await executionPromise;
  } finally {
    if (canUseCache) {
      inFlightAgentRequests.delete(cacheKey);
    }
  }
}

async function runCommanderAgentRequest(
  params: {
    deckState: DeckState;
    userPrompt: string;
    conversationHistory: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>;
    forceRethink?: boolean;
    excludedCardNames?: string[];
    themeSlug?: string;
    source?: 'chat' | 'recommendations';
    swapMode?: boolean;
  },
  source: 'chat' | 'recommendations',
  startedAt: number,
  canUseCache: boolean,
  cacheKey: string
): Promise<CommanderAgentResult> {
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
  let edhrecMs = 0;
  let scryfallMs = 0;
  let geminiMs = 0;
  let enrichMs = 0;

  // Step 1A & 1B: Query EDHREC, Average Deck, Scryfall pool, Commander Spellbook, Scryfall otag: role gaps & Commander mechanics in parallel
  const useBudgetEdhrec = effectiveMaxPerCard <= 3.0;
  let edhrecData: EdhrecCommanderData | undefined = undefined;
  let scryfallPoolRaw: ScryfallCard[] = [];
  const synergyProfile = extractDeckSynergyProfile(
    params.deckState.commander,
    params.deckState.objective
  );

  const preAiStart = performance.now();
  const mechanicStart = performance.now();
  let mechanicSearchMs = 0;
  let mechanicSearchError: string | undefined = undefined;

  const [
    edhrecSettled,
    averageDeckBenchmark,
    scryfallPoolSettled,
    spellbookAnalysis,
    roleGapAnalysis,
    mechanicCandidatesRaw
  ] = await Promise.all([
    commanderName
      ? fetchCommanderEdhrecData(commanderName, useBudgetEdhrec, params.themeSlug).catch((err) => {
          console.warn('Error consultando EDHREC:', err);
          return undefined;
        })
      : Promise.resolve(undefined),
    commanderName
      ? fetchCommanderAverageDeck(commanderName, useBudgetEdhrec)
      : Promise.resolve({ ok: false, cached: false, durationMs: 0 }),
    searchCardsByCriteria({
      colors: commanderColors,
      budgetMaxUsd: effectiveMaxPerCard,
      limit: 14
    }).catch((err) => {
      const scryErr = formatTaggedError('[Fallo en Scryfall]', err);
      scryfallErrors.push(scryErr.formatted);
      console.error(scryErr.formatted);
      return [] as ScryfallCard[];
    }),
    analyzeDeckWithSpellbook(params.deckState),
    analyzeDeckRoleGapsAndFetchCandidates({
      mainboardCards,
      commanderColors,
      budgetMaxUsd: effectiveMaxPerCard,
      existingMainNamesSet,
      excludedSet
    }),
    synergyProfile.combinedClause
      ? searchByOracleTag({
          otag: synergyProfile.combinedClause,
          colors: commanderColors,
          budgetMaxUsd: effectiveMaxPerCard,
          limit: 10
        })
          .then((cards) => {
            mechanicSearchMs = Math.round(performance.now() - mechanicStart);
            return cards;
          })
          .catch((err: any) => {
            mechanicSearchMs = Math.round(performance.now() - mechanicStart);
            mechanicSearchError = err?.message || String(err);
            return [] as ScryfallCard[];
          })
      : Promise.resolve([] as ScryfallCard[])
  ]);

  edhrecData = edhrecSettled;
  scryfallPoolRaw = scryfallPoolSettled;
  edhrecMs = Math.round(performance.now() - preAiStart);
  const scryfallStart = performance.now();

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

  // Step 1C: Enrich top EDHREC candidates via Scryfall (isolated try/catch for [Fallo en Scryfall])
  const topEdhrecToVerify = edhrecCandidateEntries.slice(0, MAX_CANDIDATES_IN_PROMPT);
  const verifiedEdhrecCards: Array<{
    entry: EdhrecCardEntry;
    scryfall: ScryfallCard;
    usd: number | null;
  }> = [];

  if (topEdhrecToVerify.length > 0) {
    try {
      const scryfallMap = await fetchCardsCollection(topEdhrecToVerify.map((e) => e.name));
      for (let i = 0; i < topEdhrecToVerify.length; i++) {
        const entryNameLower = topEdhrecToVerify[i].name.toLowerCase();
        const scry =
          scryfallMap.get(`name:${entryNameLower}`) ||
          scryfallMap.get(entryNameLower) ||
          scryfallMap.get(entryNameLower.split('//')[0].trim());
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
  scryfallMs = Math.round(performance.now() - scryfallStart);

  const scryfallBudgetPool = scryfallPoolRaw.filter(
    (c) =>
      !existingMainNamesSet.has(c.name.toLowerCase()) &&
      !excludedSet.has(c.name.toLowerCase())
  );

  // Build compact Top 10 candidate text summary with % synergy and compact Oracle text
  const topCandidateLines: string[] = [];
  const knownCandidateNames: string[] = [];

  for (const v of verifiedEdhrecCards.slice(0, MAX_CANDIDATES_IN_PROMPT)) {
    knownCandidateNames.push(v.scryfall.name);
    const priceLabel = v.usd !== null ? `$${v.usd.toFixed(2)}` : 'N/D';
    topCandidateLines.push(
      `${topCandidateLines.length + 1}. ${v.scryfall.name} | EDHREC ${
        v.entry.synergy >= 0 ? '+' : ''
      }${v.entry.synergy}% | ${priceLabel} | ${compactOracle(v.scryfall)}`
    );
  }

  if (topCandidateLines.length < MAX_CANDIDATES_IN_PROMPT) {
    for (const sc of scryfallBudgetPool) {
      if (topCandidateLines.length >= MAX_CANDIDATES_IN_PROMPT) break;
      if (knownCandidateNames.some((n) => n.toLowerCase() === sc.name.toLowerCase())) continue;
      knownCandidateNames.push(sc.name);
      const priceLabel = sc.prices?.usd ? `$${sc.prices.usd}` : 'N/D';
      topCandidateLines.push(
        `${topCandidateLines.length + 1}. ${sc.name} | Rank #${
          sc.edhrec_rank || 'N/A'
        } | ${priceLabel} | ${compactOracle(sc)}`
      );
    }
  }

  const topCandidatesSummary =
    topCandidateLines.length > 0
      ? topCandidateLines.join('\n')
      : '(Sin candidatas pre-cargadas; sugiere cartas económicas en identidad ' + colorIdentity + ')';

  const mainboardNamesList =
    mainboardCards.length > 0
      ? mainboardCards.map((c) => `${c.quantity > 1 ? `${c.quantity}x ` : ''}${c.name}`).join(', ')
      : '(Mazo vacío)';

  const sideboardNamesList =
    sideboardCards.length > 0
      ? sideboardCards.map((c) => `${c.quantity > 1 ? `${c.quantity}x ` : ''}${c.name}`).join(', ')
      : '(Sin sideboard)';

  const budgetDirective = isPerCardMode
    ? `Tope por carta: $${budgetConstraint.maxPerCardUsd.toFixed(2)} USD.`
    : `Presupuesto total: $${budgetConstraint.maxTotalDeckUsd.toFixed(2)} USD (Gastado: $${currentTotalSpend.toFixed(
        2
      )}, Restante: $${remainingTotalBudget.toFixed(2)} para ${cardsNeeded} cartas; prom ~$${effectiveMaxPerCard.toFixed(
        2
      )}/carta).`;

  const recentConversationSnippet = params.conversationHistory
    .slice(-MAX_HISTORY_TURNS)
    .map((h) => {
      const raw = (h.parts?.[0]?.text || '').replace(/\s+/g, ' ').trim();
      const clipped =
        raw.length > MAX_HISTORY_TURN_CHARS ? `${raw.slice(0, MAX_HISTORY_TURN_CHARS - 1)}…` : raw;
      return `${h.role === 'user' ? 'Jugador' : 'Urza'}: ${clipped}`;
    })
    .join('\n');

  const excludedNote =
    params.excludedCardNames && params.excludedCardNames.length > 0
      ? `NO repitas: ${params.excludedCardNames.join(', ')}.`
      : '';

  const spellbookLines: string[] = [];
  if (spellbookAnalysis.ok) {
    if (spellbookAnalysis.bracket) {
      spellbookLines.push(`- Bracket estimado (Spellbook): ${spellbookAnalysis.bracket.label}`);
    }
    if (spellbookAnalysis.protectedCardNames.length > 0) {
      spellbookLines.push(
        `- Piezas de combo activas (NO sugerir sacar): ${spellbookAnalysis.protectedCardNames.join(', ')}`
      );
    }
    if (spellbookAnalysis.almostIncludedCombos.length > 0) {
      const almostStr = spellbookAnalysis.almostIncludedCombos
        .slice(0, 3)
        .map(
          (c) =>
            `${c.missingCardName} (completa combo con ${c.existingCards.join(' + ')}${
              c.produces.length > 0 ? ` -> ${c.produces[0]}` : ''
            })`
        )
        .join('; ');
      spellbookLines.push(`- Combos a 1 carta de completarse: ${almostStr}`);
    }
  }

  const roleGapLines: string[] = [];
  const rc = roleGapAnalysis.counts;
  roleGapLines.push(
    `- Pilares actuales aprox.: Tierras ${rc.lands}, Rampa ${rc.ramp}, Robo ${rc.draw}, Remoción ${rc.removal}, Limpiezas ${rc.boardWipe}, Protección ${rc.protection}`
  );
  if (roleGapAnalysis.gaps.length > 0) {
    roleGapLines.push(
      `- Brechas prioritarias: ${roleGapAnalysis.gaps
        .slice(0, 3)
        .map((g) => `${g.label} (${g.currentCount}/${g.targetCount})`)
        .join(', ')}`
    );
  }
  if (roleGapAnalysis.roleCandidates.length > 0) {
    const otagStr = roleGapAnalysis.roleCandidates
      .map(
        (c) =>
          `${c.card.name} [${c.roleLabel}, ${c.card.prices?.usd ? `$${c.card.prices.usd}` : 'N/D'}]`
      )
      .join(', ');
    roleGapLines.push(`- Candidatas Scryfall otag para brechas: ${otagStr}`);
  }

  const mechanicCandidates = mechanicCandidatesRaw
    .filter(
      (c) =>
        !existingMainNamesSet.has(c.name.toLowerCase()) &&
        !excludedSet.has(c.name.toLowerCase()) &&
        !knownCandidateNames.some((n) => n.toLowerCase() === c.name.toLowerCase())
    )
    .slice(0, 4);

  // Compare user's mainboard type proportions against EDHREC Average Deck
  const notableAvgDeltas: string[] = [];
  if (averageDeckBenchmark.ok && averageDeckBenchmark.counts) {
    const userTypes = {
      creature: 0,
      instant: 0,
      sorcery: 0,
      artifact: 0,
      enchantment: 0,
      planeswalker: 0,
      land: 0
    };
    for (const c of mainboardCards) {
      const cat = (c.category || 'Other').toLowerCase();
      if (cat in userTypes) {
        userTypes[cat as keyof typeof userTypes] += c.quantity;
      }
    }
    const labels: Array<[keyof typeof userTypes, string]> = [
      ['creature', 'Criaturas'],
      ['instant', 'Instantáneos'],
      ['sorcery', 'Conjuros'],
      ['artifact', 'Artefactos'],
      ['enchantment', 'Encantamientos'],
      ['land', 'Tierras']
    ];
    for (const [key, label] of labels) {
      const avgVal = averageDeckBenchmark.counts[key];
      const userVal = userTypes[key];
      const diff = userVal - avgVal;
      if (Math.abs(diff) >= 4) {
        notableAvgDeltas.push(`${label}: ${userVal} vs ${avgVal} prom (${diff > 0 ? `+${diff}` : diff})`);
      }
    }
  }

  const phase2Lines: string[] = [];
  if (notableAvgDeltas.length > 0) {
    phase2Lines.push(`- Desviaciones frente al mazo promedio: ${notableAvgDeltas.join(', ')}`);
  }
  if (mechanicCandidates.length > 0) {
    const mechStr = mechanicCandidates
      .map((c) => `${c.name} (${c.prices?.usd ? `$${c.prices.usd}` : 'N/D'})`)
      .join(', ');
    phase2Lines.push(
      `- Joyas por mecánica (${synergyProfile.tags.map((t) => t.label).join(', ')}): ${mechStr}`
    );
  }

  const preAiInsightsBlock = [...spellbookLines, ...roleGapLines, ...phase2Lines].join('\n');

  // Compact plain-text prompt asking Gemini for clean Markdown
  const prompt = `Eres Urza, experto en MTG Commander (EDH). Responde en español en Markdown limpio y conciso.

MAZO:
- Comandante: ${commanderDisplay} (${colorIdentity}) | ${compactOracle(params.deckState.commander || undefined, 140)}
- Estrategia: ${params.deckState.objective || 'Por definir'}
- Presupuesto: ${budgetDirective}
- Principal (${totalMainboardCards}/100): ${mainboardNamesList}
- Sideboard (${totalSideboardCards}): ${sideboardNamesList}

DIAGNÓSTICO PRE-IA (SPELLBOOK + SCRYFALL OTAG):
${preAiInsightsBlock}

CANDIDATAS EDHREC/SCRYFALL:
${topCandidatesSummary}

${recentConversationSnippet ? `CONTEXTO RECIENTE:\n${recentConversationSnippet}\n` : ''}CONSULTA:
${
  params.forceRethink
    ? 'Recomienda nuevamente 4-6 cartas diferentes con nuevas sinergias económicas y explica qué reemplazar.'
    : params.userPrompt
}
${excludedNote}

FORMATO:
1. Explicación breve y directa conectando con el comandante y el mazo (sin repetir la lista de cartas aquí).
2. Lista 4-6 cartas (identidad ${colorIdentity}, sin duplicar el mazo principal, nombre exacto en inglés) usando exactamente este formato por línea:
- **Nombre Exacto en Inglés** | Rol: [Rampa | Robo de cartas | Remoción | Limpieza | Sinergia Principal | Tierra | Finisher] | Reemplaza a: [${
  params.swapMode
    ? 'Nombre EXACTO de una carta del mazo principal a sacar (NUNCA el comandante, NUNCA piezas de combo protegidas)'
    : 'Ninguna'
}] — Explicación breve de sinergia.
3. ${
  params.swapMode
    ? `MODO SWAPS 1 A 1 ACTIVO: cada carta sugerida DEBE indicar en "Reemplaza a:" una carta real del mazo principal actual. NO sugieras sacar tierras ni debilitar la base de maná (actualmente ${rc.lands} tierras) salvo que el mazo supere 40 tierras.`
    : `MODO ADICIONES: NO sugieras sacar cartas del mazo (escribe siempre "Reemplaza a: Ninguna"). NO debilites la base de maná (actualmente ${rc.lands} tierras).`
}
4. Si alguna carta del Sideboard encaja mejor en el principal, inclúyela.
5. Añade 2-3 botones de seguimiento redactados SIEMPRE en primera persona como una petición directa y concreta del jugador hacia ti (UNA sola intención por línea, NUNCA preguntas con "o" ni dirigidas al jugador; ej. "Sugiéreme 4 cartas económicas de protección" o "Busca opciones de robo de cartas para mi estrategia") usando exactamente el formato:
Sugerencia: [petición directa del jugador en español]`.trim();

  // Step 2: Call Gemini API (isolated try/catch for [Fallo en Gemini])
  let geminiMarkdownText: string | null = null;
  let geminiErrorFormatted: string | null = null;
  let quotaExceededMessage: string | null = null;
  let usageMetadata: AgentUsageMetadata | undefined = undefined;

  const geminiStart = performance.now();
  try {
    const apiKey = resolveApiKey();
    const ai = new GoogleGenAI({ apiKey, vertexai: true });

    try {
      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: {
          role: 'user',
          parts: [{ text: prompt }]
        },
        config: {
          maxOutputTokens: 2048,
          temperature: 0.4,
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW
          }
        }
      });

      usageMetadata = response.usageMetadata
        ? {
            promptTokenCount: response.usageMetadata.promptTokenCount,
            candidatesTokenCount: response.usageMetadata.candidatesTokenCount,
            thoughtsTokenCount: response.usageMetadata.thoughtsTokenCount,
            totalTokenCount: response.usageMetadata.totalTokenCount
          }
        : undefined;

      const text = response.text;
      if (!text || !text.trim()) {
        throw new Error(`${GEMINI_MODEL} devolvió una respuesta de texto vacía.`);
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
        const restRes = await callGeminiRestFallback(apiKey, prompt);
        geminiMarkdownText = restRes.text.trim();
        usageMetadata = restRes.usageMetadata;
      } else {
        throw sdkErr;
      }
    }
  } catch (err: any) {
    const status = err?.status ?? err?.statusCode ?? err?.code;
    const rawMessage = String(err?.message || '');
    if (status === 429 || rawMessage.includes('QUOTA_EXCEEDED')) {
      let friendly =
        'Has alcanzado el límite temporal de consultas al asistente IA. Mientras se renueva tu cuota, puedes seguir usando las recomendaciones gratuitas de EDHREC y Scryfall.';
      try {
        const jsonStart = rawMessage.indexOf('{');
        if (jsonStart !== -1) {
          const parsed = JSON.parse(rawMessage.slice(jsonStart));
          if (parsed?.message) friendly = parsed.message;
        }
      } catch {
        // Keep default friendly message
      }
      quotaExceededMessage = friendly;
      geminiErrorFormatted = `[Cuota alcanzada (429)] ${friendly}`;
    } else {
      const gemErr = formatTaggedError('[Fallo en Gemini]', err);
      geminiErrorFormatted = gemErr.formatted;
      console.error(gemErr.formatted);
    }
  }
  geminiMs = Math.round(performance.now() - geminiStart);

  const emitDebug = (
    status: 'ok' | 'fallback' | 'error',
    parsedCount: number,
    finalCount: number,
    filteredOut: Array<{ cardName: string; reason: string }>,
    errorText?: string
  ) => {
    if (!isAgentDebugEnabled()) return;
    recordAgentDebugLog({
      id: `dbg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toLocaleTimeString(),
      source,
      model: GEMINI_MODEL,
      userPrompt: params.userPrompt,
      commander: commanderDisplay,
      forceRethink: Boolean(params.forceRethink),
      cacheHit: false,
      deduped: false,
      status,
      durationMs: Math.round(performance.now() - startedAt),
      timings: { edhrecMs, scryfallMs, geminiMs, enrichMs },
      edhrec: {
        ok: Boolean(edhrecData?.ok),
        url: edhrecData?.url,
        candidatesCount: edhrecCandidateEntries.length,
        error: edhrecData?.errorMessage
      },
      scryfall: {
        poolCount: scryfallBudgetPool.length,
        verifiedEdhrecCount: verifiedEdhrecCards.length,
        errors: scryfallErrors
      },
      preAiCuration: {
        spellbook: {
          ok: spellbookAnalysis.ok,
          cached: spellbookAnalysis.cached,
          durationMs: spellbookAnalysis.durationMs,
          bracket: spellbookAnalysis.bracket?.label,
          includedCombosCount: spellbookAnalysis.includedCombos.length,
          protectedCards: spellbookAnalysis.protectedCardNames,
          almostCombos: spellbookAnalysis.almostIncludedCombos.map((c) => ({
            missingCardName: c.missingCardName,
            existingCards: c.existingCards,
            produces: c.produces
          })),
          error: spellbookAnalysis.error
        },
        roleGaps: {
          durationMs: roleGapAnalysis.durationMs,
          counts: roleGapAnalysis.counts,
          gaps: roleGapAnalysis.gaps.map((g) => ({
            label: g.label,
            otag: g.otag,
            currentCount: g.currentCount,
            targetCount: g.targetCount
          })),
          candidates: roleGapAnalysis.roleCandidates.map((c) => ({
            roleLabel: c.roleLabel,
            name: c.card.name,
            priceUsd: c.card.prices?.usd
          })),
          errors: roleGapAnalysis.errors
        },
        averageDeck: {
          ok: averageDeckBenchmark.ok,
          cached: averageDeckBenchmark.cached,
          durationMs: averageDeckBenchmark.durationMs,
          notableDeltas: notableAvgDeltas,
          error: averageDeckBenchmark.errorMessage
        },
        mechanicSearch: {
          durationMs: mechanicSearchMs,
          source: synergyProfile.source,
          tags: synergyProfile.tags.map((t) => t.label),
          candidates: mechanicCandidates.map((c) => ({
            name: c.name,
            priceUsd: c.prices?.usd
          })),
          error: mechanicSearchError
        }
      },
      prompt: {
        charLength: prompt.length,
        approxTokens: Math.ceil(prompt.length / 4),
        text: prompt
      },
      usageMetadata,
      rawGeminiText: geminiMarkdownText || undefined,
      parsing: {
        parsedCount,
        finalCount,
        filteredOut
      },
      error: errorText
    });
  };

  // Step 3: If Gemini succeeded, parse Markdown & enrich recommended cards with Scryfall
  if (geminiMarkdownText) {
    const enrichStart = performance.now();
    const parsedMd = parseMarkdownRecommendations(
      geminiMarkdownText,
      knownCandidateNames,
      sideboardNamesSet,
      params.deckState.objective
    );

    const localScryfallMap = new Map<string, ScryfallCard>();
    // Reuse already-loaded Scryfall data from deck/sideboard, EDHREC verified pool, and Scryfall budget pool
    for (const dc of params.deckState.cards) {
      if (dc.scryfallData) {
        localScryfallMap.set(dc.name.toLowerCase(), dc.scryfallData);
        localScryfallMap.set(dc.scryfallData.name.toLowerCase(), dc.scryfallData);
      }
    }
    for (const v of verifiedEdhrecCards) {
      localScryfallMap.set(v.scryfall.name.toLowerCase(), v.scryfall);
    }
    for (const sc of scryfallBudgetPool) {
      localScryfallMap.set(sc.name.toLowerCase(), sc);
    }
    for (const rcItem of roleGapAnalysis.roleCandidates) {
      localScryfallMap.set(rcItem.card.name.toLowerCase(), rcItem.card);
    }
    for (const mc of mechanicCandidates) {
      localScryfallMap.set(mc.name.toLowerCase(), mc);
    }

    const namesToFetch = parsedMd.parsedRecs
      .map((r) => r.cardName)
      .filter((name) => name && !localScryfallMap.has(name.toLowerCase()));

    if (namesToFetch.length > 0) {
      try {
        const fetchedMap = await fetchCardsCollection(namesToFetch);
        for (const requestedName of namesToFetch) {
          const lower = requestedName.toLowerCase();
          const sc =
            fetchedMap.get(`name:${lower}`) ||
            fetchedMap.get(lower) ||
            fetchedMap.get(lower.split('//')[0].trim());
          if (sc) {
            localScryfallMap.set(sc.name.toLowerCase(), sc);
            localScryfallMap.set(lower, sc);
          }
        }
      } catch (err) {
        const scryErr = formatTaggedError('[Fallo en Scryfall]', err);
        scryfallErrors.push(scryErr.formatted);
        console.error(scryErr.formatted);
      }
    }

    const enrichedRecs: CardRecommendation[] = [];
    const filteredOut: Array<{ cardName: string; reason: string }> = [];

    for (const rec of parsedMd.parsedRecs) {
      const scryfallCard = localScryfallMap.get(rec.cardName.toLowerCase());

      if (scryfallCard && !isColorIdentityLegal(scryfallCard.color_identity, commanderColors)) {
        filteredOut.push({ cardName: rec.cardName, reason: 'identidad de color ilegal' });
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
        filteredOut.push({ cardName: canonicalName, reason: 'ya está en el mazo principal' });
        continue;
      }

      const edhrecMetric = edhrecMetricsMap.get(canonicalName.toLowerCase());

      // Validate outgoing card against actual mainboard (prevent hallucinated or commander cuts)
      let validatedReplacesName: string | undefined = undefined;
      let replacesCardData: ScryfallCard | undefined = undefined;
      let manaBaseWarning: string | undefined = undefined;

      if (params.swapMode && rec.replacesCardName) {
        const outgoingCard = mainboardCards.find(
          (c) =>
            !c.isCommander &&
            c.name.toLowerCase() !== commanderName.toLowerCase() &&
            c.name.toLowerCase() === rec.replacesCardName!.toLowerCase()
        );
        if (outgoingCard) {
          validatedReplacesName = outgoingCard.name;
          replacesCardData = outgoingCard.scryfallData;

          const outType = (outgoingCard.scryfallData?.type_line || '').toLowerCase();
          const outOracle = (outgoingCard.scryfallData?.oracle_text || '').toLowerCase();
          const inType = (scryfallCard?.type_line || '').toLowerCase();
          const isOutgoingLand = outType.includes('land') || outgoingCard.category === 'Land';
          const isIncomingLand = inType.includes('land') || rec.roleCategory === 'Tierra';
          const isOutgoingRamp =
            !isOutgoingLand &&
            /add \{[wubrgc]\}|add one mana|search your library for a .*land/i.test(outOracle);

          if (isOutgoingLand && !isIncomingLand) {
            manaBaseWarning = `Este cambio retira una tierra (${outgoingCard.name}) y dejaría el mazo con ${Math.max(
              0,
              rc.lands - 1
            )} tierras.`;
          } else if (isOutgoingRamp && rec.roleCategory !== 'Rampa' && !isIncomingLand && rc.ramp <= 8) {
            manaBaseWarning = `Este cambio retira una fuente de rampa (${outgoingCard.name}) con una base de aceleración ajustada.`;
          }
        }
      }

      enrichedRecs.push({
        cardName: canonicalName,
        reason: rec.reason,
        synergyMechanic: rec.synergyMechanic,
        estimatedPriceUsd: scryfallCard?.prices?.usd ? `$${scryfallCard.prices.usd}` : 'N/D',
        replacesCardName: validatedReplacesName,
        replacesCardData,
        manaBaseWarning,
        roleCategory: rec.roleCategory,
        scryfallData: scryfallCard || undefined,
        budgetCompliant: compliant,
        isSideboardCandidate: rec.isSideboardCandidate,
        edhrecSynergy: edhrecMetric?.synergy,
        edhrecInclusion: edhrecMetric?.inclusion,
        source: edhrecMetric ? 'Sinergia + IA' : 'IA'
      });
    }

    const finalRecs = budgetConstraint.strictBudgetEnforcement
      ? enrichedRecs.filter((r) => {
          if (r.budgetCompliant === false) {
            filteredOut.push({
              cardName: r.cardName,
              reason: `sobre presupuesto (${r.estimatedPriceUsd} > $${effectiveMaxPerCard.toFixed(2)})`
            });
            return false;
          }
          return true;
        })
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

    enrichMs = Math.round(performance.now() - enrichStart);
    const combinedScryfallErr = scryfallErrors.length > 0 ? scryfallErrors.join('\n\n') : undefined;

    const result: CommanderAgentResult = {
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
              'Sugiéreme cartas económicas de rampa',
              'Sugiéreme cartas de robo para mi comandante',
              'Recomendar nuevamente con otro enfoque'
            ]
    };

    if (canUseCache && !combinedScryfallErr) {
      setCachedAgentResult(cacheKey, result);
    }

    emitDebug('ok', parsedMd.parsedRecs.length, finalOutputRecs.length, filteredOut, combinedScryfallErr);
    return result;
  }

  // Gemini failed (or quota limit reached): report cleanly and serve free EDHREC/Scryfall fallback
  const allDiagnostics = [geminiErrorFormatted, ...scryfallErrors]
    .filter(Boolean)
    .join('\n\n---\n\n');
  const userVisibleError = quotaExceededMessage ? undefined : allDiagnostics;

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

    emitDebug('fallback', 0, edhrecFallbackRecs.length, [], allDiagnostics);

    return {
      agentResponseText: quotaExceededMessage
        ? `⏳ **Límite de cuota IA alcanzado:** ${quotaExceededMessage}\n\nMientras tanto, aquí tienes recomendaciones de alta sinergia para ${commanderDisplay}:`
        : `No se pudo generar el análisis conversacional en este momento, pero aquí tienes recomendaciones de alta sinergia para ${commanderDisplay}:`,
      recommendations: edhrecFallbackRecs,
      edhrecData,
      error: userVisibleError,
      suggestedPromptOptions: quotaExceededMessage
        ? []
        : ['Reintentar análisis con Urza', 'Recomendar nuevamente']
    };
  }

  if (scryfallBudgetPool.length > 0) {
    const scryfallFallbackRecs: CardRecommendation[] = scryfallBudgetPool.slice(0, 6).map((sc) => ({
      cardName: sc.name,
      reason: `Carta popular en Commander dentro de la identidad ${colorIdentity} y tu presupuesto.`,
      synergyMechanic: params.deckState.objective || 'Sinergia EDH',
      estimatedPriceUsd: sc.prices?.usd ? `$${sc.prices.usd}` : 'N/D',
      roleCategory: 'Sinergia Principal',
      scryfallData: sc,
      budgetCompliant: true,
      source: 'Catálogo'
    }));

    emitDebug('fallback', 0, scryfallFallbackRecs.length, [], allDiagnostics);

    return {
      agentResponseText: quotaExceededMessage
        ? `⏳ **Límite de cuota IA alcanzado:** ${quotaExceededMessage}\n\nMientras tanto, aquí tienes opciones populares dentro de tus colores y presupuesto:`
        : `No se pudo completar el análisis del asistente en este momento, pero aquí tienes opciones populares dentro de tus colores y presupuesto:`,
      recommendations: scryfallFallbackRecs,
      edhrecData,
      error: userVisibleError,
      suggestedPromptOptions: quotaExceededMessage ? [] : ['Reintentar análisis con Urza']
    };
  }

  emitDebug('error', 0, 0, [], allDiagnostics);

  return {
    agentResponseText: quotaExceededMessage
      ? `⏳ **Límite de cuota IA alcanzado:** ${quotaExceededMessage}`
      : 'No se pudo completar la consulta. Revisa el bloque de diagnóstico para ver qué servicio falló y la traza completa del error.',
    recommendations: [],
    edhrecData,
    reasonIfEmpty: userVisibleError,
    error: userVisibleError,
    suggestedPromptOptions: quotaExceededMessage
      ? []
      : ['Reintentar análisis del mazo', 'Buscar cartas económicas de rampa']
  };
}

/**
 * Lightweight, low-token call to recalculate ONLY which card from the current mainboard
 * should be cut to make room for a specific recommended card.
 */
export async function recalculateSwapTarget(params: {
  deckState: DeckState;
  recommendation: CardRecommendation;
  rejectedCutNames: string[];
}): Promise<{
  replacesCardName?: string;
  replacesCardData?: ScryfallCard;
  reason?: string;
  manaBaseWarning?: string;
  error?: string;
}> {
  const startedAt = performance.now();
  const commanderName = params.deckState.commander?.name || '';
  const mainboardCards = params.deckState.cards.filter((c) => !c.isSideboard);
  const rejectedSet = new Set(params.rejectedCutNames.map((n) => n.toLowerCase()));

  const totalLands = mainboardCards.reduce((acc, c) => {
    const t = (c.scryfallData?.type_line || '').toLowerCase();
    return acc + (t.includes('land') || c.category === 'Land' ? c.quantity : 0);
  }, 0);

  // Eligible non-commander, non-basic-land, non-rejected cards from mainboard
  const eligibleCuts = mainboardCards.filter((c) => {
    const lower = c.name.toLowerCase();
    if (c.isCommander || lower === commanderName.toLowerCase()) return false;
    if (rejectedSet.has(lower)) return false;
    const typeLine = (c.scryfallData?.type_line || '').toLowerCase();
    if (typeLine.includes('basic land')) return false;
    return true;
  });

  if (eligibleCuts.length === 0) {
    return { error: 'No quedan otras cartas elegibles en el mazo para proponer un nuevo corte.' };
  }

  const eligibleList = eligibleCuts
    .map((c) => `${c.name} (${c.scryfallData?.cmc ?? '?'} CMC, ${c.category || 'Other'})`)
    .join(', ');

  const incomingCard = params.recommendation.scryfallData;
  const prompt = `Eres Urza, experto en MTG Commander. El usuario quiere incluir **${params.recommendation.cardName}** (${
    incomingCard?.type_line || params.recommendation.roleCategory
  }, CMC ${incomingCard?.cmc ?? '?'}, Oráculo: ${compactOracle(incomingCard, 120)}) en su mazo de ${
    commanderName || 'Commander'
  } (estrategia: ${params.deckState.objective || 'sinergia del comandante'}).

El usuario descartó sacar: ${params.rejectedCutNames.join(', ') || 'ninguna'}.
NO sugieras sacar tierras (actualmente ${totalLands} tierras) salvo que el mazo supere 40 tierras.

Cartas elegibles del mazo actual:
${eligibleList}

Elige LA MEJOR carta a sacar de la lista anterior y responde EXACTAMENTE en 2 líneas:
REEMPLAZA: [Nombre exacto de la carta a sacar]
RAZON: [Explicación breve en español de por qué ese corte mejora el mazo]`.trim();

  try {
    const apiKey = resolveApiKey();
    const ai = new GoogleGenAI({ apiKey, vertexai: true });
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: { role: 'user', parts: [{ text: prompt }] },
      config: {
        maxOutputTokens: 320,
        temperature: 0.35,
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.MINIMAL
        }
      }
    });

    const text = (response.text || '').trim();
    const replaceMatch = text.match(/REEMPLAZA\s*:\s*\*{0,2}([^\n*]+)\*{0,2}/i);
    const reasonMatch = text.match(/RAZ[OÓ]N\s*:\s*(.+)/i);
    const candidateName = replaceMatch?.[1]?.trim();

    const matchedDeckCard = candidateName
      ? eligibleCuts.find((c) => c.name.toLowerCase() === candidateName.toLowerCase()) ||
        eligibleCuts.find((c) => c.name.toLowerCase().includes(candidateName.toLowerCase()))
      : undefined;

    if (!matchedDeckCard) {
      return { error: 'No se pudo identificar un corte alternativo válido en el mazo.' };
    }

    const outType = (matchedDeckCard.scryfallData?.type_line || '').toLowerCase();
    const isOutgoingLand = outType.includes('land') || matchedDeckCard.category === 'Land';
    const inType = (incomingCard?.type_line || '').toLowerCase();
    const isIncomingLand = inType.includes('land') || params.recommendation.roleCategory === 'Tierra';

    const manaBaseWarning =
      isOutgoingLand && !isIncomingLand
        ? `Este cambio retira una tierra (${matchedDeckCard.name}) y dejaría el mazo con ${Math.max(
            0,
            totalLands - 1
          )} tierras.`
        : undefined;

    if (isAgentDebugEnabled()) {
      recordAgentDebugLog({
        id: `dbg-swap-${Date.now()}`,
        timestamp: new Date().toLocaleTimeString(),
        source: 'recommendations',
        model: GEMINI_MODEL,
        userPrompt: `Recalcular swap para ${params.recommendation.cardName}`,
        commander: commanderName || 'Sin comandante',
        forceRethink: true,
        cacheHit: false,
        deduped: false,
        status: 'ok',
        durationMs: Math.round(performance.now() - startedAt),
        timings: {
          edhrecMs: 0,
          scryfallMs: 0,
          geminiMs: Math.round(performance.now() - startedAt),
          enrichMs: 0
        },
        edhrec: { ok: true, candidatesCount: 0 },
        scryfall: { poolCount: 0, verifiedEdhrecCount: 0, errors: [] },
        prompt: {
          charLength: prompt.length,
          approxTokens: Math.ceil(prompt.length / 4),
          text: prompt
        },
        usageMetadata: response.usageMetadata
          ? {
              promptTokenCount: response.usageMetadata.promptTokenCount,
              candidatesTokenCount: response.usageMetadata.candidatesTokenCount,
              thoughtsTokenCount: response.usageMetadata.thoughtsTokenCount,
              totalTokenCount: response.usageMetadata.totalTokenCount
            }
          : undefined,
        rawGeminiText: text,
        parsing: { parsedCount: 1, finalCount: 1, filteredOut: [] }
      });
    }

    return {
      replacesCardName: matchedDeckCard.name,
      replacesCardData: matchedDeckCard.scryfallData,
      reason: reasonMatch?.[1]?.trim() || params.recommendation.reason,
      manaBaseWarning
    };
  } catch (err: any) {
    const status = err?.status ?? err?.statusCode ?? err?.code;
    if (status === 429 || String(err?.message || '').includes('QUOTA_EXCEEDED')) {
      return { error: 'Límite de cuota IA alcanzado temporalmente.' };
    }
    return { error: err?.message || 'Error al recalcular el swap.' };
  }
}

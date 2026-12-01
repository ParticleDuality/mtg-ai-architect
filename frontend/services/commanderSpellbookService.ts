import { DeckState } from '../types';

const SPELLBOOK_BASE = 'https://backend.commanderspellbook.com';
const CACHE_TTL_MS = 15 * 60 * 1000;

export interface SpellbookComboSummary {
  id: string;
  cards: string[];
  produces: string[];
  salt?: number;
}

export interface SpellbookAlmostCombo {
  id: string;
  missingCardName: string;
  existingCards: string[];
  produces: string[];
  salt?: number;
}

export interface CommanderSpellbookAnalysis {
  ok: boolean;
  cached: boolean;
  durationMs: number;
  includedCombos: SpellbookComboSummary[];
  protectedCardNames: string[];
  almostIncludedCombos: SpellbookAlmostCombo[];
  bracket?: {
    tag: string;
    label: string;
  };
  error?: string;
}

const BRACKET_LABELS: Record<string, string> = {
  E: 'Bracket 1 (Exhibition / Casual)',
  C: 'Bracket 2 (Core / Precon)',
  U: 'Bracket 3 (Upgraded)',
  O: 'Bracket 4 (Optimized)',
  S: 'Bracket 4 (Spicy / High Power)',
  R: 'Bracket 5 (cEDH / Ruthless)'
};

const spellbookCache = new Map<string, { expiresAt: number; data: CommanderSpellbookAnalysis }>();

function buildDeckSignature(deckState: DeckState): string {
  const cmdr = deckState.commander?.name?.toLowerCase() || 'none';
  const main = deckState.cards
    .filter((c) => !c.isSideboard)
    .map((c) => c.name.toLowerCase())
    .sort()
    .join('|');
  return `${cmdr}::${main}`;
}

function extractComboCards(variant: any): string[] {
  if (!Array.isArray(variant?.uses)) return [];
  return variant.uses
    .map((u: any) => u?.card?.name)
    .filter((n: unknown): n is string => typeof n === 'string' && n.length > 0);
}

function extractProduces(variant: any): string[] {
  if (!Array.isArray(variant?.produces)) return [];
  return variant.produces
    .map((p: any) => p?.feature?.name)
    .filter((n: unknown): n is string => typeof n === 'string' && n.length > 0)
    .slice(0, 3);
}

/**
 * Queries Commander Spellbook's public API to detect:
 * - Active combos already in the deck (so their pieces are protected from cuts)
 * - Almost-included combos (1 card away, within color identity)
 * - Estimated Commander Bracket (1-5)
 */
export async function analyzeDeckWithSpellbook(
  deckState: DeckState
): Promise<CommanderSpellbookAnalysis> {
  const startedAt = performance.now();
  const mainCards = deckState.cards.filter((c) => !c.isSideboard);

  if (mainCards.length < 2) {
    return {
      ok: true,
      cached: false,
      durationMs: 0,
      includedCombos: [],
      protectedCardNames: [],
      almostIncludedCombos: []
    };
  }

  const sig = buildDeckSignature(deckState);
  const cached = spellbookCache.get(sig);
  if (cached && Date.now() < cached.expiresAt) {
    return {
      ...cached.data,
      cached: true,
      durationMs: Math.round(performance.now() - startedAt)
    };
  }

  const commanderName = deckState.commander?.name;
  const payload = {
    main: mainCards
      .filter((c) => !c.isCommander && c.name.toLowerCase() !== commanderName?.toLowerCase())
      .map((c) => ({ card: c.name, quantity: c.quantity })),
    commanders: commanderName ? [{ card: commanderName, quantity: 1 }] : []
  };

  const mainNamesLower = new Set(mainCards.map((c) => c.name.toLowerCase()));
  if (commanderName) mainNamesLower.add(commanderName.toLowerCase());

  try {
    const [combosRes, bracketRes] = await Promise.all([
      fetch(`${SPELLBOOK_BASE}/find-my-combos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload)
      }),
      fetch(`${SPELLBOOK_BASE}/estimate-bracket`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload)
      }).catch(() => null)
    ]);

    if (!combosRes.ok) {
      throw new Error(`Commander Spellbook HTTP ${combosRes.status}`);
    }

    const combosJson = await combosRes.json();
    const results = combosJson?.results || {};

    const rawIncluded: any[] = Array.isArray(results.included) ? results.included : [];
    const rawAlmost: any[] = Array.isArray(results.almostIncluded) ? results.almostIncluded : [];

    const includedCombos: SpellbookComboSummary[] = rawIncluded.slice(0, 8).map((v) => ({
      id: String(v.id || ''),
      cards: extractComboCards(v),
      produces: extractProduces(v),
      salt: typeof v.salt === 'number' ? Number(v.salt.toFixed(2)) : undefined
    }));

    const protectedSet = new Set<string>();
    for (const combo of includedCombos) {
      for (const cardName of combo.cards) {
        protectedSet.add(cardName);
      }
    }

    // Keep only almost-included combos missing exactly 1 card
    const almostIncludedCombos: SpellbookAlmostCombo[] = [];
    const seenMissing = new Set<string>();

    for (const v of rawAlmost) {
      const allCards = extractComboCards(v);
      const missing = allCards.filter((name) => !mainNamesLower.has(name.toLowerCase()));
      if (missing.length !== 1) continue;

      const missingName = missing[0];
      const missingKey = missingName.toLowerCase();
      if (seenMissing.has(missingKey)) continue;
      seenMissing.add(missingKey);

      almostIncludedCombos.push({
        id: String(v.id || ''),
        missingCardName: missingName,
        existingCards: allCards.filter((name) => name.toLowerCase() !== missingKey),
        produces: extractProduces(v),
        salt: typeof v.salt === 'number' ? Number(v.salt.toFixed(2)) : undefined
      });

      if (almostIncludedCombos.length >= 6) break;
    }

    let bracket: CommanderSpellbookAnalysis['bracket'] = undefined;
    if (bracketRes && bracketRes.ok) {
      try {
        const bracketJson = await bracketRes.json();
        const tag = typeof bracketJson?.bracketTag === 'string' ? bracketJson.bracketTag : '';
        if (tag) {
          bracket = {
            tag,
            label: BRACKET_LABELS[tag] || `Bracket (${tag})`
          };
        }
      } catch {
        // Ignore bracket parse error
      }
    }

    const analysis: CommanderSpellbookAnalysis = {
      ok: true,
      cached: false,
      durationMs: Math.round(performance.now() - startedAt),
      includedCombos,
      protectedCardNames: Array.from(protectedSet),
      almostIncludedCombos,
      bracket
    };

    spellbookCache.set(sig, { expiresAt: Date.now() + CACHE_TTL_MS, data: analysis });
    return analysis;
  } catch (err: any) {
    return {
      ok: false,
      cached: false,
      durationMs: Math.round(performance.now() - startedAt),
      includedCombos: [],
      protectedCardNames: [],
      almostIncludedCombos: [],
      error: err?.message || String(err)
    };
  }
}

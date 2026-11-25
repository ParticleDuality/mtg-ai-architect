import { ScryfallCard, ManaColor, DeckCard } from '../types';

const SCRYFALL_BASE = 'https://api.scryfall.com';

// Cache for card names and queries to reduce network requests
const cardCache = new Map<string, ScryfallCard>();
const queryCache = new Map<string, ScryfallCard[]>();
const autocompleteCache = new Map<string, string[]>();

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class ScryfallError extends Error {
  status: number;
  details?: string;

  constructor(message: string, status: number, details?: string) {
    super(message);
    this.name = 'ScryfallError';
    this.status = status;
    this.details = details;
  }
}

/**
 * Performs a Scryfall GET request with Accept: application/json.
 * No AbortController or AbortSignal is used so React StrictMode never aborts requests.
 */
async function scryfallFetch(url: string, allow404: boolean = false): Promise<Response | null> {
  let lastErr: unknown = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json'
        }
      });

      if (res.status === 404 && allow404) {
        return null;
      }

      if (res.status === 429 || res.status === 503) {
        if (attempt < 2) {
          await delay(350 * Math.pow(2, attempt));
          continue;
        }
      }

      if (!res.ok) {
        let details = res.statusText || 'Error HTTP desconocido';
        try {
          const errJson = await res.json();
          if (errJson?.details) {
            details = errJson.details;
          }
        } catch {
          // Ignore non-JSON error body
        }
        throw new ScryfallError(
          `Scryfall API respondió con error HTTP ${res.status}: ${details}`,
          res.status,
          details
        );
      }

      return res;
    } catch (err: any) {
      lastErr = err;

      if (err instanceof ScryfallError) {
        throw err;
      }

      if (attempt < 2) {
        await delay(350 * Math.pow(2, attempt));
        continue;
      }

      const status = typeof err?.status === 'number' ? err.status : 0;
      const msg = err?.message || String(err);
      const wrapped = new ScryfallError(`Error de red al consultar Scryfall: ${msg}`, status, msg);
      if (err?.stack) {
        wrapped.stack = err.stack;
      }
      throw wrapped;
    }
  }

  if (lastErr instanceof ScryfallError) {
    throw lastErr;
  }
  throw new ScryfallError(
    lastErr instanceof Error ? lastErr.message : 'Error de red al consultar Scryfall.',
    0
  );
}

export async function fetchCardByName(cardName: string): Promise<ScryfallCard | null> {
  if (!cardName) return null;
  const normalized = cardName.trim().toLowerCase();
  if (cardCache.has(normalized)) {
    return cardCache.get(normalized)!;
  }

  const encoded = encodeURIComponent(cardName.trim());
  const res = await scryfallFetch(`${SCRYFALL_BASE}/cards/named?fuzzy=${encoded}`, true);
  if (!res) return null;

  const data: ScryfallCard = await res.json();
  cardCache.set(normalized, data);
  cardCache.set(data.name.toLowerCase(), data);
  cardCache.set(data.id, data);
  return data;
}

/**
 * Fetches multiple cards in small batches respecting Scryfall rate guidelines
 */
export async function fetchCardsBatch(cardNames: string[]): Promise<Array<ScryfallCard | null>> {
  const results: Array<ScryfallCard | null> = [];
  const batchSize = 4;

  for (let i = 0; i < cardNames.length; i += batchSize) {
    const chunk = cardNames.slice(i, i + batchSize);
    const chunkResults = await Promise.all(
      chunk.map(async (name) => {
        try {
          return await fetchCardByName(name);
        } catch (err) {
          // If it's a fatal network/5xx error, rethrow so caller knows Scryfall failed
          if (err instanceof ScryfallError && (err.status === 0 || err.status >= 500 || err.status === 429)) {
            throw err;
          }
          return null;
        }
      })
    );
    results.push(...chunkResults);
    if (i + batchSize < cardNames.length) {
      await delay(80);
    }
  }

  return results;
}

/**
 * Checks if a card's color identity is legally contained within the commander's color identity
 */
export function isColorIdentityLegal(
  cardColors: ManaColor[] | undefined,
  commanderColors: ManaColor[] | undefined
): boolean {
  if (!cardColors || cardColors.length === 0) return true;
  const allowed = new Set(commanderColors || []);
  return cardColors.every((c) => c === 'C' || allowed.has(c));
}

export async function autocompleteCards(query: string): Promise<string[]> {
  const trimmed = query.trim();
  if (!trimmed || trimmed.length < 2) return [];

  const cacheKey = trimmed.toLowerCase();
  if (autocompleteCache.has(cacheKey)) {
    return autocompleteCache.get(cacheKey)!;
  }

  try {
    const encoded = encodeURIComponent(trimmed);
    const res = await scryfallFetch(`${SCRYFALL_BASE}/cards/autocomplete?q=${encoded}`, true);
    if (!res) return [];
    const data = await res.json();
    const suggestions: string[] = data.data || [];
    autocompleteCache.set(cacheKey, suggestions);
    return suggestions;
  } catch (err) {
    console.error('Error en autocomplete:', err);
    return [];
  }
}

/**
 * Searches Scryfall for commander suggestions (Legendary creatures / planeswalkers legal in Commander)
 */
export async function searchCommanderSuggestions(query: string): Promise<ScryfallCard[]> {
  const trimmed = query.trim();
  if (!trimmed || trimmed.length < 2) return [];

  const cacheKey = `cmdr:${trimmed.toLowerCase()}`;
  if (queryCache.has(cacheKey)) {
    return queryCache.get(cacheKey)!;
  }

  try {
    const q = `is:commander ${trimmed}`;
    const encoded = encodeURIComponent(q);
    const res = await scryfallFetch(`${SCRYFALL_BASE}/cards/search?q=${encoded}&order=edhrec`, true);
    if (!res) {
      const names = await autocompleteCards(trimmed);
      const fallbackList: ScryfallCard[] = [];
      for (const name of names.slice(0, 5)) {
        const c = await fetchCardByName(name);
        if (
          c &&
          (c.type_line?.toLowerCase().includes('legendary') ||
            c.oracle_text?.toLowerCase().includes('can be your commander'))
        ) {
          fallbackList.push(c);
        }
      }
      return fallbackList;
    }
    const data = await res.json();
    const cards: ScryfallCard[] = (data.data || []).slice(0, 8);
    cards.forEach((c) => {
      cardCache.set(c.name.toLowerCase(), c);
      cardCache.set(c.id, c);
    });
    queryCache.set(cacheKey, cards);
    return cards;
  } catch (err) {
    console.error('Error buscando comandantes:', err);
    return [];
  }
}

export async function searchByOracleTag(params: {
  otag: string;
  colors?: ManaColor[];
  budgetMaxUsd?: number;
  limit?: number;
}): Promise<ScryfallCard[]> {
  const colorIdentity =
    params.colors && params.colors.length > 0
      ? `id<=${params.colors.join('')}`
      : 'id:c';

  let q = `f:commander ${colorIdentity} ${params.otag}`;
  if (params.budgetMaxUsd && params.budgetMaxUsd > 0) {
    q += ` usd<=${params.budgetMaxUsd.toFixed(2)}`;
  }
  q += ' order:edhrec';

  const cacheKey = q.toLowerCase();
  if (queryCache.has(cacheKey)) {
    return queryCache.get(cacheKey)!;
  }

  const encoded = encodeURIComponent(q);
  const res = await scryfallFetch(`${SCRYFALL_BASE}/cards/search?q=${encoded}`, true);
  if (!res) {
    return [];
  }

  const json = await res.json();
  const results: ScryfallCard[] = (json.data || []).slice(0, params.limit || 18);

  results.forEach((c) => {
    cardCache.set(c.name.toLowerCase(), c);
    cardCache.set(c.id, c);
  });

  queryCache.set(cacheKey, results);
  return results;
}

export async function searchCardsByCriteria(params: {
  colors: ManaColor[];
  queryText?: string;
  budgetMaxUsd?: number;
  limit?: number;
}): Promise<ScryfallCard[]> {
  const colorQuery = params.colors.length > 0 ? `id<=${params.colors.join('')}` : 'id:c';

  let fullQuery = `f:commander ${colorQuery} -t:basic`;
  if (params.queryText) {
    fullQuery += ` ${params.queryText}`;
  }
  if (params.budgetMaxUsd && params.budgetMaxUsd > 0) {
    fullQuery += ` usd<=${params.budgetMaxUsd.toFixed(2)}`;
  }
  fullQuery += ' order:edhrec';

  const cacheKey = `crit:${fullQuery.toLowerCase()}`;
  if (queryCache.has(cacheKey)) {
    return queryCache.get(cacheKey)!;
  }

  const encoded = encodeURIComponent(fullQuery);
  const res = await scryfallFetch(`${SCRYFALL_BASE}/cards/search?q=${encoded}`, true);
  if (!res) return [];

  const json = await res.json();
  const results: ScryfallCard[] = (json.data || []).slice(0, params.limit || 20);

  results.forEach((c) => {
    cardCache.set(c.name.toLowerCase(), c);
    cardCache.set(c.id, c);
  });
  queryCache.set(cacheKey, results);
  return results;
}

export function getCardImageUrl(
  card?: ScryfallCard,
  size: 'normal' | 'large' | 'small' = 'normal'
): string {
  if (!card) return 'https://picsum.photos/300/420';

  if (card.image_uris) {
    if (size === 'large' && card.image_uris.large) return card.image_uris.large;
    if (card.image_uris.normal) return card.image_uris.normal;
    if (card.image_uris.small) return card.image_uris.small;
  }

  // Handle double-faced / split / flip cards
  if (card.card_faces && card.card_faces.length > 0) {
    const face = card.card_faces[0];
    if (face.image_uris) {
      if (face.image_uris.normal) return face.image_uris.normal;
      if (face.image_uris.small) return face.image_uris.small;
    }
  }

  return 'https://picsum.photos/300/420';
}

export function parseCategoryFromType(typeLine?: string): DeckCard['category'] {
  if (!typeLine) return 'Other';
  const lower = typeLine.toLowerCase();
  if (lower.includes('land')) return 'Land';
  if (lower.includes('creature')) return 'Creature';
  if (lower.includes('instant')) return 'Instant';
  if (lower.includes('sorcery')) return 'Sorcery';
  if (lower.includes('artifact')) return 'Artifact';
  if (lower.includes('enchantment')) return 'Enchantment';
  if (lower.includes('planeswalker')) return 'Planeswalker';
  return 'Other';
}
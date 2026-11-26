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

export interface CardCollectionQuery {
  name: string;
  set?: string;
  collectorNumber?: string;
}

export function buildCardCollectionKey(query: CardCollectionQuery): string {
  const nameKey = query.name.trim().toLowerCase();
  const setKey = query.set?.trim().toLowerCase();
  const numKey = query.collectorNumber?.trim().toLowerCase();
  if (setKey && numKey) return `set:${setKey}#${numKey}`;
  if (setKey) return `name:${nameKey}@${setKey}`;
  return `name:${nameKey}`;
}

function indexCardInMap(map: Map<string, ScryfallCard>, card: ScryfallCard, queryKey?: string) {
  const fullName = card.name.toLowerCase();
  const setKey = card.set?.toLowerCase();
  const numKey = card.collector_number?.toLowerCase();

  if (queryKey) {
    map.set(queryKey, card);
    cardCache.set(queryKey, card);
  }
  if (setKey && numKey) {
    const exactKey = `set:${setKey}#${numKey}`;
    map.set(exactKey, card);
    cardCache.set(exactKey, card);
  }
  if (setKey) {
    const nameSetKey = `name:${fullName}@${setKey}`;
    map.set(nameSetKey, card);
    cardCache.set(nameSetKey, card);
  }

  map.set(`name:${fullName}`, card);
  map.set(fullName, card);
  cardCache.set(fullName, card);
  cardCache.set(card.id, card);

  if (card.name.includes('//')) {
    const frontKey = card.name.split('//')[0].trim().toLowerCase();
    if (setKey) {
      map.set(`name:${frontKey}@${setKey}`, card);
    }
    map.set(`name:${frontKey}`, card);
    map.set(frontKey, card);
    cardCache.set(frontKey, card);
  }
}

/**
 * Bulk-fetches cards using Scryfall's POST /cards/collection endpoint (up to 75 cards per request).
 * Preserves exact printing (set + collector_number, or name + set) when provided,
 * with automatic fallback to name-only and fuzzy lookup if a specific printing is not found.
 */
export async function fetchCardsCollection(
  inputs: Array<string | CardCollectionQuery>
): Promise<Map<string, ScryfallCard>> {
  const resultMap = new Map<string, ScryfallCard>();
  const pendingQueries: Array<{ query: CardCollectionQuery; key: string }> = [];
  const seenKeys = new Set<string>();

  for (const rawInput of inputs) {
    const query: CardCollectionQuery =
      typeof rawInput === 'string' ? { name: rawInput.trim() } : {
        name: rawInput.name.trim(),
        set: rawInput.set?.trim().toLowerCase() || undefined,
        collectorNumber: rawInput.collectorNumber?.trim() || undefined
      };
    if (!query.name && !(query.set && query.collectorNumber)) continue;

    const key = buildCardCollectionKey(query);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    const cached = cardCache.get(key);
    if (cached) {
      resultMap.set(key, cached);
      indexCardInMap(resultMap, cached, key);
    } else {
      pendingQueries.push({ query, key });
    }
  }

  const fallbackByNameQueries: Array<{ query: CardCollectionQuery; key: string }> = [];
  const chunkSize = 75;

  for (let i = 0; i < pendingQueries.length; i += chunkSize) {
    const chunk = pendingQueries.slice(i, i + chunkSize);
    const identifiers = chunk.map(({ query }) => {
      if (query.set && query.collectorNumber) {
        return { set: query.set, collector_number: query.collectorNumber };
      }
      if (query.set) {
        return { name: query.name, set: query.set };
      }
      return { name: query.name };
    });

    try {
      const res = await fetch(`${SCRYFALL_BASE}/cards/collection`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({ identifiers })
      });

      if (!res.ok) {
        throw new ScryfallError(
          `Scryfall /cards/collection respondió HTTP ${res.status}`,
          res.status
        );
      }

      const json = await res.json();
      const foundCards: ScryfallCard[] = Array.isArray(json?.data) ? json.data : [];

      for (const card of foundCards) {
        indexCardInMap(resultMap, card);
      }

      // Any query in this chunk still not resolved goes to fallback
      for (const item of chunk) {
        if (!resultMap.has(item.key)) {
          const frontNameKey = `name:${item.query.name.split('//')[0].trim().toLowerCase()}`;
          if (!item.query.set && resultMap.has(frontNameKey)) {
            resultMap.set(item.key, resultMap.get(frontNameKey)!);
          } else {
            fallbackByNameQueries.push(item);
          }
        }
      }
    } catch (err) {
      console.warn('Fallo en /cards/collection, usando fallback por nombre:', err);
      fallbackByNameQueries.push(...chunk);
    }

    if (i + chunkSize < pendingQueries.length) {
      await delay(100);
    }
  }

  // Second pass: if an exact (set + collector_number) or (name + set) wasn't found, retry by name in bulk
  const exactPrintFallbacks = fallbackByNameQueries.filter(
    (item) => (item.query.set || item.query.collectorNumber) && item.query.name
  );
  const fuzzyFallbacks: Array<{ query: CardCollectionQuery; key: string }> = fallbackByNameQueries.filter(
    (item) => !(item.query.set || item.query.collectorNumber)
  );

  for (let i = 0; i < exactPrintFallbacks.length; i += chunkSize) {
    const chunk = exactPrintFallbacks.slice(i, i + chunkSize);
    try {
      const res = await fetch(`${SCRYFALL_BASE}/cards/collection`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({
          identifiers: chunk.map(({ query }) => ({ name: query.name }))
        })
      });

      if (res.ok) {
        const json = await res.json();
        const foundCards: ScryfallCard[] = Array.isArray(json?.data) ? json.data : [];
        for (const card of foundCards) {
          indexCardInMap(resultMap, card);
        }
      }
    } catch {
      // Fall through to fuzzy fallback below
    }

    for (const item of chunk) {
      const byName =
        resultMap.get(`name:${item.query.name.toLowerCase()}`) ||
        resultMap.get(`name:${item.query.name.split('//')[0].trim().toLowerCase()}`);
      if (byName) {
        resultMap.set(item.key, byName);
      } else {
        fuzzyFallbacks.push(item);
      }
    }
  }

  // Third pass: isolated fuzzy fallback for any remaining unmatched names
  for (let i = 0; i < fuzzyFallbacks.length; i++) {
    const { query, key } = fuzzyFallbacks[i];
    if (resultMap.has(key) || !query.name) continue;

    try {
      const card = await fetchCardByName(query.name);
      if (card) {
        indexCardInMap(resultMap, card, key);
      }
    } catch {
      // Ignore individual lookup failures so the rest of the deck imports cleanly
    }

    if (i < fuzzyFallbacks.length - 1) {
      await delay(60);
    }
  }

  return resultMap;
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
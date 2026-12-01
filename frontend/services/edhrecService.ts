import { EdhrecCardEntry, EdhrecCommanderData, EdhrecThemeLink } from '../types';

const EDHREC_JSON_BASE = 'https://json.edhrec.com/pages';

// In-memory cache to avoid redundant EDHREC calls
const edhrecCache = new Map<string, EdhrecCommanderData>();

export interface EdhrecAverageDeckCounts {
  creature: number;
  instant: number;
  sorcery: number;
  artifact: number;
  enchantment: number;
  planeswalker: number;
  land: number;
}

export interface EdhrecAverageDeckBenchmark {
  ok: boolean;
  cached: boolean;
  durationMs: number;
  url?: string;
  counts?: EdhrecAverageDeckCounts;
  errorMessage?: string;
}

const averageDeckCache = new Map<string, EdhrecAverageDeckBenchmark>();

/**
 * Formats a Magic card name into the URL slug used by pyedhrec / EDHREC.
 * E.g. "Atraxa, Praetors' Voice" -> "atraxa-praetors-voice"
 * For split / double-faced cards ("A // B"), uses the front face "A".
 */
export function formatEdhrecSlug(cardName: string): string {
  const frontFace = cardName.split('//')[0].trim();
  return frontFace
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['’",.:!?()]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function parseCardView(cv: any, categoryHeader: string): EdhrecCardEntry | null {
  if (!cv || !cv.name) return null;

  const rawSynergy = typeof cv.synergy === 'number' ? cv.synergy : 0;
  const synergyPct =
    rawSynergy <= 1 && rawSynergy >= -1 ? Math.round(rawSynergy * 100) : Math.round(rawSynergy);

  let inclusionPct = 0;
  if (typeof cv.inclusion === 'number') {
    inclusionPct =
      cv.inclusion <= 1 ? Math.round(cv.inclusion * 100) : Math.round(cv.inclusion);
  } else if (
    typeof cv.num_decks === 'number' &&
    typeof cv.potential_decks === 'number' &&
    cv.potential_decks > 0
  ) {
    inclusionPct = Math.round((cv.num_decks / cv.potential_decks) * 100);
  }

  return {
    name: String(cv.name),
    sanitized: String(cv.sanitized || formatEdhrecSlug(String(cv.name))),
    synergy: synergyPct,
    inclusion: inclusionPct,
    categoryHeader,
    label: typeof cv.label === 'string' ? cv.label : undefined
  };
}

async function fetchEdhrecJson(url: string): Promise<any> {
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json'
    }
  });

  if (!res.ok) {
    throw new Error(`EDHREC respondió HTTP ${res.status} (${res.statusText || 'Error'})`);
  }

  return await res.json();
}

/**
 * Fetches commander synergy data from EDHREC's public JSON API (the exact backend used by pyedhrec).
 * Supports budget endpoint (/budget.json) when budgetMode is true, falling back to the standard endpoint.
 */
export async function fetchCommanderEdhrecData(
  commanderName: string,
  budgetMode: boolean = true,
  themeSlug?: string
): Promise<EdhrecCommanderData> {
  const slug = formatEdhrecSlug(commanderName);
  if (!slug) {
    return {
      ok: false,
      slug: '',
      url: '',
      isBudgetEndpoint: false,
      highSynergyCards: [],
      topCards: [],
      categorizedCards: [],
      themes: [],
      errorMessage: 'Nombre de comandante inválido para generar slug EDHREC.'
    };
  }

  const cacheKey = `${slug}:${budgetMode ? 'budget' : 'std'}:${themeSlug || 'base'}`;
  if (edhrecCache.has(cacheKey)) {
    return edhrecCache.get(cacheKey)!;
  }

  // Candidate URLs matching pyedhrec's Commander endpoints
  const candidateUrls: Array<{ url: string; isBudget: boolean }> = [];
  if (themeSlug) {
    candidateUrls.push({
      url: `${EDHREC_JSON_BASE}/commanders/${slug}/${themeSlug}.json`,
      isBudget: false
    });
  }
  if (budgetMode) {
    candidateUrls.push({
      url: `${EDHREC_JSON_BASE}/commanders/${slug}/budget.json`,
      isBudget: true
    });
  }
  candidateUrls.push({
    url: `${EDHREC_JSON_BASE}/commanders/${slug}.json`,
    isBudget: false
  });

  let lastErrorMsg = '';

  for (const candidate of candidateUrls) {
    try {
      const json = await fetchEdhrecJson(candidate.url);
      const container = json?.container?.json_dict || json?.json_dict || json;
      const cardlists: any[] = Array.isArray(container?.cardlists) ? container.cardlists : [];

      if (cardlists.length === 0) {
        continue;
      }

      const highSynergyCards: EdhrecCardEntry[] = [];
      const topCards: EdhrecCardEntry[] = [];
      const categorizedCards: EdhrecCardEntry[] = [];
      const seenNames = new Set<string>();

      for (const list of cardlists) {
        const header = String(list?.header || list?.tag || 'Cards');
        const headerLower = header.toLowerCase();
        const cardviews: any[] = Array.isArray(list?.cardviews) ? list.cardviews : [];

        for (const cv of cardviews) {
          const entry = parseCardView(cv, header);
          if (!entry) continue;

          if (headerLower.includes('high synergy') || headerLower.includes('synergy')) {
            highSynergyCards.push(entry);
          } else if (headerLower.includes('top cards')) {
            topCards.push(entry);
          }

          if (!seenNames.has(entry.name.toLowerCase())) {
            seenNames.add(entry.name.toLowerCase());
            categorizedCards.push(entry);
          }
        }
      }

      // Extract popular themes / tags for this commander
      const themes: EdhrecThemeLink[] = [];
      const rawTagLinks =
        container?.panels?.taglinks ||
        json?.panels?.taglinks ||
        container?.taglinks ||
        [];

      if (Array.isArray(rawTagLinks)) {
        for (const tl of rawTagLinks) {
          const label = tl?.value || tl?.name || tl?.label;
          const href = String(tl?.href || tl?.slug || '');
          const extractedSlug =
            href.split('/').filter(Boolean).pop() || formatEdhrecSlug(String(label || ''));
          if (label && extractedSlug && !['budget', 'expensive'].includes(extractedSlug)) {
            themes.push({
              name: String(label),
              slug: extractedSlug,
              count: typeof tl?.count === 'number' ? tl.count : undefined
            });
          }
        }
      }

      highSynergyCards.sort((a, b) => b.synergy - a.synergy);
      topCards.sort((a, b) => b.inclusion - a.inclusion || b.synergy - a.synergy);

      const result: EdhrecCommanderData = {
        ok: true,
        slug,
        url: candidate.url,
        isBudgetEndpoint: candidate.isBudget,
        highSynergyCards,
        topCards,
        categorizedCards,
        themes: themes.slice(0, 10)
      };

      edhrecCache.set(cacheKey, result);
      return result;
    } catch (err: any) {
      lastErrorMsg = err?.message || String(err);
      console.warn(`EDHREC intento fallido (${candidate.url}):`, lastErrorMsg);
    }
  }

  return {
    ok: false,
    slug,
    url: `${EDHREC_JSON_BASE}/commanders/${slug}.json`,
    isBudgetEndpoint: false,
    highSynergyCards: [],
    topCards: [],
    categorizedCards: [],
    themes: [],
    errorMessage:
      lastErrorMsg ||
      'No se pudo obtener respuesta de json.edhrec.com desde el navegador.'
  };
}

/**
 * Fetches EDHREC's Average Deck type distribution benchmark for a commander
 * (creatures, instants, sorceries, artifacts, enchantments, planeswalkers, lands).
 */
export async function fetchCommanderAverageDeck(
  commanderName: string,
  budgetMode: boolean = true
): Promise<EdhrecAverageDeckBenchmark> {
  const startedAt = performance.now();
  const slug = formatEdhrecSlug(commanderName);
  if (!slug) {
    return {
      ok: false,
      cached: false,
      durationMs: 0,
      errorMessage: 'Sin comandante para consultar Average Deck.'
    };
  }

  const cacheKey = `${slug}:${budgetMode ? 'budget' : 'std'}`;
  const cached = averageDeckCache.get(cacheKey);
  if (cached) {
    return {
      ...cached,
      cached: true,
      durationMs: Math.round(performance.now() - startedAt)
    };
  }

  const candidateUrls: string[] = [];
  if (budgetMode) {
    candidateUrls.push(`${EDHREC_JSON_BASE}/average-decks/${slug}/budget.json`);
  }
  candidateUrls.push(`${EDHREC_JSON_BASE}/average-decks/${slug}.json`);

  let lastErr = '';
  for (const url of candidateUrls) {
    try {
      const json = await fetchEdhrecJson(url);
      const counts: EdhrecAverageDeckCounts = {
        creature: Number(json?.creature || 0),
        instant: Number(json?.instant || 0),
        sorcery: Number(json?.sorcery || 0),
        artifact: Number(json?.artifact || 0),
        enchantment: Number(json?.enchantment || 0),
        planeswalker: Number(json?.planeswalker || 0),
        land: Number(json?.land || 0)
      };

      const total =
        counts.creature +
        counts.instant +
        counts.sorcery +
        counts.artifact +
        counts.enchantment +
        counts.planeswalker +
        counts.land;

      if (total < 30) continue;

      const result: EdhrecAverageDeckBenchmark = {
        ok: true,
        cached: false,
        durationMs: Math.round(performance.now() - startedAt),
        url,
        counts
      };
      averageDeckCache.set(cacheKey, result);
      return result;
    } catch (err: any) {
      lastErr = err?.message || String(err);
    }
  }

  return {
    ok: false,
    cached: false,
    durationMs: Math.round(performance.now() - startedAt),
    errorMessage: lastErr || 'No se pudo obtener el Average Deck de EDHREC.'
  };
}
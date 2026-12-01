import { DeckCard, ManaColor, ScryfallCard } from '../types';
import { searchByOracleTag } from './scryfallService';

export type DeckRoleKey = 'ramp' | 'draw' | 'removal' | 'boardWipe' | 'protection';

export interface RoleGapSummary {
  role: DeckRoleKey;
  label: string;
  otag: string;
  currentCount: number;
  targetCount: number;
  deficit: number;
}

export interface RoleCandidateCard {
  role: DeckRoleKey;
  roleLabel: string;
  otag: string;
  card: ScryfallCard;
}

export interface DeckRoleGapAnalysis {
  counts: {
    lands: number;
    ramp: number;
    draw: number;
    removal: number;
    boardWipe: number;
    protection: number;
  };
  gaps: RoleGapSummary[];
  roleCandidates: RoleCandidateCard[];
  durationMs: number;
  errors: string[];
}

const ROLE_TARGETS: Array<{
  role: DeckRoleKey;
  label: string;
  otag: string;
  target: number;
}> = [
  { role: 'ramp', label: 'Rampa', otag: 'otag:ramp', target: 10 },
  { role: 'draw', label: 'Robo de cartas', otag: 'otag:card-advantage', target: 10 },
  { role: 'removal', label: 'Remoción', otag: 'otag:removal', target: 8 },
  { role: 'boardWipe', label: 'Limpieza', otag: 'otag:board-wipe', target: 3 },
  { role: 'protection', label: 'Protección', otag: 'otag:protection', target: 4 }
];

function getOracleText(card: DeckCard): string {
  const scry = card.scryfallData;
  if (!scry) return '';
  return (
    scry.oracle_text ||
    scry.card_faces?.map((f) => f.oracle_text).filter(Boolean).join(' ') ||
    ''
  ).toLowerCase();
}

/**
 * Fast, zero-API heuristic count of core Commander deck pillars based on Scryfall oracle text.
 */
export function estimateDeckRoleCounts(mainboardCards: DeckCard[]): DeckRoleGapAnalysis['counts'] {
  let lands = 0;
  let ramp = 0;
  let draw = 0;
  let removal = 0;
  let boardWipe = 0;
  let protection = 0;

  for (const card of mainboardCards) {
    const qty = card.quantity || 1;
    const typeLine = (card.scryfallData?.type_line || '').toLowerCase();
    const text = getOracleText(card);

    if (typeLine.includes('land') || card.category === 'Land') {
      lands += qty;
      continue;
    }

    if (
      /add \{[wubrgc]\}|add one mana|add two mana|search your library for a .*land|create a treasure/i.test(
        text
      )
    ) {
      ramp += qty;
    }

    if (/draw (a|two|three|x|\d+) card|draw cards equal|you may play the exiled/i.test(text)) {
      draw += qty;
    }

    if (
      /destroy all |exile all |each creature gets -|deals \d+ damage to each creature/i.test(text)
    ) {
      boardWipe += qty;
    } else if (
      /destroy target|exile target|counter target|return target .* to its owner's hand|fights target/i.test(
        text
      )
    ) {
      removal += qty;
    }

    if (
      /hexproof|shroud|indestructible|protection from|phase out|prevent all combat damage/i.test(
        text
      )
    ) {
      protection += qty;
    }
  }

  return { lands, ramp, draw, removal, boardWipe, protection };
}

/**
 * Identifies the top 2-3 functional role deficits in the deck and queries Scryfall's
 * community-curated `otag:` endpoints within color identity and budget.
 */
export async function analyzeDeckRoleGapsAndFetchCandidates(params: {
  mainboardCards: DeckCard[];
  commanderColors: ManaColor[];
  budgetMaxUsd: number;
  existingMainNamesSet: Set<string>;
  excludedSet: Set<string>;
}): Promise<DeckRoleGapAnalysis> {
  const startedAt = performance.now();
  const counts = estimateDeckRoleCounts(params.mainboardCards);

  const gaps: RoleGapSummary[] = ROLE_TARGETS.map((spec) => {
    const currentCount = counts[spec.role];
    const deficit = Math.max(0, spec.target - currentCount);
    return {
      role: spec.role,
      label: spec.label,
      otag: spec.otag,
      currentCount,
      targetCount: spec.target,
      deficit
    };
  })
    .filter((g) => g.deficit > 0)
    .sort((a, b) => b.deficit / b.targetCount - a.deficit / a.targetCount);

  // Query Scryfall otag: only for the top 2 biggest role gaps to keep latency and calls minimal
  const topGapsToQuery = gaps.slice(0, 2);
  const roleCandidates: RoleCandidateCard[] = [];
  const errors: string[] = [];
  const seenNames = new Set<string>();

  await Promise.all(
    topGapsToQuery.map(async (gap) => {
      try {
        const cards = await searchByOracleTag({
          otag: gap.otag,
          colors: params.commanderColors,
          budgetMaxUsd: params.budgetMaxUsd,
          limit: 8
        });

        let addedForRole = 0;
        for (const card of cards) {
          const key = card.name.toLowerCase();
          if (
            params.existingMainNamesSet.has(key) ||
            params.excludedSet.has(key) ||
            seenNames.has(key)
          ) {
            continue;
          }
          seenNames.add(key);
          roleCandidates.push({
            role: gap.role,
            roleLabel: gap.label,
            otag: gap.otag,
            card
          });
          addedForRole += 1;
          if (addedForRole >= 3) break;
        }
      } catch (err: any) {
        errors.push(`${gap.otag}: ${err?.message || String(err)}`);
      }
    })
  );

  return {
    counts,
    gaps,
    roleCandidates,
    durationMs: Math.round(performance.now() - startedAt),
    errors
  };
}

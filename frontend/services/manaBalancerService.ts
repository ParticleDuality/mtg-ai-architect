import { DeckCard, ManaColor, ScryfallCard } from '../types';
import { fetchCardByName, parseCategoryFromType } from './scryfallService';

export interface PipAnalysis {
  colorPips: Record<ManaColor, number>;
  totalPips: number;
  percentages: Record<ManaColor, number>;
}

export interface LandBalanceResult {
  currentLandsCount: number;
  targetLandsCount: number;
  pipAnalysis: PipAnalysis;
  keptUtilityLands: DeckCard[];
  suggestedDualLands: DeckCard[];
  suggestedBasicLands: DeckCard[];
  allNewLands: DeckCard[];
  nonLandCards: DeckCard[];
  totalResultDeckCards: DeckCard[];
}

// Budget dual land recommendations (< $1 USD) organized by color pairs
const BUDGET_DUAL_LANDS: Record<string, string[]> = {
  WU: ["Command Tower", "Prairie Stream", "Azorius Chancery", "Temple of Enlightenment", "Tranquil Cove"],
  UB: ["Command Tower", "Sunken Hollow", "Dimir Aqueduct", "Temple of Deceit", "Dismal Backwater"],
  BR: ["Command Tower", "Smoldering Marsh", "Rakdos Carnarium", "Temple of Malice", "Bloodfell Caves"],
  RG: ["Command Tower", "Cinder Glade", "Gruul Turf", "Temple of Abandon", "Rugged Highlands"],
  GW: ["Command Tower", "Canopy Vista", "Selesnya Sanctuary", "Temple of Plenty", "Blossoming Sands"],
  WB: ["Command Tower", "Shineshadow Snarl", "Orzhov Basilica", "Temple of Silence", "Scoured Barrens"],
  BG: ["Command Tower", "Necroblossom Snarl", "Golgari Rot Farm", "Temple of Malady", "Jungle Hollow"],
  GU: ["Command Tower", "Vineglimmer Snarl", "Simic Growth Chamber", "Temple of Mystery", "Thornwood Falls"],
  UR: ["Command Tower", "Frostboil Snarl", "Izzet Boilerworks", "Temple of Epiphany", "Swiftwater Cliffs"],
  RW: ["Command Tower", "Furycalm Snarl", "Boros Garrison", "Temple of Triumph", "Wind-Scarred Crag"],
};

const BASIC_LAND_NAMES: Record<ManaColor, string> = {
  W: "Plains",
  U: "Island",
  B: "Swamp",
  R: "Mountain",
  G: "Forest",
  C: "Wastes"
};

/**
 * Calculates the exact mana pip count of all non-land cards in the deck
 */
export function calculatePipRatios(cards: DeckCard[], commanderColors: ManaColor[] = []): PipAnalysis {
  const colorPips: Record<ManaColor, number> = {
    W: 0,
    U: 0,
    B: 0,
    R: 0,
    G: 0,
    C: 0
  };

  cards.forEach((card) => {
    const isLand = card.category === 'Land' || card.scryfallData?.type_line?.toLowerCase().includes('land');
    if (!isLand) {
      const manaCost = card.scryfallData?.mana_cost || '';
      const matches = manaCost.match(/\{([^}]+)\}/g) || [];
      const qty = card.quantity;

      matches.forEach((sym) => {
        const inner = sym.replace(/[{}]/g, '');
        if (inner === 'W') colorPips.W += qty;
        else if (inner === 'U') colorPips.U += qty;
        else if (inner === 'B') colorPips.B += qty;
        else if (inner === 'R') colorPips.R += qty;
        else if (inner === 'G') colorPips.G += qty;
        else if (inner === 'C') colorPips.C += qty;
        else if (inner.includes('/')) {
          const parts = inner.split('/');
          parts.forEach((p) => {
            if (p === 'W') colorPips.W += 0.5 * qty;
            else if (p === 'U') colorPips.U += 0.5 * qty;
            else if (p === 'B') colorPips.B += 0.5 * qty;
            else if (p === 'R') colorPips.R += 0.5 * qty;
            else if (p === 'G') colorPips.G += 0.5 * qty;
            else if (p === 'C') colorPips.C += 0.5 * qty;
          });
        }
      });
    }
  });

  // Include colors of the commander even if spells currently have 0 pips (e.g. newly imported deck)
  commanderColors.forEach((c) => {
    if (colorPips[c] === 0) {
      colorPips[c] = 1; // baseline minimal weight
    }
  });

  const totalPips = Object.values(colorPips).reduce((a, b) => a + b, 0);

  const percentages: Record<ManaColor, number> = {
    W: totalPips > 0 ? (colorPips.W / totalPips) * 100 : 0,
    U: totalPips > 0 ? (colorPips.U / totalPips) * 100 : 0,
    B: totalPips > 0 ? (colorPips.B / totalPips) * 100 : 0,
    R: totalPips > 0 ? (colorPips.R / totalPips) * 100 : 0,
    G: totalPips > 0 ? (colorPips.G / totalPips) * 100 : 0,
    C: totalPips > 0 ? (colorPips.C / totalPips) * 100 : 0,
  };

  return { colorPips, totalPips, percentages };
}

/**
 * Automatically computes a balanced 37-land mana base consisting of:
 * 1. Preserved special utility lands (e.g. Reliquary Tower, Rogue's Passage, Sol Ring non-basics)
 * 2. High-value budget dual lands matching commander color identity
 * 3. Proportional basic lands reflecting the exact colored pip ratio
 */
export async function autoBalanceDeckLands(params: {
  cards: DeckCard[];
  commander: ScryfallCard | null;
  targetLandsCount?: number;
  preserveNonBasicLands?: boolean;
}): Promise<LandBalanceResult> {
  const targetLandsCount = params.targetLandsCount || 37;
  const preserveNonBasics = params.preserveNonBasicLands !== false;
  const commanderColors = (params.commander?.color_identity || []) as ManaColor[];

  const nonLandCards: DeckCard[] = [];
  const existingLands: DeckCard[] = [];

  params.cards.forEach((card) => {
    const isLand = card.category === 'Land' || card.scryfallData?.type_line?.toLowerCase().includes('land');
    if (isLand) {
      existingLands.push(card);
    } else {
      nonLandCards.push(card);
    }
  });

  const pipAnalysis = calculatePipRatios(nonLandCards, commanderColors);

  // Separate basic lands from special utility non-basic lands if user wants to preserve custom lands
  const basicLandNameSet = new Set(['Plains', 'Island', 'Swamp', 'Mountain', 'Forest', 'Wastes']);
  const keptUtilityLands: DeckCard[] = [];

  if (preserveNonBasics) {
    existingLands.forEach((land) => {
      const isBasic = basicLandNameSet.has(land.name);
      if (!isBasic) {
        keptUtilityLands.push(land);
      }
    });
  }

  const keptUtilitySlots = keptUtilityLands.reduce((acc, c) => acc + c.quantity, 0);
  let remainingSlots = Math.max(0, targetLandsCount - keptUtilitySlots);

  // Generate budget duals if Commander has 2 or more colors
  const suggestedDualLands: DeckCard[] = [];
  const addedLandNames = new Set(keptUtilityLands.map((l) => l.name.toLowerCase()));

  if (commanderColors.length >= 2) {
    const pairs: string[] = [];
    for (let i = 0; i < commanderColors.length; i++) {
      for (let j = i + 1; j < commanderColors.length; j++) {
        const c1 = commanderColors[i];
        const c2 = commanderColors[j];
        const key1 = `${c1}${c2}`;
        const key2 = `${c2}${c1}`;
        pairs.push(BUDGET_DUAL_LANDS[key1] ? key1 : key2);
      }
    }

    // Always add Command Tower and Exotic Orchard if 2+ colors
    const staples = ["Command Tower", "Exotic Orchard", "Path of Ancestry"];
    for (const stapleName of staples) {
      if (!addedLandNames.has(stapleName.toLowerCase()) && remainingSlots > 0) {
        const scry = await fetchCardByName(stapleName);
        if (scry) {
          suggestedDualLands.push({
            id: scry.id,
            name: scry.name,
            quantity: 1,
            scryfallData: scry,
            category: 'Land'
          });
          addedLandNames.add(stapleName.toLowerCase());
          remainingSlots--;
        }
      }
    }

    // Add up to 2-3 dual lands per color pair
    for (const pairKey of pairs) {
      const dualList = BUDGET_DUAL_LANDS[pairKey] || [];
      for (const dualName of dualList) {
        if (!addedLandNames.has(dualName.toLowerCase()) && remainingSlots > commanderColors.length * 2) {
          const scry = await fetchCardByName(dualName);
          if (scry) {
            suggestedDualLands.push({
              id: scry.id,
              name: scry.name,
              quantity: 1,
              scryfallData: scry,
              category: 'Land'
            });
            addedLandNames.add(dualName.toLowerCase());
            remainingSlots--;
          }
        }
      }
    }
  } else if (commanderColors.length === 1) {
    // Mono-colored staples
    const monoStaples = ["Myriad Landscape"];
    for (const monoLand of monoStaples) {
      if (!addedLandNames.has(monoLand.toLowerCase()) && remainingSlots > 0) {
        const scry = await fetchCardByName(monoLand);
        if (scry) {
          suggestedDualLands.push({
            id: scry.id,
            name: scry.name,
            quantity: 1,
            scryfallData: scry,
            category: 'Land'
          });
          addedLandNames.add(monoLand.toLowerCase());
          remainingSlots--;
        }
      }
    }
  }

  // Now allocate remaining slots to Basic Lands using exact pip proportions
  const suggestedBasicLands: DeckCard[] = [];
  const activeColors = commanderColors.length > 0 ? commanderColors : (['C'] as ManaColor[]);
  
  // Calculate total pips among commander's active colors
  const activeTotalPips = activeColors.reduce((acc, col) => acc + (pipAnalysis.colorPips[col] || 0), 0);

  let allocatedBasics = 0;
  const basicAllocations: Record<ManaColor, number> = { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };

  if (activeTotalPips > 0) {
    activeColors.forEach((col) => {
      const ratio = (pipAnalysis.colorPips[col] || 0) / activeTotalPips;
      const count = Math.floor(remainingSlots * ratio);
      basicAllocations[col] = Math.max(1, count); // at least 1 of each color
      allocatedBasics += basicAllocations[col];
    });

    // Distribute remainder to the color with the highest pips
    let remainder = remainingSlots - allocatedBasics;
    if (remainder > 0) {
      const sortedByPips = [...activeColors].sort(
        (a, b) => (pipAnalysis.colorPips[b] || 0) - (pipAnalysis.colorPips[a] || 0)
      );
      let idx = 0;
      while (remainder > 0) {
        const targetColor = sortedByPips[idx % sortedByPips.length];
        basicAllocations[targetColor]++;
        remainder--;
        idx++;
      }
    } else if (remainder < 0) {
      // If floor + max(1) exceeded remaining slots, subtract from lowest
      const sortedByLowest = [...activeColors].sort(
        (a, b) => (pipAnalysis.colorPips[a] || 0) - (pipAnalysis.colorPips[b] || 0)
      );
      let idx = 0;
      while (remainder < 0 && idx < sortedByLowest.length) {
        const targetColor = sortedByLowest[idx];
        if (basicAllocations[targetColor] > 1) {
          basicAllocations[targetColor]--;
          remainder++;
        }
        idx++;
      }
    }
  } else {
    // If no colored spells, distribute equally
    const perColor = Math.floor(remainingSlots / activeColors.length);
    let rem = remainingSlots % activeColors.length;
    activeColors.forEach((col) => {
      basicAllocations[col] = perColor + (rem > 0 ? 1 : 0);
      if (rem > 0) rem--;
    });
  }

  // Fetch basic land Scryfall data
  for (const col of activeColors) {
    const count = basicAllocations[col];
    if (count > 0) {
      const basicName = BASIC_LAND_NAMES[col] || 'Plains';
      const scry = await fetchCardByName(basicName);
      suggestedBasicLands.push({
        id: scry ? scry.id : `basic-${col}-${Date.now()}`,
        name: basicName,
        quantity: count,
        scryfallData: scry || undefined,
        category: 'Land'
      });
    }
  }

  const allNewLands = [...keptUtilityLands, ...suggestedDualLands, ...suggestedBasicLands];
  const totalResultDeckCards = [...nonLandCards, ...allNewLands];

  return {
    currentLandsCount: existingLands.reduce((acc, c) => acc + c.quantity, 0),
    targetLandsCount,
    pipAnalysis,
    keptUtilityLands,
    suggestedDualLands,
    suggestedBasicLands,
    allNewLands,
    nonLandCards,
    totalResultDeckCards
  };
}

import { ScryfallCard } from '../types';

export interface SynergyTag {
  id: string;
  label: string;
  otagLabel: string;
  scryfallClause: string;
}

export interface DeckSynergyProfile {
  source: 'strategy' | 'commander' | 'none';
  tags: SynergyTag[];
  combinedClause: string;
}

interface SynergyRule {
  id: string;
  label: string;
  otagLabel: string;
  scryfallClause: string;
  pattern: RegExp;
}

const STRATEGY_RULES: SynergyRule[] = [
  {
    id: 'counters',
    label: 'Contadores +1/+1',
    otagLabel: 'otag:counters-matter',
    scryfallClause: '(otag:counters-matter OR o:"+1/+1 counter")',
    pattern: /\+1\/\+1|contador|counter|proliferat|proliferar/i
  },
  {
    id: 'keywords-combat',
    label: 'Habilidades de combate',
    otagLabel: 'otag:keyword-soup',
    scryfallClause:
      '(kw:flying OR kw:vigilance OR kw:lifelink OR kw:first-strike OR kw:double-strike OR kw:indestructible OR kw:haste OR kw:deathtouch)',
    pattern:
      /keyword|palabras clave|first strike|double strike|vigilance|lifelink|indestructible|hexproof|deathtouch|menace|trample|skulk|combate|atacar|combat/i
  },
  {
    id: 'tokens',
    label: 'Fichas / Hordas',
    otagLabel: 'otag:token-generator',
    scryfallClause: '(otag:token-generator OR o:"create a")',
    pattern: /token|ficha|horda|swarm|go wide|trasgo|goblin|soldado|soldier|elfo|elf|zombie|vampir/i
  },
  {
    id: 'sacrifice',
    label: 'Sacrificio / Aristocrats',
    otagLabel: 'otag:sacrifice-outlet',
    scryfallClause: '(otag:sacrifice-outlet OR otag:death-trigger)',
    pattern: /sacrific|aristocrat|muerte|dies|death trigger|drain|drenar/i
  },
  {
    id: 'artifacts',
    label: 'Artefactos',
    otagLabel: 'otag:synergy-artifact',
    scryfallClause: '(otag:synergy-artifact OR t:artifact)',
    pattern: /artifact|artefacto|treasure|tesoro|clue|pista|food|comida|affinity/i
  },
  {
    id: 'enchantments',
    label: 'Encantamientos',
    otagLabel: 'otag:synergy-enchantment',
    scryfallClause: '(otag:synergy-enchantment OR t:enchantment)',
    pattern: /enchantment|encantamiento|constellation|aura|enchantress/i
  },
  {
    id: 'equipment',
    label: 'Equipos / Voltron',
    otagLabel: 'otag:synergy-equipment',
    scryfallClause: '(otag:synergy-equipment OR t:equipment)',
    pattern: /equipment|equipo|voltron|equip/i
  },
  {
    id: 'spellslinger',
    label: 'Instantáneos y Conjuros',
    otagLabel: 'otag:synergy-instant-sorcery',
    scryfallClause: '(otag:synergy-instant-sorcery OR otag:cantrip)',
    pattern: /spellslinger|instant|sorcery|hechizo|conjuro|storm|prowess|magecraft/i
  },
  {
    id: 'graveyard',
    label: 'Cementerio / Reanimator',
    otagLabel: 'otag:reanimate',
    scryfallClause: '(otag:reanimate OR otag:mill-self OR otag:recursion)',
    pattern: /graveyard|cementerio|reanimat|mill|recurs|flashback|unearth|delve/i
  },
  {
    id: 'blink',
    label: 'Blink / ETB',
    otagLabel: 'otag:flicker',
    scryfallClause: '(otag:flicker OR o:"enters")',
    pattern: /blink|flicker|etb|enters the battlefield|entra al campo|exile .* return/i
  },
  {
    id: 'lifegain',
    label: 'Ganancia de vida',
    otagLabel: 'otag:lifegain',
    scryfallClause: 'otag:lifegain',
    pattern: /lifegain|gain life|ganar vida|vidas|soul sister/i
  },
  {
    id: 'landfall',
    label: 'Tierras / Landfall',
    otagLabel: 'otag:landfall',
    scryfallClause: '(otag:landfall OR otag:extra-land)',
    pattern: /landfall|tierra|extra land|tierras adicionales/i
  },
  {
    id: 'burn',
    label: 'Daño directo / Burn',
    otagLabel: 'otag:burn',
    scryfallClause: '(otag:burn OR o:"damage to each opponent")',
    pattern: /daño directo|burn|ping|damage to each opponent|noncombat damage/i
  },
  {
    id: 'exile',
    label: 'Jugar desde el exilio',
    otagLabel: 'otag:impulse-draw',
    scryfallClause: '(otag:impulse-draw OR o:"from exile")',
    pattern: /exile|exilio|cascade|discover|impuls/i
  }
];

const COMMON_TRIBES: Array<{ name: string; label: string }> = [
  { name: 'goblin', label: 'Tribal Goblin' },
  { name: 'elf', label: 'Tribal Elf' },
  { name: 'zombie', label: 'Tribal Zombie' },
  { name: 'vampire', label: 'Tribal Vampire' },
  { name: 'dragon', label: 'Tribal Dragon' },
  { name: 'angel', label: 'Tribal Angel' },
  { name: 'soldier', label: 'Tribal Soldier' },
  { name: 'human', label: 'Tribal Human' },
  { name: 'wizard', label: 'Tribal Wizard' },
  { name: 'sliver', label: 'Tribal Sliver' },
  { name: 'dinosaur', label: 'Tribal Dinosaur' },
  { name: 'merfolk', label: 'Tribal Merfolk' },
  { name: 'knight', label: 'Tribal Knight' },
  { name: 'cat', label: 'Tribal Cat' },
  { name: 'pirate', label: 'Tribal Pirate' },
  { name: 'rogue', label: 'Tribal Rogue' },
  { name: 'spirit', label: 'Tribal Spirit' },
  { name: 'elemental', label: 'Tribal Elemental' },
  { name: 'eldrazi', label: 'Tribal Eldrazi' }
];

function matchRules(text: string): SynergyTag[] {
  const tags: SynergyTag[] = [];
  for (const rule of STRATEGY_RULES) {
    if (rule.pattern.test(text)) {
      tags.push({
        id: rule.id,
        label: rule.label,
        otagLabel: rule.otagLabel,
        scryfallClause: rule.scryfallClause
      });
    }
    if (tags.length >= 3) break;
  }
  return tags;
}

function detectTribeTag(text: string): SynergyTag | null {
  const lower = text.toLowerCase();
  for (const tribe of COMMON_TRIBES) {
    const regex = new RegExp(`\\b${tribe.name}s?\\b`, 'i');
    if (regex.test(lower)) {
      return {
        id: `tribe-${tribe.name}`,
        label: tribe.label,
        otagLabel: `t:${tribe.name}`,
        scryfallClause: `t:${tribe.name}`
      };
    }
  }
  return null;
}

/**
 * Deterministically extracts Scryfall synergy tags (0 API/AI calls, <1ms):
 * - If the user defined a deck strategy/objective, derives tags from that strategy.
 * - Otherwise, derives tags from the commander's oracle text and creature types.
 */
export function extractDeckSynergyProfile(
  commander: ScryfallCard | null,
  objective?: string
): DeckSynergyProfile {
  const cleanObjective = (objective || '').trim();
  const commanderOracle =
    commander?.oracle_text ||
    commander?.card_faces?.map((f) => f.oracle_text).filter(Boolean).join(' ') ||
    '';
  const commanderText = `${commander?.type_line || ''} ${commanderOracle}`.trim();

  let source: DeckSynergyProfile['source'] = 'none';
  let tags: SynergyTag[] = [];

  if (cleanObjective.length >= 3) {
    tags = matchRules(cleanObjective);
    const tribe = detectTribeTag(cleanObjective);
    if (tribe && !tags.some((t) => t.id === tribe.id)) {
      tags.unshift(tribe);
    }
    if (tags.length > 0) {
      source = 'strategy';
    }
  }

  // Fallback to commander mechanics if no strategy was specified or strategy didn't match known archetypes
  if (tags.length === 0 && commanderText) {
    tags = matchRules(commanderOracle);
    const tribe = detectTribeTag(commanderOracle);
    if (tribe && !tags.some((t) => t.id === tribe.id)) {
      tags.unshift(tribe);
    }
    if (tags.length > 0) {
      source = 'commander';
    }
  }

  const finalTags = tags.slice(0, 3);
  const combinedClause =
    finalTags.length === 0
      ? ''
      : finalTags.length === 1
        ? finalTags[0].scryfallClause
        : `(${finalTags.map((t) => t.scryfallClause).join(' OR ')})`;

  return {
    source,
    tags: finalTags,
    combinedClause
  };
}

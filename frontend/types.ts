export type ManaColor = 'W' | 'U' | 'B' | 'R' | 'G' | 'C';

export type DeckViewMode = 
  | 'text' 
  | 'compact text' 
  | 'image grid' 
  | 'image grid compact' 
  | 'image stacks' 
  | 'image stacks separate';

export interface ScryfallCard {
  id: string;
  name: string;
  mana_cost?: string;
  cmc: number;
  type_line: string;
  oracle_text?: string;
  colors?: ManaColor[];
  color_identity: ManaColor[];
  set?: string;
  set_name?: string;
  collector_number?: string;
  image_uris?: {
    small: string;
    normal: string;
    large: string;
    art_crop: string;
  };
  card_faces?: Array<{
    name: string;
    mana_cost?: string;
    type_line?: string;
    oracle_text?: string;
    image_uris?: {
      normal: string;
      small: string;
    };
  }>;
  prices: {
    usd?: string | null;
    usd_foil?: string | null;
    eur?: string | null;
  };
  legalities: Record<string, string>;
  edhrec_rank?: number;
}

export interface DeckCard {
  id: string;
  name: string;
  quantity: number;
  scryfallData?: ScryfallCard;
  isCommander?: boolean;
  isSideboard?: boolean;
  swappedFrom?: string;
  category?: 'Creature' | 'Instant' | 'Sorcery' | 'Artifact' | 'Enchantment' | 'Planeswalker' | 'Land' | 'Sideboard' | 'Other';
}

export interface BudgetConstraint {
  mode: 'per_card' | 'total_deck';
  maxPerCardUsd: number;      // e.g. 1.00, 2.50, 5.00, 10.00
  maxTotalDeckUsd: number;    // e.g. 50, 100, 200, 500
  strictBudgetEnforcement: boolean;
}

export interface DeckState {
  name: string;
  commander: ScryfallCard | null;
  partnerCommander?: ScryfallCard | null;
  cards: DeckCard[];
  objective?: string;
  targetBudget?: 'budget' | 'balanced' | 'unlimited';
  budgetConstraint: BudgetConstraint;
  viewMode?: DeckViewMode;
}

export interface EdhrecCardEntry {
  name: string;
  sanitized: string;
  synergy: number;     // e.g. 0.42 (+42% synergy)
  inclusion: number;   // percentage 0-100
  categoryHeader: string;
  label?: string;
}

export interface EdhrecThemeLink {
  name: string;
  slug: string;
  count?: number;
}

export interface EdhrecCommanderData {
  ok: boolean;
  slug: string;
  url: string;
  isBudgetEndpoint: boolean;
  highSynergyCards: EdhrecCardEntry[];
  topCards: EdhrecCardEntry[];
  categorizedCards: EdhrecCardEntry[];
  themes: EdhrecThemeLink[];
  errorMessage?: string;
}

export interface CardRecommendation {
  cardName: string;
  reason: string;
  synergyMechanic: string;
  estimatedPriceUsd: string;
  replacesCardName?: string; // If it's a swap recommendation
  replacesCardData?: ScryfallCard; // Local ScryfallCard of the outgoing card for 1-to-1 comparison
  manaBaseWarning?: string;  // Visible warning if this recommendation removes a land or weakens mana base
  roleCategory: 'Rampa' | 'Robo de cartas' | 'Remoción' | 'Limpieza' | 'Sinergia Principal' | 'Tierra' | 'Finisher';
  scryfallData?: ScryfallCard;
  budgetCompliant?: boolean;
  isSideboardCandidate?: boolean;
  edhrecSynergy?: number;   // e.g. 42 for +42%
  edhrecInclusion?: number; // e.g. 68 for 68%
  source?: string;          // e.g. 'EDHREC + Scryfall + IA'
}

export interface AgentChatMessage {
  id: string;
  sender: 'agent' | 'user';
  text: string;
  timestamp: string;
  suggestedPromptOptions?: string[];
  recommendations?: CardRecommendation[];
  reasonIfEmpty?: string;
  errorDetails?: string;
}

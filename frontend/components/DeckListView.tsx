import React, { useState } from 'react';
import { 
  Plus, 
  Trash2, 
  Eye, 
  Share2, 
  Sparkles, 
  Zap, 
  BookOpen, 
  Target, 
  Bomb, 
  ShieldCheck, 
  Loader2, 
  X,
  Compass,
  ArrowRightLeft,
  LayoutGrid,
  List,
  Layers,
  StretchHorizontal,
  Grid3X3,
  Copy as CopyIcon,
  AlertTriangle,
  Sparkle
} from 'lucide-react';
import { DeckCard, ScryfallCard, BudgetConstraint, DeckViewMode } from '../types';
import { 
  fetchCardByName, 
  parseCategoryFromType, 
  getCardImageUrl, 
  searchByOracleTag 
} from '../services/scryfallService';
import { CardAutocompleteInput } from './CardAutocompleteInput';
import { useCurrency } from '../contexts/CurrencyContext';
import { DeckSynergyProfile } from '../services/synergyTagService';

interface DeckListViewProps {
  cards: DeckCard[];
  commander: ScryfallCard | null;
  onSelectCardPreview: (card: ScryfallCard) => void;
  onRemoveCard: (id: string) => void;
  onUpdateQuantity: (id: string, delta: number) => void;
  onAddCard: (card: DeckCard) => void;
  onToggleSideboard: (id: string) => void;
  onCardHover?: (card: ScryfallCard | undefined, cardName: string, event: React.MouseEvent) => void;
  onCardLeave?: () => void;
  onOpenExport?: () => void;
  onOpenAutoBalanceLands?: () => void;
  budgetConstraint?: BudgetConstraint;
  viewMode?: DeckViewMode;
  onChangeViewMode?: (mode: DeckViewMode) => void;
  recentlyAddedCardIds?: Set<string>;
  synergyProfile?: DeckSynergyProfile;
}

interface QuickTagOption {
  id: string;
  label: string;
  otag: string;
  icon: React.ReactNode;
  description: string;
  badgeColor: string;
}

const QUICK_TAGS: QuickTagOption[] = [
  {
    id: 'ramp',
    label: 'Ramp',
    otag: 'otag:ramp',
    icon: <Zap className="w-3.5 h-3.5" />,
    description: 'Aceleración de maná, rocas y hechizos de tierras',
    badgeColor: 'hover:border-emerald-500/60 text-emerald-400 bg-emerald-950/40 border-emerald-800/50'
  },
  {
    id: 'draw',
    label: 'Card Draw',
    otag: 'otag:draw',
    icon: <BookOpen className="w-3.5 h-3.5" />,
    description: 'Robo de cartas, ventaja de mano y cantrips',
    badgeColor: 'hover:border-blue-500/60 text-blue-400 bg-blue-950/40 border-blue-800/50'
  },
  {
    id: 'removal',
    label: 'Single Removal',
    otag: 'otag:removal',
    icon: <Target className="w-3.5 h-3.5" />,
    description: 'Respuestas e interrupciones puntuales a amenazas',
    badgeColor: 'hover:border-rose-500/60 text-rose-400 bg-rose-950/40 border-rose-800/50'
  },
  {
    id: 'board-wipe',
    label: 'Board Wipe',
    otag: 'otag:board-wipe',
    icon: <Bomb className="w-3.5 h-3.5" />,
    description: 'Limpiezas masivas de criaturas y permanentes',
    badgeColor: 'hover:border-amber-500/60 text-amber-400 bg-amber-950/40 border-amber-800/50'
  },
  {
    id: 'protection',
    label: 'Protection',
    otag: 'otag:protection',
    icon: <ShieldCheck className="w-3.5 h-3.5" />,
    description: 'Contracongelantes, velo, hexproof e indestructibilidad',
    badgeColor: 'hover:border-cyan-500/60 text-cyan-400 bg-cyan-950/40 border-cyan-800/50'
  }
];

const VIEW_MODES: Array<{ id: DeckViewMode; label: string; icon: React.ReactNode }> = [
  { id: 'text', label: 'Texto', icon: <List className="w-3 h-3" /> },
  { id: 'compact text', label: 'Texto Compacto', icon: <StretchHorizontal className="w-3 h-3" /> },
  { id: 'image grid', label: 'Cuadrícula', icon: <LayoutGrid className="w-3 h-3" /> },
  { id: 'image grid compact', label: 'Cuad. Compacta', icon: <Grid3X3 className="w-3 h-3" /> },
  { id: 'image stacks', label: 'Pilas Normales', icon: <Layers className="w-3 h-3" /> },
  { id: 'image stacks separate', label: 'Pilas Separadas', icon: <CopyIcon className="w-3 h-3" /> },
];

export const DeckListView: React.FC<DeckListViewProps> = ({
  cards,
  commander,
  onSelectCardPreview,
  onRemoveCard,
  onUpdateQuantity,
  onAddCard,
  onToggleSideboard,
  onCardHover,
  onCardLeave,
  onOpenExport,
  onOpenAutoBalanceLands,
  budgetConstraint,
  viewMode = 'text',
  onChangeViewMode,
  recentlyAddedCardIds = new Set(),
  synergyProfile
}) => {
  const { currency, formatCardPrice, getDeckTotalInCurrency, formatAmountInCurrency } = useCurrency();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTag, setActiveTag] = useState<QuickTagOption | null>(null);
  const [tagResults, setTagResults] = useState<ScryfallCard[]>([]);
  const [tagError, setTagError] = useState<string | null>(null);
  const [isTagLoading, setIsTagLoading] = useState(false);
  const [addAsSideboard, setAddAsSideboard] = useState(false);
  const [useSynergyFilter, setUseSynergyFilter] = useState(true);

  // Separate mainboard from sideboard
  const mainboardCards = cards.filter(c => !c.isSideboard);
  const sideboardCards = cards.filter(c => c.isSideboard);

  const mainboardCount = mainboardCards.reduce((acc, c) => acc + c.quantity, 0);
  const sideboardCount = sideboardCards.reduce((acc, c) => acc + c.quantity, 0);

  const totalPriceInCurrency = getDeckTotalInCurrency(mainboardCards, currency);

  const categories: Array<DeckCard['category']> = [
    'Creature',
    'Instant',
    'Sorcery',
    'Artifact',
    'Enchantment',
    'Planeswalker',
    'Land',
    'Other'
  ];

  const handleSelectRealtimeSuggestion = async (cardName: string, cardData?: ScryfallCard | null) => {
    let scryCard = cardData;
    if (!scryCard) {
      scryCard = (await fetchCardByName(cardName)) || undefined;
    }
    if (scryCard) {
      onAddCard({
        id: scryCard.id,
        name: scryCard.name,
        quantity: 1,
        scryfallData: scryCard,
        isSideboard: addAsSideboard,
        category: addAsSideboard ? 'Sideboard' : parseCategoryFromType(scryCard.type_line)
      });
    }
    setSearchQuery('');
  };

  const handleTagClick = async (tag: QuickTagOption) => {
    if (activeTag?.id === tag.id) {
      setActiveTag(null);
      setTagResults([]);
      setTagError(null);
      return;
    }

    setActiveTag(tag);
    setTagError(null);
    setIsTagLoading(true);
    try {
      const budgetCap = budgetConstraint?.mode === 'per_card'
        ? budgetConstraint.maxPerCardUsd
        : undefined;

      const deckLowerNames = new Set(cards.map((c) => c.name.toLowerCase()));
      const synergyClause =
        useSynergyFilter && synergyProfile?.combinedClause ? synergyProfile.combinedClause : '';

      let results: ScryfallCard[] = [];
      if (tag.id === 'deck-synergy' && synergyProfile?.combinedClause) {
        results = await searchByOracleTag({
          otag: synergyProfile.combinedClause,
          colors: commander?.color_identity,
          budgetMaxUsd: budgetCap,
          limit: 24
        });
      } else if (synergyClause) {
        // Try combining the role tag with the deck's strategy/commander synergy first
        results = await searchByOracleTag({
          otag: `${tag.otag} ${synergyClause}`,
          colors: commander?.color_identity,
          budgetMaxUsd: budgetCap,
          limit: 24
        });
        const filteredSynergy = results.filter((c) => !deckLowerNames.has(c.name.toLowerCase()));
        if (filteredSynergy.length < 4) {
          // Graceful fallback to broader role search so results are never empty
          const broader = await searchByOracleTag({
            otag: tag.otag,
            colors: commander?.color_identity,
            budgetMaxUsd: budgetCap,
            limit: 24
          });
          const seen = new Set(filteredSynergy.map((c) => c.name.toLowerCase()));
          results = [
            ...filteredSynergy,
            ...broader.filter((c) => !deckLowerNames.has(c.name.toLowerCase()) && !seen.has(c.name.toLowerCase()))
          ];
        } else {
          results = filteredSynergy;
        }
      } else {
        results = await searchByOracleTag({
          otag: tag.otag,
          colors: commander?.color_identity,
          budgetMaxUsd: budgetCap,
          limit: 24
        });
      }

      const filtered = results.filter((c) => !deckLowerNames.has(c.name.toLowerCase()));
      setTagResults(filtered);
    } catch (err: any) {
      const msg = err?.message || String(err);
      console.error('Error buscando cartas rápidas:', err);
      setTagError(`No se pudieron cargar sugerencias: ${msg}`);
      setTagResults([]);
    } finally {
      setIsTagLoading(false);
    }
  };

  const handleQuickAddFromTag = (card: ScryfallCard, toSideboard: boolean = false) => {
    onAddCard({
      id: card.id,
      name: card.name,
      quantity: 1,
      scryfallData: card,
      isSideboard: toSideboard,
      category: toSideboard ? 'Sideboard' : parseCategoryFromType(card.type_line)
    });
  };

  const handleCardClick = async (card: DeckCard) => {
    if (card.scryfallData) {
      onSelectCardPreview(card.scryfallData);
    } else {
      const fetched = await fetchCardByName(card.name);
      if (fetched) {
        onSelectCardPreview(fetched);
      }
    }
  };

  // Render Helper: Single card in image grid format
  const renderCardImageTile = (card: DeckCard, isCompact: boolean) => {
    const isCmdr = card.isCommander || commander?.id === card.id;
    const isRecent = recentlyAddedCardIds.has(card.id);
    const imageUrl = getCardImageUrl(card.scryfallData, isCompact ? 'small' : 'normal');

    return (
      <div
        key={card.id}
        onMouseEnter={(e) => onCardHover && onCardHover(card.scryfallData, card.name, e)}
        onMouseMove={(e) => onCardHover && onCardHover(card.scryfallData, card.name, e)}
        onMouseLeave={() => onCardLeave && onCardLeave()}
        onClick={() => handleCardClick(card)}
        className={`group relative rounded-xl overflow-hidden shadow-lg border transition cursor-pointer select-none bg-slate-900 ${
          isRecent
            ? 'ring-2 ring-amber-400 border-amber-400 shadow-[0_0_15px_rgba(245,158,11,0.5)]'
            : isCmdr
              ? 'border-amber-500 shadow-amber-900/30'
              : 'border-slate-800 hover:border-amber-400/80 hover:scale-[1.03]'
        }`}
      >
        <img
          src={imageUrl}
          alt={card.name}
          className="w-full h-auto object-cover block min-h-[140px]"
          loading="lazy"
        />

        {/* Count Badge */}
        {card.quantity > 1 && (
          <span className="absolute top-1.5 left-1.5 bg-black/85 text-amber-300 font-bold px-1.5 py-0.5 rounded text-[10px] border border-amber-500/50 shadow">
            {card.quantity}x
          </span>
        )}

        {/* Commander / Newly added badge */}
        <div className="absolute top-1.5 right-1.5 flex flex-col gap-1 items-end">
          {isCmdr && (
            <span className="bg-amber-500 text-slate-950 font-black px-1.5 py-0.5 rounded text-[9px] uppercase shadow">
              Cmdr
            </span>
          )}
          {isRecent && (
            <span className="bg-emerald-500 text-slate-950 font-black px-1.5 py-0.5 rounded text-[8px] uppercase tracking-wider shadow flex items-center gap-0.5">
              <Sparkle className="w-2.5 h-2.5" /> Nueva
            </span>
          )}
          {card.swappedFrom && (
            <span
              className="bg-indigo-950/90 text-indigo-200 border border-indigo-600/60 font-bold px-1.5 py-0.5 rounded text-[8px] font-mono shadow"
              title={`Ingresó por swap reemplazando a ${card.swappedFrom}`}
            >
              ↺ Swap
            </span>
          )}
        </div>

        {/* Hover overlay with actions */}
        <div className="absolute inset-0 bg-black/60 backdrop-blur-xs opacity-0 group-hover:opacity-100 transition flex flex-col justify-between p-2">
          <div className="text-right">
            {formatCardPrice(card.scryfallData) && (
              <span className="text-[10px] font-bold font-mono text-emerald-300 bg-black/80 px-1.5 py-0.5 rounded border border-emerald-500/50">
                {formatCardPrice(card.scryfallData)}
              </span>
            )}
          </div>

          <div className="flex items-center justify-between gap-1" onClick={(e) => e.stopPropagation()}>
            <button
              onClick={() => onToggleSideboard(card.id)}
              className="px-2 py-1 bg-purple-900/80 hover:bg-purple-700 text-purple-200 text-[10px] font-semibold rounded flex items-center gap-1 transition"
              title={card.isSideboard ? 'Mover al Mazo Principal' : 'Mover al Sideboard'}
            >
              <ArrowRightLeft className="w-3 h-3" />
              <span>{card.isSideboard ? 'A Main' : 'A Side'}</span>
            </button>

            <button
              onClick={() => onRemoveCard(card.id)}
              className="p-1 text-slate-400 hover:text-rose-400 transition rounded hover:bg-slate-900"
              title="Quitar"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  // Render Helper: VERTICAL OVERLAPPING CARD STACK with fixed card box height (266px) and 232px overlap
  const renderVerticalStackColumn = (title: string, groupCards: DeckCard[], separateDuplicates: boolean) => {
    if (groupCards.length === 0) return null;
    const totalGroupQty = groupCards.reduce((acc, c) => acc + c.quantity, 0);

    const cardsToRender: Array<{ card: DeckCard; instanceKey: string }> = [];
    if (separateDuplicates) {
      groupCards.forEach((c) => {
        for (let i = 0; i < c.quantity; i++) {
          cardsToRender.push({
            card: c,
            instanceKey: `${c.id}-copy-${i}`
          });
        }
      });
    } else {
      groupCards.forEach((c) => {
        cardsToRender.push({
          card: c,
          instanceKey: c.id
        });
      });
    }

    return (
      <div key={title} className="w-[190px] flex-shrink-0 flex flex-col">
        {/* Column Header */}
        <div className="sticky top-0 z-40 flex items-center justify-between text-[11px] font-bold text-slate-300 uppercase tracking-wider bg-slate-900/95 backdrop-blur-md px-2.5 py-1.5 rounded-lg border border-slate-800 mb-2 shadow">
          <span className="truncate">{title}</span>
          <span className="text-amber-400 font-mono ml-1">({totalGroupQty})</span>
        </div>

        {/* Stack Container: 266px card height, -232px overlap leaves top 34px card name strip cleanly visible */}
        <div className="flex flex-col pt-1 pb-24">
          {cardsToRender.map((item, idx) => {
            const { card, instanceKey } = item;
            const isFirst = idx === 0;
            const isCmdr = card.isCommander || commander?.id === card.id;
            const isRecent = recentlyAddedCardIds.has(card.id);
            const imageUrl = getCardImageUrl(card.scryfallData, 'normal');

            return (
              <div
                key={instanceKey}
                onMouseEnter={(e) => onCardHover && onCardHover(card.scryfallData, card.name, e)}
                onMouseMove={(e) => onCardHover && onCardHover(card.scryfallData, card.name, e)}
                onMouseLeave={() => onCardLeave && onCardLeave()}
                onClick={() => handleCardClick(card)}
                className={`relative w-[190px] h-[266px] rounded-xl overflow-hidden shadow-md cursor-pointer transition-all duration-150 select-none bg-slate-900 hover:z-50 hover:-translate-y-4 hover:shadow-2xl ${
                  !isFirst ? '-mt-[232px]' : ''
                } ${
                  isRecent
                    ? 'ring-2 ring-amber-400 border-2 border-amber-400 shadow-[0_0_12px_rgba(245,158,11,0.5)]'
                    : isCmdr
                      ? 'border-2 border-amber-500 shadow-amber-900/30'
                      : 'border border-slate-800 hover:border-amber-400'
                }`}
                style={{ zIndex: idx }}
              >
                <img
                  src={imageUrl}
                  alt={card.name}
                  className="w-full h-full object-cover block"
                  loading="lazy"
                />

                {/* Top 34px Name & Quantity Strip */}
                <div className="absolute top-0 left-0 right-0 h-[34px] bg-gradient-to-b from-black/95 via-black/85 to-black/30 px-2 py-1 flex items-center justify-between border-b border-black/40">
                  <div className="flex items-center gap-1 min-w-0 pr-1">
                    {!separateDuplicates && card.quantity > 1 && (
                      <span className="text-[10px] font-extrabold text-amber-300 font-mono flex-shrink-0 bg-amber-500/20 px-1 rounded">
                        {card.quantity}x
                      </span>
                    )}
                    <span className="text-[10px] font-bold text-slate-100 truncate drop-shadow">
                      {card.name}
                    </span>
                  </div>

                  <div className="flex items-center gap-1 flex-shrink-0">
                    {isCmdr && (
                      <span className="text-[8px] bg-amber-500 text-slate-950 font-black px-1 rounded uppercase">
                        Cmdr
                      </span>
                    )}
                    {card.scryfallData?.mana_cost && (
                      <span className="text-[9px] font-mono text-amber-300 bg-black/80 px-1 rounded">
                        {card.scryfallData.mana_cost}
                      </span>
                    )}
                  </div>
                </div>

                {/* Floating overlay on hover */}
                <div className="absolute inset-0 bg-black/60 opacity-0 hover:opacity-100 transition flex items-end justify-between p-2 z-10" onClick={(e) => e.stopPropagation()}>
                  <button
                    onClick={() => onToggleSideboard(card.id)}
                    className="p-1 bg-purple-900/90 text-purple-200 hover:bg-purple-700 rounded text-[10px] font-bold flex items-center gap-1"
                    title="Mover a Sideboard"
                  >
                    <ArrowRightLeft className="w-3 h-3" />
                    <span>Side</span>
                  </button>

                  <button
                    onClick={() => onRemoveCard(card.id)}
                    className="p-1 bg-rose-900/90 text-rose-200 hover:bg-rose-700 rounded text-[10px]"
                    title="Quitar"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const excessCount = mainboardCount - 100;

  return (
    <div className="bg-[#12141d] border border-mtg-border rounded-xl p-4 flex flex-col h-full space-y-3">
      
      {/* Top Bar with counts, price and actions */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 pb-3 border-b border-mtg-border">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-bold text-sm text-slate-100">
              Lista del Mazo
            </h3>
            <span className="text-xs bg-slate-800 text-amber-400 px-2 py-0.5 rounded font-mono">
              {formatAmountInCurrency(totalPriceInCurrency, currency, { showCode: true })}
            </span>
            <span className={`text-xs px-2 py-0.5 rounded font-mono font-bold ${
              mainboardCount === 100 
                ? 'bg-emerald-950 text-emerald-300 border border-emerald-800' 
                : mainboardCount > 100
                  ? 'bg-rose-950 text-rose-300 border border-rose-800'
                  : 'bg-amber-950 text-amber-300 border border-amber-800'
            }`}>
              {mainboardCount} / 100 Main
            </span>
            {sideboardCount > 0 && (
              <span className="text-xs bg-purple-950 text-purple-300 border border-purple-800 px-2 py-0.5 rounded font-mono">
                {sideboardCount} Sideboard
              </span>
            )}
          </div>

          {/* Over-100 Warning Banner */}
          {mainboardCount > 100 && (
            <div className="flex items-center gap-1.5 mt-1.5 text-xs text-rose-300 bg-rose-950/60 border border-rose-800/80 px-2.5 py-1 rounded-lg">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />
              <span>
                ¡Exceso de cartas! Tienes <strong>{mainboardCount} cartas</strong> en el mazo principal. Debes eliminar <strong>{excessCount === 1 ? '1 carta' : `${excessCount} cartas`}</strong> para que sea reglamentario.
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {onOpenAutoBalanceLands && (
            <button
              onClick={onOpenAutoBalanceLands}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-bold text-xs rounded-lg transition"
              title="Equilibrar automáticamente tierras según los pips de maná"
            >
              <Compass className="w-3.5 h-3.5 text-emerald-400" />
              <span>Auto-Equilibrar</span>
            </button>
          )}

          {onOpenExport && (
            <button
              onClick={onOpenExport}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold text-xs rounded-lg transition shadow-md shadow-amber-900/20"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Exportar</span>
            </button>
          )}
        </div>
      </div>

      {/* VIEW MODES SELECTOR TOOLBAR */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0c0e14] p-1.5 rounded-xl border border-slate-800/80">
        <span className="text-[11px] font-semibold text-slate-400 px-1">
          Vista:
        </span>
        <div className="flex flex-wrap gap-1">
          {VIEW_MODES.map((mode) => {
            const isCurrent = viewMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => onChangeViewMode && onChangeViewMode(mode.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1.5 transition ${
                  isCurrent
                    ? 'bg-amber-500 text-slate-950 font-bold shadow'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
                }`}
              >
                {mode.icon}
                <span>{mode.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* QUICK-SEARCH ORACLE TAGS BAR */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 flex-wrap text-[11px]">
          <span className="font-semibold text-slate-300 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            Búsqueda Rápida por Rol (Sin duplicados):
          </span>
          <div className="flex items-center gap-2">
            {synergyProfile && synergyProfile.tags.length > 0 && (
              <label
                className="flex items-center gap-1 text-[10px] text-amber-200/90 cursor-pointer select-none"
                title="Prioriza cartas que coincidan con la estrategia o el comandante del mazo"
              >
                <input
                  type="checkbox"
                  checked={useSynergyFilter}
                  onChange={(e) => setUseSynergyFilter(e.target.checked)}
                  className="accent-amber-500 rounded"
                />
                <span>Priorizar sinergia del mazo</span>
              </label>
            )}
            <span className="text-[10px] text-slate-400 font-mono">
              Identidad:{' '}
              <strong className="text-amber-300">
                {commander?.color_identity?.length ? commander.color_identity.join('') : 'Incoloro'}
              </strong>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {synergyProfile?.combinedClause && (
            <button
              type="button"
              onClick={() =>
                handleTagClick({
                  id: 'deck-synergy',
                  label: 'Sinergia del Mazo',
                  otag: synergyProfile.combinedClause,
                  icon: <Sparkles className="w-3.5 h-3.5" />,
                  description: `Cartas alineadas con ${synergyProfile.tags.map((t) => t.label).join(', ')}`,
                  badgeColor:
                    'hover:border-amber-400/80 text-amber-300 bg-amber-950/40 border-amber-700/60'
                })
              }
              title={`Buscar cartas de sinergia: ${synergyProfile.tags.map((t) => t.label).join(', ')}`}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition select-none ${
                activeTag?.id === 'deck-synergy'
                  ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-md shadow-amber-900/30'
                  : 'hover:border-amber-400/80 text-amber-300 bg-amber-950/40 border-amber-700/60'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Sinergia del Mazo</span>
            </button>
          )}
          {QUICK_TAGS.map((tag) => {
            const isSelected = activeTag?.id === tag.id;
            return (
              <button
                key={tag.id}
                type="button"
                onClick={() => handleTagClick(tag)}
                title={tag.description}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition select-none ${
                  isSelected
                    ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-md shadow-amber-900/30'
                    : tag.badgeColor
                }`}
              >
                {tag.icon}
                <span>{tag.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* EXPANDABLE SCRYFALL OTAG RESULTS DRAWER */}
      {activeTag && (
        <div className="bg-[#0c0e16] border border-amber-500/40 rounded-xl p-3 shadow-xl transition-all">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-800 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-bold text-amber-300 flex items-center gap-1">
                {activeTag.icon} {activeTag.label} disponibles:
              </span>
              <span className="text-[11px] text-slate-400 font-mono">
                {activeTag.otag} | id&lt;={commander?.color_identity?.join('') || 'c'}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[10px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded font-mono">
                {isTagLoading ? 'Consultando...' : `${tagResults.length} cartas`}
              </span>
              <button
                onClick={() => {
                  setActiveTag(null);
                  setTagResults([]);
                  setTagError(null);
                }}
                className="text-slate-400 hover:text-white p-1 rounded hover:bg-slate-800 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {isTagLoading ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs text-amber-300">
              <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
              <span>Buscando en Scryfall por {activeTag.otag}...</span>
            </div>
          ) : tagError ? (
            <div className="p-3 bg-rose-950/40 border border-rose-800/60 rounded-lg text-xs text-rose-200 font-mono break-words">
              {tagError}
            </div>
          ) : tagResults.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-1">
              {tagResults.map((scryCard) => (
                <div
                  key={scryCard.id}
                  onMouseEnter={(e) => onCardHover && onCardHover(scryCard, scryCard.name, e)}
                  onMouseMove={(e) => onCardHover && onCardHover(scryCard, scryCard.name, e)}
                  onMouseLeave={() => onCardLeave && onCardLeave()}
                  className="bg-[#141724] border border-slate-800/80 hover:border-amber-500/50 p-2 rounded-lg flex items-center justify-between gap-2 group transition"
                >
                  <div 
                    className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer"
                    onClick={() => onSelectCardPreview(scryCard)}
                  >
                    <img
                      src={getCardImageUrl(scryCard, 'small')}
                      alt={scryCard.name}
                      className="w-6 h-8 object-cover rounded shadow flex-shrink-0 border border-slate-700/60"
                    />
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-slate-200 group-hover:text-amber-300 truncate block">
                        {scryCard.name}
                      </span>
                      <div className="flex items-center gap-1.5 text-[10px] text-slate-400 font-mono">
                        <span>{scryCard.mana_cost || 'CMC ' + scryCard.cmc}</span>
                        {formatCardPrice(scryCard) && (
                          <span className="text-emerald-400 font-bold">
                            {formatCardPrice(scryCard)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      onClick={() => handleQuickAddFromTag(scryCard, false)}
                      className="px-2 py-1 rounded text-[10px] font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 shadow flex items-center gap-1 transition"
                      title="Añadir al Mazo Principal"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Main</span>
                    </button>

                    <button
                      onClick={() => handleQuickAddFromTag(scryCard, true)}
                      className="px-2 py-1 rounded text-[10px] font-semibold bg-purple-950 text-purple-300 border border-purple-800/80 hover:bg-purple-800 hover:text-white transition"
                      title="Añadir al Sideboard"
                    >
                      <span>Side</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-4 text-center text-xs text-slate-400">
              No hay cartas nuevas sin duplicados para {activeTag.otag}.
            </div>
          )}
        </div>
      )}

      {/* Real-time Card Search and Add Input with Autocomplete */}
      <div className="flex items-center gap-2">
        <div className="flex-1">
          <CardAutocompleteInput
            value={searchQuery}
            onChange={setSearchQuery}
            onSelectCard={handleSelectRealtimeSuggestion}
            placeholder={`Escribe el nombre de una carta para ver sugerencias en tiempo real... (${addAsSideboard ? 'se añadirá a Sideboard' : 'se añadirá a Mainboard'})`}
            clearOnSelect={true}
            onCardHover={onCardHover}
            onCardLeave={onCardLeave}
          />
        </div>
        <button
          type="button"
          onClick={() => setAddAsSideboard(!addAsSideboard)}
          className={`px-3 py-2 rounded-lg text-xs font-semibold border transition flex-shrink-0 ${
            addAsSideboard
              ? 'bg-purple-950 text-purple-200 border-purple-600 shadow'
              : 'bg-[#0c0e14] text-slate-400 border-slate-800 hover:text-slate-200'
          }`}
          title="Alternar si las cartas buscadas se agregan al Sideboard o al Mazo principal"
        >
          {addAsSideboard ? 'Destino: Sideboard' : 'Destino: Mainboard'}
        </button>
      </div>

      {/* CARD LISTING BASED ON SELECTED VIEW MODE (Separated by categories) */}
      <div className="flex-1 overflow-y-auto space-y-4 pr-1 min-h-[350px]">
        
        {/* --- 1. TEXT VIEW --- */}
        {viewMode === 'text' && (
          <div className="space-y-4">
            {categories.map((cat) => {
              const categoryCards = mainboardCards.filter(c => (c.category || 'Other') === cat);
              if (categoryCards.length === 0) return null;
              const totalCategoryCount = categoryCards.reduce((acc, c) => acc + c.quantity, 0);

              return (
                <div key={cat} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-400 uppercase tracking-wider bg-slate-900/60 px-2 py-1 rounded">
                    <span>{cat}</span>
                    <span>({totalCategoryCount})</span>
                  </div>

                  <div className="divide-y divide-slate-800/40">
                    {categoryCards.map((card) => {
                      const isCmdr = card.isCommander || commander?.id === card.id;
                      const isRecent = recentlyAddedCardIds.has(card.id);
                      const price = formatCardPrice(card.scryfallData);

                      return (
                        <div
                          key={card.id}
                          onMouseEnter={(e) => onCardHover && onCardHover(card.scryfallData, card.name, e)}
                          onMouseMove={(e) => onCardHover && onCardHover(card.scryfallData, card.name, e)}
                          onMouseLeave={() => onCardLeave && onCardLeave()}
                          onClick={() => handleCardClick(card)}
                          className={`group flex items-center justify-between py-1.5 px-2 rounded cursor-pointer transition text-xs border ${
                            isRecent
                              ? 'bg-amber-500/10 border-amber-400 shadow-[0_0_10px_rgba(245,158,11,0.3)]'
                              : 'border-transparent hover:bg-amber-500/10 hover:border-amber-500/30'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <span className="font-mono text-slate-500 text-[11px] w-4 text-center">
                              {card.quantity}
                            </span>

                            {card.scryfallData && (
                              <img
                                src={getCardImageUrl(card.scryfallData, 'small')}
                                alt={card.name}
                                className="w-6 h-8 object-cover rounded shadow border border-slate-700/60 flex-shrink-0"
                              />
                            )}

                            <span
                              className={`font-medium truncate text-left transition group-hover:text-amber-300 ${
                                isCmdr ? 'text-amber-400 font-bold' : 'text-slate-200'
                              }`}
                            >
                              {card.name}
                            </span>

                            {card.scryfallData?.mana_cost && (
                              <span className="text-[10px] text-amber-200 font-mono bg-slate-900 px-1 py-0.2 rounded border border-slate-800 hidden sm:inline">
                                {card.scryfallData.mana_cost}
                              </span>
                            )}

                            {isRecent && (
                              <span className="text-[8px] bg-emerald-500 text-slate-950 font-black px-1.5 py-0.2 rounded uppercase">
                                Nueva
                              </span>
                            )}

                            {card.swappedFrom && (
                              <span
                                className="text-[9px] bg-indigo-950/70 text-indigo-300/90 border border-indigo-800/50 px-1.5 py-0.2 rounded font-mono flex-shrink-0"
                                title={`Ingresó por swap reemplazando a ${card.swappedFrom}`}
                              >
                                ↺ Swap
                              </span>
                            )}

                            {isCmdr && (
                              <span className="text-[9px] bg-amber-500/20 text-amber-300 border border-amber-500/30 px-1 rounded uppercase font-bold flex-shrink-0">
                                Comandante
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
                            {price && (
                              <span className="text-[10px] text-emerald-400/90 font-mono bg-emerald-950/40 px-1.5 py-0.5 rounded border border-emerald-800/30">
                                {price}
                              </span>
                            )}
                            <div className="flex items-center opacity-70 group-hover:opacity-100 transition gap-1">
                              <button
                                onClick={() => onToggleSideboard(card.id)}
                                className="p-1 hover:text-purple-300 text-slate-400"
                                title="Mover a Sideboard"
                              >
                                <ArrowRightLeft className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleCardClick(card)}
                                className="p-1 hover:text-amber-400 text-slate-400"
                                title="Ver carta completa"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => onRemoveCard(card.id)}
                                className="p-1 hover:text-rose-400 text-slate-500"
                                title="Quitar carta"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* --- 2. COMPACT TEXT VIEW --- */}
        {viewMode === 'compact text' && (
          <div className="space-y-3">
            {categories.map((cat) => {
              const categoryCards = mainboardCards.filter(c => (c.category || 'Other') === cat);
              if (categoryCards.length === 0) return null;
              const totalCategoryCount = categoryCards.reduce((acc, c) => acc + c.quantity, 0);

              return (
                <div key={cat} className="space-y-0.5">
                  <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider bg-slate-900/40 px-2 py-0.5 rounded flex justify-between">
                    <span>{cat}</span>
                    <span>{totalCategoryCount}</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-3 gap-y-0.5">
                    {categoryCards.map((card) => {
                      const isRecent = recentlyAddedCardIds.has(card.id);
                      return (
                        <div
                          key={card.id}
                          onMouseEnter={(e) => onCardHover && onCardHover(card.scryfallData, card.name, e)}
                          onMouseMove={(e) => onCardHover && onCardHover(card.scryfallData, card.name, e)}
                          onMouseLeave={() => onCardLeave && onCardLeave()}
                          onClick={() => handleCardClick(card)}
                          className={`flex items-center justify-between py-0.5 px-1.5 rounded text-[11px] cursor-pointer group ${
                            isRecent ? 'bg-amber-500/20 text-amber-200' : 'hover:bg-slate-800/60'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 truncate">
                            <span className="font-mono text-slate-500 text-[10px] w-3">{card.quantity}</span>
                            <span className="truncate text-slate-200 group-hover:text-amber-300 font-medium">{card.name}</span>
                            {card.swappedFrom && (
                              <span
                                className="text-[8px] text-indigo-300/90 font-mono flex-shrink-0"
                                title={`Ingresó por swap reemplazando a ${card.swappedFrom}`}
                              >
                                ↺
                              </span>
                            )}
                            {isRecent && <span className="text-[8px] text-amber-400 font-bold">*</span>}
                          </div>
                          <div className="flex items-center gap-1.5 text-[10px] font-mono text-slate-400" onClick={(e) => e.stopPropagation()}>
                            {formatCardPrice(card.scryfallData) && (
                              <span className="text-emerald-400">{formatCardPrice(card.scryfallData)}</span>
                            )}
                            <button
                              onClick={() => onToggleSideboard(card.id)}
                              className="text-slate-500 hover:text-purple-300 p-0.5"
                              title="Mover a Sideboard"
                            >
                              <ArrowRightLeft className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* --- 3. IMAGE GRID VIEW --- */}
        {viewMode === 'image grid' && (
          <div className="space-y-6">
            {categories.map((cat) => {
              const categoryCards = mainboardCards.filter(c => (c.category || 'Other') === cat);
              if (categoryCards.length === 0) return null;
              const count = categoryCards.reduce((acc, c) => acc + c.quantity, 0);

              return (
                <div key={cat} className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-300 uppercase tracking-wider bg-slate-900/80 px-2.5 py-1 rounded-lg border border-slate-800">
                    <span>{cat}</span>
                    <span className="text-amber-400 font-mono">({count})</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                    {categoryCards.map((card) => renderCardImageTile(card, false))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* --- 4. IMAGE GRID COMPACT VIEW --- */}
        {viewMode === 'image grid compact' && (
          <div className="space-y-5">
            {categories.map((cat) => {
              const categoryCards = mainboardCards.filter(c => (c.category || 'Other') === cat);
              if (categoryCards.length === 0) return null;
              const count = categoryCards.reduce((acc, c) => acc + c.quantity, 0);

              return (
                <div key={cat} className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-300 uppercase tracking-wider bg-slate-900/80 px-2.5 py-1 rounded-lg border border-slate-800">
                    <span>{cat}</span>
                    <span className="text-amber-400 font-mono">({count})</span>
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-7 gap-2">
                    {categoryCards.map((card) => renderCardImageTile(card, true))}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* --- 5. IMAGE STACKS VIEW (Pilas Normales) --- */}
        {viewMode === 'image stacks' && (
          <div className="flex gap-4 overflow-x-auto pb-6 pt-1">
            {categories.map((cat) => {
              const categoryCards = mainboardCards.filter(c => (c.category || 'Other') === cat);
              return renderVerticalStackColumn(cat, categoryCards, false);
            })}
          </div>
        )}

        {/* --- 6. IMAGE STACKS SEPARATE VIEW (Pilas Separadas) --- */}
        {viewMode === 'image stacks separate' && (
          <div className="flex gap-4 overflow-x-auto pb-6 pt-1">
            {categories.map((cat) => {
              const categoryCards = mainboardCards.filter(c => (c.category || 'Other') === cat);
              return renderVerticalStackColumn(cat, categoryCards, true);
            })}
          </div>
        )}

        {/* SIDEBOARD CATEGORY SECTION */}
        {sideboardCards.length > 0 && (
          <div className="mt-6 pt-4 border-t-2 border-purple-900/60 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-purple-300 bg-purple-950/50 border border-purple-800/60 px-3 py-1.5 rounded-lg">
              <span className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-purple-400" />
                Sideboard / Banquillo ({sideboardCount} cartas)
              </span>
              <span className="text-[10px] text-purple-300/80 font-normal">
                No cuenta para las 100 cartas principales
              </span>
            </div>

            <div className="divide-y divide-purple-950/60 bg-[#151221] rounded-xl p-2 border border-purple-900/30">
              {sideboardCards.map((card) => {
                const isRecent = recentlyAddedCardIds.has(card.id);
                return (
                  <div
                    key={card.id}
                    onMouseEnter={(e) => onCardHover && onCardHover(card.scryfallData, card.name, e)}
                    onMouseMove={(e) => onCardHover && onCardHover(card.scryfallData, card.name, e)}
                    onMouseLeave={() => onCardLeave && onCardLeave()}
                    onClick={() => handleCardClick(card)}
                    className={`flex items-center justify-between py-1.5 px-2 rounded cursor-pointer text-xs ${
                      isRecent ? 'bg-amber-500/20 border border-amber-400' : 'hover:bg-purple-900/20'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <span className="font-mono text-purple-400 text-[11px] w-3">{card.quantity}x</span>
                      <span className="truncate text-slate-200 hover:text-purple-300 font-medium">{card.name}</span>
                      <span className="text-[10px] bg-purple-900/40 text-purple-300 px-1.5 py-0.2 rounded border border-purple-800/40">
                        Sideboard
                      </span>
                      {isRecent && (
                        <span className="text-[8px] bg-emerald-500 text-slate-950 font-black px-1 rounded uppercase">
                          Nueva
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                      {formatCardPrice(card.scryfallData) && (
                        <span className="text-[10px] text-emerald-400 font-mono">
                          {formatCardPrice(card.scryfallData)}
                        </span>
                      )}
                      <button
                        onClick={() => onToggleSideboard(card.id)}
                        className="px-2 py-0.5 bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-slate-950 rounded text-[10px] font-bold transition flex items-center gap-1"
                        title="Mover al Mazo Principal"
                      >
                        <ArrowRightLeft className="w-2.5 h-2.5" />
                        <span>Mover a Main</span>
                      </button>
                      <button
                        onClick={() => onRemoveCard(card.id)}
                        className="p-1 hover:text-rose-400 text-slate-500"
                        title="Eliminar"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {cards.length === 0 && (
          <div className="py-12 text-center text-slate-500 text-xs">
            No hay cartas en el mazo. Escribe en el buscador superior para ver sugerencias en tiempo real o importa una lista.
          </div>
        )}
      </div>
    </div>
  );
};

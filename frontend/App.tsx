import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import {
  Sparkles,
  Upload,
  Layers,
  BarChart2,
  Plus,
  Crown,
  Share2,
  Compass,
  HelpCircle,
  Undo2,
  X
} from 'lucide-react';
import {
  DeckState,
  DeckCard,
  ScryfallCard,
  CardRecommendation,
  ManaColor,
  BudgetConstraint,
  DeckViewMode,
  EdhrecCommanderData
} from './types';
import {
  fetchCardsBatch,
  getCardImageUrl,
  parseCategoryFromType
} from './services/scryfallService';
import { askCommanderAgent, recalculateSwapTarget } from './services/geminiAgentService';
import { DeckListView } from './components/DeckListView';
import { DeckImportModal } from './components/DeckImportModal';
import { DeckExportModal } from './components/DeckExportModal';
import { AutoBalanceLandsModal } from './components/AutoBalanceLandsModal';
import { CardModal } from './components/CardModal';
import { AgentChatDrawer } from './components/AgentChatDrawer';
import { RecommendationsTab } from './components/RecommendationsTab';
import { CardHoverPreview, HoverPreviewState } from './components/CardHoverPreview';
import { BudgetControlPanel } from './components/BudgetControlPanel';
import { AgentDevDebugPanel } from './components/AgentDevDebugPanel';
import { CurrencyCode, useCurrency } from './contexts/CurrencyContext';
import { hasCompletedCommanderTour, startCommanderTour } from './services/productTourService';
import { extractDeckSynergyProfile } from './services/synergyTagService';

const DeckAnalyticsPanel = lazy(() =>
  import('./components/DeckAnalyticsPanel').then((m) => ({ default: m.DeckAnalyticsPanel }))
);

export default function App() {
  const { currency, setCurrency, rates, getDeckTotalInCurrency } = useCurrency();
  const [deck, setDeck] = useState<DeckState>(() => {
    const saved = localStorage.getItem('mtg_commander_deck');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return {
          ...parsed,
          budgetConstraint: parsed.budgetConstraint || {
            mode: 'per_card',
            maxPerCardUsd: 2.0,
            maxTotalDeckUsd: 75,
            strictBudgetEnforcement: true
          },
          viewMode:
            parsed.viewMode === 'image stacks compact'
              ? 'image stacks separate'
              : parsed.viewMode || 'text'
        };
      } catch (e) {
        console.error(e);
      }
    }
    return {
      name: 'Mi Mazo Commander EDH',
      commander: null,
      cards: [],
      objective: 'Sinergia de contadores +1/+1 y proliferar a bajo costo',
      targetBudget: 'budget',
      budgetConstraint: {
        mode: 'per_card',
        maxPerCardUsd: 2.0,
        maxTotalDeckUsd: 75,
        strictBudgetEnforcement: true
      },
      viewMode: 'text'
    };
  });

  const [activeTab, setActiveTab] = useState<'deck' | 'recommendations' | 'analytics'>('deck');
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isAutoBalanceModalOpen, setIsAutoBalanceModalOpen] = useState(false);
  const [previewCard, setPreviewCard] = useState<ScryfallCard | null>(null);
  const [latestRecommendations, setLatestRecommendations] = useState<CardRecommendation[]>([]);
  const [edhrecData, setEdhrecData] = useState<EdhrecCommanderData | undefined>(undefined);
  const [isRethinking, setIsRethinking] = useState(false);
  const [isChatBusy, setIsChatBusy] = useState(false);
  const [recommendationMode, setRecommendationMode] = useState<'add' | 'swap'>('add');
  const [swapRemovedAction, setSwapRemovedAction] = useState<'sideboard' | 'remove'>(() => {
    try {
      const saved = localStorage.getItem('mtg_swap_removed_action');
      return saved === 'remove' ? 'remove' : 'sideboard';
    } catch {
      return 'sideboard';
    }
  });
  const [recalculatingSwapCard, setRecalculatingSwapCard] = useState<string | null>(null);
  const [rejectedSwapCuts, setRejectedSwapCuts] = useState<Record<string, string[]>>({});
  const [hasAnalyzed, setHasAnalyzed] = useState(false);

  const handleChangeSwapRemovedAction = (action: 'sideboard' | 'remove') => {
    setSwapRemovedAction(action);
    try {
      localStorage.setItem('mtg_swap_removed_action', action);
    } catch {
      // Ignore storage errors
    }
  };
  const [reasonIfEmpty, setReasonIfEmpty] = useState<string | undefined>(undefined);
  const [errorDetails, setErrorDetails] = useState<string | undefined>(undefined);
  const [recentlyAddedCardIds, setRecentlyAddedCardIds] = useState<Set<string>>(new Set());
  const [deckImportVersion, setDeckImportVersion] = useState(0);
  const [undoStack, setUndoStack] = useState<
    Array<{
      id: string;
      label: string;
      previousCards: DeckCard[];
      previousRecommendations?: CardRecommendation[];
    }>
  >([]);
  const sampleInitRef = useRef(false);
  const tourAutoStartedRef = useRef(false);

  const registerUndo = (
    label: string,
    previousCards: DeckCard[],
    previousRecommendations?: CardRecommendation[]
  ) => {
    setUndoStack((prev) =>
      [
        ...prev,
        {
          id: `undo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          label,
          previousCards,
          previousRecommendations
        }
      ].slice(-15)
    );
  };

  const handleUndo = () => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setDeck((curr) => ({ ...curr, cards: last.previousCards }));
      if (last.previousRecommendations) {
        setLatestRecommendations(last.previousRecommendations);
      }
      return prev.slice(0, -1);
    });
  };

  const handleStartTour = () => {
    setActiveTab('deck');
    window.setTimeout(() => {
      startCommanderTour({
        onPrepareDeckTab: () => setActiveTab('deck')
      });
    }, 80);
  };

  // Auto-run interactive product tour only on the user's first visit
  useEffect(() => {
    if (tourAutoStartedRef.current || hasCompletedCommanderTour()) return;
    tourAutoStartedRef.current = true;

    const timer = window.setTimeout(() => {
      handleStartTour();
    }, 650);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Hover state for floating Scryfall card preview
  const [hoverState, setHoverState] = useState<HoverPreviewState>({
    card: null,
    cardName: '',
    x: 0,
    y: 0,
    visible: false
  });

  const handleCardHover = (
    card: ScryfallCard | undefined,
    cardName: string,
    event: React.MouseEvent
  ) => {
    setHoverState({
      card: card || null,
      cardName: cardName || card?.name || '',
      x: event.clientX,
      y: event.clientY,
      visible: true
    });
  };

  const handleCardLeave = () => {
    setHoverState((prev) => ({ ...prev, visible: false }));
  };

  useEffect(() => {
    try {
      localStorage.setItem('mtg_commander_deck', JSON.stringify(deck));
    } catch {
      // Ignore storage quota / private-mode errors
    }
  }, [deck]);

  // Mainboard vs Sideboard counts
  const mainboardCards = deck.cards.filter((c) => !c.isSideboard);
  const sideboardCards = deck.cards.filter((c) => c.isSideboard);
  const totalMainboardCards = mainboardCards.reduce((acc, c) => acc + c.quantity, 0);
  const totalSideboardCards = sideboardCards.reduce((acc, c) => acc + c.quantity, 0);
  const isDeckComplete = totalMainboardCards >= 100;
  const isDeckOverLimit = totalMainboardCards > 100;
  const excessCards = totalMainboardCards - 100;

  // Calculate real-time mainboard deck cost in USD (for agent/budget math) and in active currency (for UI)
  const currentTotalDeckPriceUsd = getDeckTotalInCurrency(mainboardCards, 'USD');
  const currentTotalDeckPriceInCurrency = getDeckTotalInCurrency(mainboardCards, currency);
  const synergyProfile = extractDeckSynergyProfile(deck.commander, deck.objective);

  // Set default sample deck if empty on first visit (StrictMode-safe with ref, zero AbortController)
  useEffect(() => {
    if (sampleInitRef.current) return;
    sampleInitRef.current = true;

    if (!deck.commander && deck.cards.length === 0) {
      const sampleCardsData = [
        { name: 'Krenko, Mob Boss', isCmdr: true, isSide: false },
        { name: 'Sol Ring', isCmdr: false, isSide: false },
        { name: 'Arcane Signet', isCmdr: false, isSide: false },
        { name: 'Goblin Chieftain', isCmdr: false, isSide: false },
        { name: 'Goblin Warchief', isCmdr: false, isSide: false },
        { name: 'Skirk Prospector', isCmdr: false, isSide: false },
        { name: 'Pashalik Mons', isCmdr: false, isSide: false },
        { name: 'Impact Tremors', isCmdr: false, isSide: false },
        { name: 'Chaos Warp', isCmdr: false, isSide: true }
      ];

      fetchCardsBatch(sampleCardsData.map((s) => s.name))
        .then((fetched) => {
          const builtCards: DeckCard[] = sampleCardsData.map((item, idx) => {
            const scry = fetched[idx];
            return {
              id: scry ? scry.id : `sample-${item.name.toLowerCase().replace(/\s+/g, '-')}`,
              name: scry ? scry.name : item.name,
              quantity: 1,
              scryfallData: scry || undefined,
              isCommander: item.isCmdr,
              isSideboard: item.isSide,
              category: item.isSide ? ('Sideboard' as const) : parseCategoryFromType(scry?.type_line)
            };
          });
          const cmdrCard = builtCards.find((c) => c.isCommander)?.scryfallData || null;
          setDeck((prev) => ({
            ...prev,
            commander: cmdrCard,
            name: 'Krenko Goblin Swarm (Budget)',
            objective: 'Generar hordas de trasgos, sacrificar para daño directo y bajo presupuesto.',
            cards: builtCards
          }));
        })
        .catch((err) => {
          console.error('[Fallo en Scryfall] cargando mazo inicial:', err);
        });
    } else if (deck.cards.some((c) => !c.scryfallData)) {
      const missingNames = deck.cards.filter((c) => !c.scryfallData).map((c) => c.name);
      fetchCardsBatch(missingNames)
        .then((fetched) => {
          let fetchIdx = 0;
          const enriched = deck.cards.map((card) => {
            if (!card.scryfallData) {
              const scry = fetched[fetchIdx++];
              return {
                ...card,
                scryfallData: scry || undefined,
                category: card.isSideboard
                  ? ('Sideboard' as const)
                  : parseCategoryFromType(scry?.type_line)
              };
            }
            return card;
          });
          setDeck((prev) => ({ ...prev, cards: enriched }));
        })
        .catch((err) => {
          console.error('[Fallo en Scryfall] enriqueciendo mazo guardado:', err);
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleImportSuccess = (
    newCommander: ScryfallCard | null,
    newCards: DeckCard[],
    objective?: string
  ) => {
    const trimmedObjective = objective?.trim() || '';
    setDeck((prev) => ({
      ...prev,
      commander: newCommander,
      partnerCommander: null,
      name: newCommander ? `${newCommander.name} EDH` : 'Mi Mazo Commander EDH',
      cards: newCards,
      objective: trimmedObjective
    }));
    setLatestRecommendations([]);
    setEdhrecData(undefined);
    setHasAnalyzed(false);
    setReasonIfEmpty(undefined);
    setErrorDetails(undefined);
    setRecentlyAddedCardIds(new Set());
    setUndoStack([]);
    setDeckImportVersion((v) => v + 1);
  };

  const handleAddCard = (newCard: DeckCard) => {
    registerUndo(`Agregada: ${newCard.name}`, deck.cards);
    setDeck((prev) => {
      const existing = prev.cards.find(
        (c) =>
          c.name.toLowerCase() === newCard.name.toLowerCase() &&
          c.isSideboard === newCard.isSideboard
      );
      if (existing) {
        return {
          ...prev,
          cards: prev.cards.map((c) =>
            c.id === existing.id ? { ...c, quantity: c.quantity + 1 } : c
          )
        };
      }
      return {
        ...prev,
        cards: [...prev.cards, newCard]
      };
    });

    setRecentlyAddedCardIds((prev) => new Set(prev).add(newCard.id));
    setTimeout(() => {
      setRecentlyAddedCardIds((prev) => {
        const next = new Set(prev);
        next.delete(newCard.id);
        return next;
      });
    }, 6000);
  };

  const handleRemoveCard = (cardId: string) => {
    const target = deck.cards.find((c) => c.id === cardId);
    if (target) {
      registerUndo(`Eliminada: ${target.name}`, deck.cards);
    }
    setDeck((prev) => ({
      ...prev,
      cards: prev.cards.filter((c) => c.id !== cardId)
    }));
  };

  const handleUpdateQuantity = (cardId: string, delta: number) => {
    const target = deck.cards.find((c) => c.id === cardId);
    if (target) {
      registerUndo(`Cantidad actualizada: ${target.name}`, deck.cards);
    }
    setDeck((prev) => ({
      ...prev,
      cards: prev.cards
        .map((c) => {
          if (c.id === cardId) {
            const newQty = c.quantity + delta;
            return newQty > 0 ? { ...c, quantity: newQty } : null;
          }
          return c;
        })
        .filter(Boolean) as DeckCard[]
    }));
  };

  const handleToggleSideboard = (cardId: string) => {
    const target = deck.cards.find((c) => c.id === cardId);
    if (target) {
      registerUndo(
        `${target.name} → ${target.isSideboard ? 'Mainboard' : 'Sideboard'}`,
        deck.cards
      );
    }
    setDeck((prev) => ({
      ...prev,
      cards: prev.cards.map((c) => {
        if (c.id === cardId) {
          const newIsSideboard = !c.isSideboard;
          return {
            ...c,
            isSideboard: newIsSideboard,
            category: newIsSideboard
              ? 'Sideboard'
              : parseCategoryFromType(c.scryfallData?.type_line)
          };
        }
        return c;
      })
    }));

    setRecentlyAddedCardIds((prev) => new Set(prev).add(cardId));
    setTimeout(() => {
      setRecentlyAddedCardIds((prev) => {
        const next = new Set(prev);
        next.delete(cardId);
        return next;
      });
    }, 4000);
  };

  const handleApplyRecommendation = (rec: CardRecommendation) => {
    const outgoingActionLabel =
      swapRemovedAction === 'sideboard' ? '(saliente a Sideboard)' : '(saliente eliminada)';
    registerUndo(
      rec.replacesCardName
        ? `Swap: ${rec.replacesCardName} → ${rec.cardName} ${outgoingActionLabel}`
        : `Agregada: ${rec.cardName}`,
      deck.cards,
      latestRecommendations
    );

    let updatedCards = [...deck.cards];
    if (rec.replacesCardName) {
      const targetLower = rec.replacesCardName.toLowerCase();
      if (swapRemovedAction === 'sideboard') {
        const outgoingIdx = updatedCards.findIndex(
          (c) => !c.isSideboard && c.name.toLowerCase() === targetLower
        );
        if (outgoingIdx !== -1) {
          const outgoingCard = updatedCards[outgoingIdx];
          if (outgoingCard.quantity > 1) {
            updatedCards[outgoingIdx] = { ...outgoingCard, quantity: outgoingCard.quantity - 1 };
            const existingSb = updatedCards.find(
              (c) => c.isSideboard && c.name.toLowerCase() === targetLower
            );
            if (existingSb) {
              updatedCards = updatedCards.map((c) =>
                c.id === existingSb.id ? { ...c, quantity: c.quantity + 1 } : c
              );
            } else {
              updatedCards.push({
                ...outgoingCard,
                id: `${outgoingCard.id}-sb-${Date.now()}`,
                quantity: 1,
                isSideboard: true,
                category: 'Sideboard'
              });
            }
          } else {
            updatedCards[outgoingIdx] = {
              ...outgoingCard,
              isSideboard: true,
              category: 'Sideboard'
            };
          }
        }
      } else {
        updatedCards = updatedCards.filter(
          (c) => !(!c.isSideboard && c.name.toLowerCase() === targetLower)
        );
      }
    }

    const scry = rec.scryfallData;
    let cardIdentifier = rec.scryfallData?.id || `rec-${Date.now()}`;

    const sideboardMatch = updatedCards.find(
      (c) => c.isSideboard && c.name.toLowerCase() === rec.cardName.toLowerCase()
    );
    if (sideboardMatch) {
      cardIdentifier = sideboardMatch.id;
      updatedCards = updatedCards.map((c) =>
        c.id === sideboardMatch.id
          ? {
              ...c,
              isSideboard: false,
              swappedFrom: rec.replacesCardName || c.swappedFrom,
              category: parseCategoryFromType(c.scryfallData?.type_line)
            }
          : c
      );
    } else {
      const exists = updatedCards.find(
        (c) => !c.isSideboard && c.name.toLowerCase() === rec.cardName.toLowerCase()
      );
      if (!exists) {
        updatedCards.push({
          id: cardIdentifier,
          name: scry ? scry.name : rec.cardName,
          quantity: 1,
          scryfallData: scry,
          isSideboard: false,
          swappedFrom: rec.replacesCardName || undefined,
          category: parseCategoryFromType(scry?.type_line)
        });
      }
    }

    setDeck((prev) => ({
      ...prev,
      cards: updatedCards
    }));

    setRecentlyAddedCardIds((prev) => new Set(prev).add(cardIdentifier));
    setTimeout(() => {
      setRecentlyAddedCardIds((prev) => {
        const next = new Set(prev);
        next.delete(cardIdentifier);
        return next;
      });
    }, 6000);

    setLatestRecommendations((prev) => prev.filter((r) => r.cardName !== rec.cardName));
  };

  const handleRecalculateSwap = async (rec: CardRecommendation) => {
    if (recalculatingSwapCard || isRethinking || isChatBusy) return;
    const key = rec.cardName.toLowerCase();
    const prevRejected = rejectedSwapCuts[key] || [];
    const nextRejected = rec.replacesCardName
      ? Array.from(new Set([...prevRejected, rec.replacesCardName]))
      : prevRejected;

    setRecalculatingSwapCard(rec.cardName);
    try {
      const res = await recalculateSwapTarget({
        deckState: deck,
        recommendation: rec,
        rejectedCutNames: nextRejected
      });
      if (res.replacesCardName) {
        setRejectedSwapCuts((prev) => ({ ...prev, [key]: nextRejected }));
        setLatestRecommendations((prev) =>
          prev.map((r) =>
            r.cardName === rec.cardName
              ? {
                  ...r,
                  replacesCardName: res.replacesCardName,
                  replacesCardData: res.replacesCardData,
                  reason: res.reason || r.reason,
                  manaBaseWarning: res.manaBaseWarning
                }
              : r
          )
        );
      }
    } finally {
      setRecalculatingSwapCard(null);
    }
  };

  // Trigger recommendation generation or rethink from the RecommendationsTab
  const handleForceRethink = async (
    overrideDeckState?: DeckState,
    themeSlug?: string,
    overrideMode?: 'add' | 'swap'
  ) => {
    if (isRethinking || isChatBusy) return;
    setIsRethinking(true);
    const activeDeck = overrideDeckState || deck;
    const activeMode = overrideMode || recommendationMode;
    const isSwapMode = activeMode === 'swap';

    try {
      const existingNames = latestRecommendations.map((r) => r.cardName);
      const isRethinkRequest = hasAnalyzed && !themeSlug && !overrideMode;
      const res = await askCommanderAgent({
        deckState: activeDeck,
        userPrompt: themeSlug
          ? isSwapMode
            ? `Optimiza mi mazo proponiendo swaps 1 a 1 enfocados en la temática "${themeSlug}" dentro del presupuesto.`
            : `Analiza mi mazo enfocándote en la temática "${themeSlug}" y recomienda las mejores cartas dentro del presupuesto.`
          : isSwapMode
            ? isRethinkRequest
              ? 'Propón nuevos swaps 1 a 1 diferentes con nuevas sinergias económicas para optimizar el mazo.'
              : 'Optimiza mi mazo actual proponiendo swaps 1 a 1 concretos (qué carta sacar y qué carta meter) dentro del presupuesto.'
            : isRethinkRequest
              ? 'Recomienda nuevamente cartas diferentes con nuevas sinergias económicas.'
              : 'Analiza mi mazo actual y recomienda las mejores cartas sinérgicas dentro del presupuesto.',
        conversationHistory: [],
        forceRethink: isRethinkRequest,
        excludedCardNames: isRethinkRequest ? existingNames : undefined,
        themeSlug,
        source: 'recommendations',
        swapMode: isSwapMode
      });
      setLatestRecommendations(res.recommendations);
      setReasonIfEmpty(res.reasonIfEmpty);
      setErrorDetails(res.error);
      if (res.edhrecData) {
        setEdhrecData(res.edhrecData);
      }
      setHasAnalyzed(true);
      if (res.detectedObjective) {
        setDeck((prev) => ({ ...prev, objective: res.detectedObjective }));
      }
    } catch (err: any) {
      const errStatus = err?.status ?? err?.statusCode ?? err?.code ?? 'N/A';
      const errMessage = err?.message || String(err);
      const errStack = err?.stack || '(sin error.stack)';
      const fullErr = `[Fallo en Agente] ${err?.name || 'Error'} (status: ${errStatus}): ${errMessage}\nStack:\n${errStack}`;
      console.error('Error en handleForceRethink:', fullErr, err);
      setReasonIfEmpty(fullErr);
      setErrorDetails(fullErr);
      setHasAnalyzed(true);
    } finally {
      setIsRethinking(false);
    }
  };

  // Re-evaluate budget compliance locally on slider change (no automatic AI call to save quota)
  const handleBudgetChange = (updated: BudgetConstraint) => {
    const updatedDeck: DeckState = {
      ...deck,
      budgetConstraint: updated
    };
    setDeck(updatedDeck);

    const cardsNeeded = Math.max(1, 100 - totalMainboardCards);
    const remainingTotal = Math.max(0, updated.maxTotalDeckUsd - currentTotalDeckPriceUsd);
    const effectiveCeiling =
      updated.mode === 'per_card'
        ? updated.maxPerCardUsd
        : isDeckComplete
          ? Math.max(0.5, Number((updated.maxTotalDeckUsd / 100).toFixed(2)))
          : Math.max(0.25, Number((remainingTotal / cardsNeeded).toFixed(2)));

    if (latestRecommendations.length > 0) {
      setLatestRecommendations((prev) => {
        const reevaluated = prev.map((rec) => {
          const usd = rec.scryfallData?.prices?.usd
            ? parseFloat(rec.scryfallData.prices.usd)
            : null;
          const compliant = usd !== null ? usd <= effectiveCeiling * 1.05 : true;
          return { ...rec, budgetCompliant: compliant };
        });
        return updated.strictBudgetEnforcement
          ? reevaluated.filter((r) => r.budgetCompliant !== false)
          : reevaluated;
      });
    }
  };

  const handleApplyBalancedLands = (balancedDeckCards: DeckCard[]) => {
    registerUndo('Base de tierras equilibrada', deck.cards);
    setDeck((prev) => ({
      ...prev,
      cards: balancedDeckCards
    }));
  };

  const handleChangeViewMode = (mode: DeckViewMode) => {
    setDeck((prev) => ({
      ...prev,
      viewMode: mode
    }));
  };

  const renderColorIdentityBadges = (colors?: ManaColor[]) => {
    if (!colors || colors.length === 0) {
      return (
        <span className="text-xs bg-slate-800 text-slate-300 px-2 py-0.5 rounded border border-slate-700">
          Incoloro
        </span>
      );
    }

    const COLOR_MAP: Record<ManaColor, { bg: string; text: string; name: string }> = {
      W: { bg: 'bg-[#f8f6d8] text-slate-900', text: 'text-amber-100', name: 'Blanco' },
      U: { bg: 'bg-[#0e68ab] text-white', text: 'text-blue-300', name: 'Azul' },
      B: { bg: 'bg-[#211e1f] text-slate-200 border border-slate-700', text: 'text-slate-400', name: 'Negro' },
      R: { bg: 'bg-[#d3202a] text-white', text: 'text-red-300', name: 'Rojo' },
      G: { bg: 'bg-[#00733e] text-white', text: 'text-emerald-300', name: 'Verde' },
      C: { bg: 'bg-slate-700 text-slate-200', text: 'text-slate-300', name: 'Incoloro' }
    };

    return (
      <div className="flex items-center gap-1">
        {colors.map((col) => (
          <span
            key={col}
            className={`w-5 h-5 rounded-full flex items-center justify-center font-bold text-[10px] shadow ${
              COLOR_MAP[col]?.bg || 'bg-slate-700'
            }`}
            title={COLOR_MAP[col]?.name}
          >
            {col}
          </span>
        ))}
      </div>
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#0b0d14] text-slate-100 relative">
      {/* Floating Card Image Tooltip on Hover */}
      <CardHoverPreview hoverState={hoverState} />

      {/* Top Navbar */}
      <header className="border-b border-mtg-border bg-[#10131d] sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-500 via-amber-600 to-amber-700 flex items-center justify-center shadow-lg shadow-amber-900/40">
              <Crown className="w-6 h-6 text-slate-950" />
            </div>
            <div>
              <h1 className="font-extrabold text-base sm:text-lg text-slate-100 flex items-center gap-2">
                Commander Architect
              </h1>
              <p className="text-[11px] text-amber-200/80 font-medium">
                Armador inteligente de mazos Commander: máxima sinergia al mejor precio.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Currency Selector: USD / EUR / COP */}
            <div
              className="flex items-center bg-[#0b0d14] p-0.5 rounded-lg border border-mtg-border text-[11px] font-mono"
              title={`Moneda de visualización | 1 USD ≈ €${rates.EUR.toFixed(2)} EUR / $${Math.round(rates.COP).toLocaleString('es-CO')} COP${rates.isLive ? ' (en vivo)' : ' (aprox.)'}`}
            >
              {(['USD', 'EUR', 'COP'] as CurrencyCode[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setCurrency(code)}
                  className={`px-2 py-1 rounded-md font-bold transition ${
                    currency === code
                      ? 'bg-amber-500 text-slate-950 shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleStartTour}
              className="flex items-center gap-1.5 px-2.5 py-1.5 bg-slate-800/80 hover:bg-slate-700 text-amber-300 border border-slate-700 hover:border-amber-500/40 rounded-lg text-xs font-semibold transition"
              title="Iniciar recorrido guiado por Commander Architect"
            >
              <HelpCircle className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden md:inline">Tour guiado</span>
            </button>

            <button
              data-tour="auto-balance-lands"
              onClick={() => setIsAutoBalanceModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 rounded-lg text-xs font-bold transition"
            >
              <Compass className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden sm:inline">Auto-Equilibrar Tierras</span>
              <span className="sm:hidden">Tierras</span>
            </button>

            <button
              onClick={() => setIsExportModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 rounded-lg text-xs font-bold transition shadow-md shadow-amber-900/20"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Exportar</span>
            </button>

            <button
              data-tour="import-deck"
              onClick={() => setIsImportModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg text-xs font-semibold transition"
            >
              <Upload className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Importar Mazo</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="max-w-7xl mx-auto px-4 py-6 flex-1 w-full flex flex-col lg:flex-row gap-6">
        {/* Left Column: Deck Info, Commander Banner, Budget Slider, Navigation, Tabs */}
        <div className="flex-1 space-y-5 min-w-0">
          {/* Commander Card Banner */}
          <div
            data-tour="deck-workspace"
            className="bg-gradient-to-r from-[#171a28] via-[#141724] to-[#12141f] border border-mtg-border rounded-2xl p-4 sm:p-5 shadow-xl flex flex-col sm:flex-row items-center sm:items-start gap-4"
          >
            {deck.commander ? (
              <img
                src={getCardImageUrl(deck.commander)}
                alt={deck.commander.name}
                onClick={() => setPreviewCard(deck.commander)}
                onMouseEnter={(e) => handleCardHover(deck.commander!, deck.commander!.name, e)}
                onMouseMove={(e) => handleCardHover(deck.commander!, deck.commander!.name, e)}
                onMouseLeave={handleCardLeave}
                className="w-24 h-34 object-cover rounded-xl shadow-lg border border-amber-500/40 cursor-pointer hover:scale-105 transition flex-shrink-0"
              />
            ) : (
              <div
                onClick={() => setIsImportModalOpen(true)}
                className="w-24 h-34 rounded-xl border-2 border-dashed border-slate-700 hover:border-amber-400 flex flex-col items-center justify-center text-slate-500 hover:text-amber-300 cursor-pointer transition flex-shrink-0 bg-slate-900/40"
              >
                <Plus className="w-6 h-6 mb-1" />
                <span className="text-[10px] font-semibold text-center px-2">
                  Definir Comandante
                </span>
              </div>
            )}

            <div className="flex-1 text-center sm:text-left space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2
                    onClick={() => deck.commander && setPreviewCard(deck.commander)}
                    className="text-lg font-bold text-slate-100 flex items-center justify-center sm:justify-start gap-2 cursor-pointer hover:text-amber-300"
                  >
                    {deck.commander ? deck.commander.name : 'Sin Comandante Seleccionado'}
                    {deck.commander && (
                      <span className="text-xs text-amber-400 font-mono bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                        {deck.commander.mana_cost}
                      </span>
                    )}
                  </h2>
                  <p className="text-xs text-slate-400">
                    {deck.commander?.type_line ||
                      'Selecciona un comandante para filtrar por su Identidad de Color.'}
                  </p>
                </div>

                <div className="flex items-center justify-center sm:justify-end gap-2">
                  <span className="text-xs text-slate-400">Identidad:</span>
                  {renderColorIdentityBadges(deck.commander?.color_identity)}
                </div>
              </div>

              {/* Deck Stats & Full Goal / Strategy description */}
              <div className="pt-2 border-t border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-slate-400">Principal:</span>
                  <span
                    className={`font-bold px-2 py-0.5 rounded ${
                      isDeckOverLimit
                        ? 'bg-rose-950 text-rose-300 border border-rose-800'
                        : isDeckComplete
                          ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                          : 'bg-amber-950 text-amber-300 border border-amber-800'
                    }`}
                  >
                    {totalMainboardCards} / 100{' '}
                    {isDeckOverLimit
                      ? `(Exceso: eliminar ${excessCards === 1 ? '1 carta' : `${excessCards} cartas`})`
                      : isDeckComplete
                        ? '(Completo)'
                        : `(Faltan ${100 - totalMainboardCards})`}
                  </span>

                  {totalSideboardCards > 0 && (
                    <span className="bg-purple-950/80 text-purple-300 border border-purple-800 px-2 py-0.5 rounded font-mono">
                      {totalSideboardCards} Sideboard
                    </span>
                  )}
                </div>

                <div className="flex items-start sm:items-center gap-1.5 text-slate-300 flex-1 sm:justify-end">
                  <span className="text-slate-400 flex-shrink-0">Estrategia:</span>
                  <span className="font-medium text-amber-300/90 whitespace-normal leading-relaxed">
                    {deck.objective || 'Sin objetivo fijado'}
                  </span>
                </div>
              </div>

              {/* Subtle Synergy Tags derived from Strategy or Commander */}
              {synergyProfile.tags.length > 0 && (
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 pt-1">
                  <span className="text-[10px] text-slate-500">
                    {synergyProfile.source === 'strategy' ? 'Sinergia (estrategia):' : 'Sinergia (comandante):'}
                  </span>
                  {synergyProfile.tags.map((tag) => (
                    <span
                      key={tag.id}
                      className="text-[10px] bg-slate-800/80 text-amber-200/85 border border-slate-700/80 px-2 py-0.5 rounded-full font-mono"
                      title={tag.otagLabel}
                    >
                      {tag.label}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Budget Control Slider Panel */}
          <BudgetControlPanel
            constraint={deck.budgetConstraint}
            onChange={handleBudgetChange}
            currentTotalDeckPrice={currentTotalDeckPriceInCurrency}
          />

          {/* Navigation Tabs */}
          <div className="flex border-b border-mtg-border text-xs font-semibold gap-2">
            <button
              onClick={() => setActiveTab('deck')}
              className={`flex items-center gap-1.5 pb-2.5 px-3 border-b-2 transition ${
                activeTab === 'deck'
                  ? 'border-amber-500 text-amber-400'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Layers className="w-4 h-4" />
              <span>Lista de Cartas ({totalMainboardCards})</span>
            </button>

            <button
              data-tour="recommendations-tab"
              onClick={() => setActiveTab('recommendations')}
              className={`flex items-center gap-1.5 pb-2.5 px-3 border-b-2 transition ${
                activeTab === 'recommendations'
                  ? 'border-amber-500 text-amber-400'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              <span>Recomendaciones del Agente ({latestRecommendations.length})</span>
            </button>

            <button
              onClick={() => setActiveTab('analytics')}
              className={`flex items-center gap-1.5 pb-2.5 px-3 border-b-2 transition ${
                activeTab === 'analytics'
                  ? 'border-amber-500 text-amber-400'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <BarChart2 className="w-4 h-4" />
              <span>Analíticas, Curva (0-7+) y Pips</span>
            </button>
          </div>

          {/* Tab Views */}
          <div className="min-h-[480px]">
            {activeTab === 'deck' && (
              <DeckListView
                cards={deck.cards}
                commander={deck.commander}
                onSelectCardPreview={setPreviewCard}
                onRemoveCard={handleRemoveCard}
                onUpdateQuantity={handleUpdateQuantity}
                onAddCard={handleAddCard}
                onToggleSideboard={handleToggleSideboard}
                onCardHover={handleCardHover}
                onCardLeave={handleCardLeave}
                onOpenExport={() => setIsExportModalOpen(true)}
                onOpenAutoBalanceLands={() => setIsAutoBalanceModalOpen(true)}
                budgetConstraint={deck.budgetConstraint}
                viewMode={deck.viewMode || 'text'}
                onChangeViewMode={handleChangeViewMode}
                recentlyAddedCardIds={recentlyAddedCardIds}
                synergyProfile={synergyProfile}
              />
            )}

            {activeTab === 'recommendations' && (
              <RecommendationsTab
                recommendations={latestRecommendations}
                isDeckComplete={isDeckComplete}
                totalCards={totalMainboardCards}
                budgetConstraint={deck.budgetConstraint}
                onApplyRecommendation={handleApplyRecommendation}
                onPreviewCard={setPreviewCard}
                onCardHover={handleCardHover}
                onCardLeave={handleCardLeave}
                onForceRethink={(themeSlug) => handleForceRethink(undefined, themeSlug)}
                onRecalculateSwap={handleRecalculateSwap}
                recalculatingSwapCard={recalculatingSwapCard}
                recommendationMode={recommendationMode}
                onChangeRecommendationMode={(mode) => setRecommendationMode(mode)}
                swapRemovedAction={swapRemovedAction}
                onChangeSwapRemovedAction={handleChangeSwapRemovedAction}
                isRethinking={isRethinking || isChatBusy}
                hasAnalyzed={hasAnalyzed}
                reasonIfEmpty={reasonIfEmpty}
                errorDetails={errorDetails}
                edhrecData={edhrecData}
              />
            )}

            {activeTab === 'analytics' && (
              <Suspense
                fallback={
                  <div className="py-12 text-center text-xs text-slate-400">
                    Cargando analíticas y curva de maná...
                  </div>
                }
              >
                <DeckAnalyticsPanel
                  cards={deck.cards}
                  commander={deck.commander}
                  onPreviewCard={setPreviewCard}
                  onCardHover={handleCardHover}
                  onCardLeave={handleCardLeave}
                  onOpenAutoBalanceLands={() => setIsAutoBalanceModalOpen(true)}
                />
              </Suspense>
            )}
          </div>
        </div>

        {/* Right Column: Interactive AI Agent Chat Drawer */}
        <div
          data-tour="agent-chat"
          className="w-full lg:w-[420px] flex-shrink-0 h-[min(680px,calc(100vh-6rem))] min-h-[420px] lg:sticky lg:top-20"
        >
          <AgentChatDrawer
            key={deckImportVersion}
            deckState={deck}
            onSelectCardPreview={setPreviewCard}
            onCardHover={handleCardHover}
            onCardLeave={handleCardLeave}
            onApplyRecommendation={handleApplyRecommendation}
            onRecommendationsReceived={(recs, emptyReason, edhrec, errStr) => {
              setLatestRecommendations(recs);
              setReasonIfEmpty(emptyReason);
              setErrorDetails(errStr);
              if (edhrec) {
                setEdhrecData(edhrec);
              }
              setHasAnalyzed(true);
            }}
            onSetObjective={(obj) => setDeck((prev) => ({ ...prev, objective: obj }))}
            isExternalBusy={isRethinking}
            onBusyChange={setIsChatBusy}
          />
        </div>
      </main>

      {/* Official Wizards of the Coast Fan Content Policy Disclaimer Footer */}
      <footer className="border-t border-mtg-border/60 bg-[#0d1018] mt-8">
        <div className="max-w-7xl mx-auto px-4 py-4 text-center text-[11px] text-slate-500 leading-relaxed">
          Commander Architect is unofficial Fan Content permitted under the Fan Content Policy. Not
          approved/endorsed by Wizards. Portions of the materials used are property of Wizards of
          the Coast. ©Wizards of the Coast LLC.
        </div>
      </footer>

      {/* Modals */}
      <DeckImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onImportSuccess={handleImportSuccess}
        onCardHover={handleCardHover}
        onCardLeave={handleCardLeave}
      />

      <DeckExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        cards={deck.cards}
        commander={deck.commander}
        deckName={deck.name}
      />

      <AutoBalanceLandsModal
        isOpen={isAutoBalanceModalOpen}
        onClose={() => setIsAutoBalanceModalOpen(false)}
        cards={deck.cards}
        commander={deck.commander}
        onApplyNewLands={handleApplyBalancedLands}
        onPreviewCard={setPreviewCard}
        onCardHover={handleCardHover}
        onCardLeave={handleCardLeave}
      />

      <CardModal card={previewCard} onClose={() => setPreviewCard(null)} />

      {/* Global Stacked Undo Toast for deck changes */}
      {undoStack.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 bg-[#161a2b]/95 border border-amber-500/60 text-slate-100 px-3.5 py-2.5 rounded-xl shadow-2xl backdrop-blur flex items-center gap-3 text-xs max-w-[90vw]">
          <div className="min-w-0">
            <span className="block truncate max-w-[240px] text-slate-200 font-medium">
              {undoStack[undoStack.length - 1].label}
            </span>
            {undoStack.length > 1 && (
              <span className="text-[10px] text-amber-300/80 font-mono">
                {undoStack.length} cambios en historial
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={handleUndo}
            className="px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg flex items-center gap-1 transition flex-shrink-0"
          >
            <Undo2 className="w-3.5 h-3.5" />
            <span>Deshacer{undoStack.length > 1 ? ` (${undoStack.length})` : ''}</span>
          </button>
          <button
            type="button"
            onClick={() => setUndoStack([])}
            className="text-slate-400 hover:text-white p-0.5 transition"
            title="Descartar historial de deshacer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {import.meta.env.DEV && <AgentDevDebugPanel />}
    </div>
  );
}
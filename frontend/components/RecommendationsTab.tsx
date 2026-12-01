import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  Check,
  ArrowRightLeft,
  DollarSign,
  Eye,
  ShieldAlert,
  CheckCircle2,
  RefreshCw,
  AlertTriangle,
  Wand2,
  TrendingUp,
  Database
} from 'lucide-react';
import {
  CardRecommendation,
  ScryfallCard,
  BudgetConstraint,
  EdhrecCommanderData
} from '../types';
import { getCardImageUrl, fetchCardByName } from '../services/scryfallService';
import { useCurrency } from '../contexts/CurrencyContext';
import {
  getQuotaStatus,
  QuotaStatus,
  refreshQuotaStatus,
  subscribeQuotaStatus
} from '../services/quotaService';

interface RecommendationsTabProps {
  recommendations: CardRecommendation[];
  isDeckComplete: boolean;
  totalCards: number;
  budgetConstraint: BudgetConstraint;
  onApplyRecommendation: (rec: CardRecommendation) => void;
  onPreviewCard: (card: ScryfallCard) => void;
  onCardHover?: (card: ScryfallCard | undefined, cardName: string, event: React.MouseEvent) => void;
  onCardLeave?: () => void;
  onForceRethink?: (themeSlug?: string) => void;
  onRecalculateSwap?: (rec: CardRecommendation) => void;
  recalculatingSwapCard?: string | null;
  recommendationMode?: 'add' | 'swap';
  onChangeRecommendationMode?: (mode: 'add' | 'swap') => void;
  swapRemovedAction?: 'sideboard' | 'remove';
  onChangeSwapRemovedAction?: (action: 'sideboard' | 'remove') => void;
  isRethinking?: boolean;
  hasAnalyzed?: boolean;
  reasonIfEmpty?: string;
  errorDetails?: string;
  edhrecData?: EdhrecCommanderData;
}

export const RecommendationsTab: React.FC<RecommendationsTabProps> = ({
  recommendations,
  isDeckComplete,
  totalCards,
  budgetConstraint,
  onApplyRecommendation,
  onPreviewCard,
  onCardHover,
  onCardLeave,
  onForceRethink,
  onRecalculateSwap,
  recalculatingSwapCard = null,
  recommendationMode = 'add',
  onChangeRecommendationMode,
  swapRemovedAction = 'sideboard',
  onChangeSwapRemovedAction,
  isRethinking = false,
  hasAnalyzed = false,
  reasonIfEmpty,
  errorDetails,
  edhrecData
}) => {
  const { currency, formatCardPrice, formatUsdAmount, getCardPriceInCurrency, formatAmountInCurrency } =
    useCurrency();
  const [quota, setQuota] = useState<QuotaStatus>(() => getQuotaStatus());

  useEffect(() => {
    refreshQuotaStatus();
    return subscribeQuotaStatus(() => setQuota(getQuotaStatus()));
  }, []);

  const handleInspectCard = async (rec: CardRecommendation) => {
    if (rec.scryfallData) {
      onPreviewCard(rec.scryfallData);
    } else {
      try {
        const fetched = await fetchCardByName(rec.cardName);
        if (fetched) {
          onPreviewCard(fetched);
        }
      } catch (err: any) {
        console.error('[Fallo en Scryfall] al inspeccionar carta:', err?.message, err?.stack);
      }
    }
  };

  const ceilingText =
    budgetConstraint.mode === 'per_card'
      ? `${formatUsdAmount(budgetConstraint.maxPerCardUsd, { showCode: true })}/carta`
      : `presupuesto total de ${formatUsdAmount(budgetConstraint.maxTotalDeckUsd, { showCode: true })}`;

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-amber-950/40 via-[#181c2b] to-[#121522] border border-amber-500/30 rounded-xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <Sparkles className="w-5 h-5 text-amber-400" />
            <h3 className="font-bold text-sm text-amber-200">
              {isDeckComplete
                ? 'Optimizaciones y Swaps Económicos'
                : `Completar a 100 cartas (Faltan ${Math.max(0, 100 - totalCards)})`}
            </h3>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Restricción activa: <strong className="text-amber-300 font-mono">{ceilingText}</strong>. Recomendaciones filtradas por sinergia e identidad de color.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {quota.loaded && !quota.unlimited && (
            <span
              className={`text-[11px] font-mono font-semibold px-2.5 py-1 rounded-lg border ${
                quota.remaining === 0
                  ? 'bg-rose-950/60 border-rose-700/60 text-rose-300'
                  : quota.remaining <= 3
                    ? 'bg-amber-950/60 border-amber-700/60 text-amber-300'
                    : 'bg-emerald-950/50 border-emerald-800/50 text-emerald-300'
              }`}
              title="Consultas al asistente IA restantes hoy"
            >
              {quota.remaining}/{quota.limit} IA hoy
            </span>
          )}
          {onForceRethink && (
            <button
              onClick={() => onForceRethink()}
              disabled={isRethinking}
              className="px-3 py-1.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold rounded-lg text-xs flex items-center gap-1.5 shadow transition disabled:opacity-50"
              title="Ejecutar una nueva búsqueda de recomendaciones"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRethinking ? 'animate-spin' : ''}`} />
              <span>
                {isRethinking
                  ? 'Analizando...'
                  : hasAnalyzed
                    ? 'Recomendar nuevamente'
                    : 'Ejecutar recomendación'}
              </span>
            </button>
          )}

          <div className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300">
            {recommendations.length} activas
          </div>
        </div>
      </div>

      {/* Mode Switcher (Adiciones vs. Swaps 1 a 1) & Outgoing Card Action Toggle */}
      {(onChangeRecommendationMode || onChangeSwapRemovedAction) && (
        <div className="bg-[#12141f] border border-mtg-border rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          {onChangeRecommendationMode && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-semibold text-slate-400">Modo:</span>
              <div className="flex bg-[#0b0d14] p-0.5 rounded-lg border border-slate-800 text-[11px]">
                <button
                  type="button"
                  onClick={() => onChangeRecommendationMode('add')}
                  className={`px-2.5 py-1 rounded-md font-semibold transition ${
                    recommendationMode === 'add'
                      ? 'bg-amber-500 text-slate-950 font-bold shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Sugerir adiciones
                </button>
                <button
                  type="button"
                  onClick={() => onChangeRecommendationMode('swap')}
                  className={`px-2.5 py-1 rounded-md font-semibold flex items-center gap-1 transition ${
                    recommendationMode === 'swap'
                      ? 'bg-amber-500 text-slate-950 font-bold shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <ArrowRightLeft className="w-3 h-3" />
                  <span>Optimizar / Swaps 1 a 1</span>
                </button>
              </div>
            </div>
          )}

          {onChangeSwapRemovedAction && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] text-slate-400">Al hacer swap:</span>
              <div className="flex bg-[#0b0d14] p-0.5 rounded-lg border border-slate-800 text-[10px]">
                <button
                  type="button"
                  onClick={() => onChangeSwapRemovedAction('sideboard')}
                  className={`px-2 py-0.5 rounded font-semibold transition ${
                    swapRemovedAction === 'sideboard'
                      ? 'bg-purple-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Mover al Sideboard
                </button>
                <button
                  type="button"
                  onClick={() => onChangeSwapRemovedAction('remove')}
                  className={`px-2 py-0.5 rounded font-semibold transition ${
                    swapRemovedAction === 'remove'
                      ? 'bg-rose-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Eliminar
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Themes / Archetypes Quick Filter if available */}
      {edhrecData?.ok && edhrecData.themes.length > 0 && onForceRethink && (
        <div className="bg-[#12141f] border border-mtg-border rounded-xl p-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[11px] font-semibold text-slate-300 flex items-center gap-1">
            <TrendingUp className="w-3.5 h-3.5 text-blue-400" />
            Temáticas populares para este comandante:
          </span>
          {edhrecData.themes.slice(0, 7).map((theme) => (
            <button
              key={theme.slug}
              onClick={() => onForceRethink(theme.slug)}
              disabled={isRethinking}
              className="text-[11px] bg-blue-950/40 hover:bg-blue-900/60 text-blue-200 border border-blue-800/50 px-2.5 py-0.5 rounded-full transition disabled:opacity-50"
              title={`Buscar recomendaciones enfocadas en ${theme.name}`}
            >
              {theme.name}
            </button>
          ))}
        </div>
      )}

      {/* Technical error diagnostic banner (dev-only) */}
      {import.meta.env.DEV && errorDetails && recommendations.length > 0 && (
        <div className="bg-rose-950/30 border border-rose-800/60 rounded-xl p-3 text-xs text-rose-200 space-y-1">
          <div className="flex items-center gap-1.5 font-bold text-rose-300">
            <AlertTriangle className="w-4 h-4 text-rose-400 flex-shrink-0" />
            <span>Diagnóstico técnico (respaldo activo):</span>
          </div>
          <pre className="font-mono text-[10px] text-rose-100/90 whitespace-pre-wrap break-words max-h-36 overflow-y-auto bg-black/40 p-2 rounded border border-rose-900/40">
            {errorDetails}
          </pre>
        </div>
      )}

      {/* Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {recommendations.map((rec, index) => {
          const card = rec.scryfallData;
          const imageUrl = getCardImageUrl(card, 'normal');
          const isCompliant = rec.budgetCompliant !== false;

          return (
            <div
              key={`${rec.cardName}-${index}`}
              onMouseEnter={(e) => onCardHover && onCardHover(card, rec.cardName, e)}
              onMouseMove={(e) => onCardHover && onCardHover(card, rec.cardName, e)}
              onMouseLeave={() => onCardLeave && onCardLeave()}
              className="bg-[#141724] border border-mtg-border hover:border-amber-500/60 rounded-xl overflow-hidden shadow-lg transition flex flex-col justify-between group"
            >
              <div className="p-4 space-y-3">
                <div className="flex gap-3">
                  <div
                    onClick={() => handleInspectCard(rec)}
                    className="relative cursor-pointer overflow-hidden rounded-lg shadow-md border border-slate-800 flex-shrink-0 group-hover:border-amber-500/40"
                  >
                    <img
                      src={imageUrl}
                      alt={rec.cardName}
                      className="w-16 h-22 object-cover rounded transition duration-200 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-black/40 opacity-0 hover:opacity-100 flex items-center justify-center transition">
                      <Eye className="w-4 h-4 text-amber-300" />
                    </div>
                  </div>

                  <div className="flex-1 min-w-0">
                    <button
                      onClick={() => handleInspectCard(rec)}
                      className="font-bold text-sm text-amber-300 hover:underline truncate block text-left"
                    >
                      {rec.cardName}
                    </button>
                    <span className="text-[11px] text-slate-400 block font-medium truncate">
                      {card?.type_line || rec.roleCategory}
                    </span>

                    <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                      <span
                        className={`text-xs font-semibold font-mono px-2 py-0.5 rounded flex items-center gap-1 ${
                          isCompliant
                            ? 'text-emerald-300 bg-emerald-950/70 border border-emerald-800/40'
                            : 'text-amber-300 bg-amber-950/70 border border-amber-800/40'
                        }`}
                      >
                        {formatCardPrice(card, { showCode: true }) || rec.estimatedPriceUsd}
                      </span>
                      <span className="text-[10px] text-slate-300 bg-slate-800 px-2 py-0.5 rounded">
                        {rec.roleCategory}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Badges: EDHREC Synergy + Budget */}
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  {typeof rec.edhrecSynergy === 'number' && (
                    <span className="text-blue-300 flex items-center gap-1 bg-blue-950/60 px-2 py-0.5 rounded border border-blue-800/60 font-mono font-semibold">
                      <TrendingUp className="w-3 h-3 text-blue-400" />
                      {rec.edhrecSynergy >= 0 ? `+${rec.edhrecSynergy}%` : `${rec.edhrecSynergy}%`} EDHREC
                      {typeof rec.edhrecInclusion === 'number' && rec.edhrecInclusion > 0
                        ? ` (${rec.edhrecInclusion}%)`
                        : ''}
                    </span>
                  )}

                  {rec.isSideboardCandidate ? (
                    <span className="text-purple-300 flex items-center gap-1 bg-purple-950/60 px-2 py-0.5 rounded border border-purple-800/50">
                      ★ Carta de tu Sideboard
                    </span>
                  ) : isCompliant ? (
                    <span className="text-emerald-400 flex items-center gap-1 bg-emerald-950/40 px-2 py-0.5 rounded border border-emerald-900/50">
                      <CheckCircle2 className="w-3 h-3" />
                      En presupuesto
                    </span>
                  ) : (
                    <span className="text-amber-400 flex items-center gap-1 bg-amber-950/40 px-2 py-0.5 rounded border border-amber-900/50">
                      <ShieldAlert className="w-3 h-3" />
                      Sobre el tope
                    </span>
                  )}
                </div>

                {/* Synergy Explanation */}
                <div className="bg-[#0e1017] border border-slate-800/80 rounded-lg p-2.5 text-xs text-slate-300 space-y-1">
                  <div className="text-[10px] font-semibold text-amber-400 uppercase tracking-wide">
                    Sinergia: {rec.synergyMechanic}
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">{rec.reason}</p>
                </div>

                {/* Side-by-Side 1-to-1 Swap Comparison (Sale vs. Entra) + Recalculate Cut */}
                {rec.replacesCardName && (() => {
                  const outCard = rec.replacesCardData;
                  const outThumb = outCard ? getCardImageUrl(outCard, 'small') : null;
                  const inThumb = card ? getCardImageUrl(card, 'small') : null;
                  const cmcDelta =
                    typeof card?.cmc === 'number' && typeof outCard?.cmc === 'number'
                      ? card.cmc - outCard.cmc
                      : null;
                  const inPriceVal = getCardPriceInCurrency(card, currency);
                  const outPriceVal = getCardPriceInCurrency(outCard, currency);
                  const priceDelta =
                    inPriceVal !== null && outPriceVal !== null ? inPriceVal - outPriceVal : null;

                  return (
                    <div className="bg-[#0b0d15] border border-slate-800 rounded-xl p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                          <ArrowRightLeft className="w-3 h-3 text-amber-400" />
                          Comparativa 1 a 1
                        </span>
                        <div className="flex items-center gap-1 flex-wrap">
                          {cmcDelta !== null && (
                            <span
                              className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                                cmcDelta < 0
                                  ? 'bg-emerald-950/70 text-emerald-300 border-emerald-800/50'
                                  : cmcDelta > 0
                                    ? 'bg-amber-950/70 text-amber-300 border-amber-800/50'
                                    : 'bg-slate-800 text-slate-300 border-slate-700'
                              }`}
                            >
                              {cmcDelta > 0 ? `+${cmcDelta}` : cmcDelta} CMC
                            </span>
                          )}
                          {priceDelta !== null && (
                            <span
                              className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                                priceDelta <= 0
                                  ? 'bg-emerald-950/70 text-emerald-300 border-emerald-800/50'
                                  : 'bg-slate-800 text-slate-300 border-slate-700'
                              }`}
                            >
                              {priceDelta > 0 ? '+' : '-'}
                              {formatAmountInCurrency(Math.abs(priceDelta), currency)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        {/* Outgoing card (Sale) */}
                        <div
                          onMouseEnter={(e) => {
                            e.stopPropagation();
                            onCardHover && onCardHover(outCard, rec.replacesCardName!, e);
                          }}
                          onMouseMove={(e) => {
                            e.stopPropagation();
                            onCardHover && onCardHover(outCard, rec.replacesCardName!, e);
                          }}
                          onMouseLeave={() => onCardLeave && onCardLeave()}
                          onClick={() =>
                            outCard
                              ? onPreviewCard(outCard)
                              : fetchCardByName(rec.replacesCardName!).then(
                                  (c) => c && onPreviewCard(c)
                                )
                          }
                          className="bg-rose-950/25 border border-rose-900/50 hover:border-rose-500/60 rounded-lg p-1.5 flex items-center gap-2 cursor-pointer transition"
                        >
                          {outThumb ? (
                            <img
                              src={outThumb}
                              alt={rec.replacesCardName}
                              className="w-8 h-11 object-cover rounded flex-shrink-0 opacity-85"
                            />
                          ) : (
                            <div className="w-8 h-11 rounded bg-rose-950/60 border border-rose-900/50 flex items-center justify-center text-[8px] text-rose-300 font-mono flex-shrink-0">
                              SALE
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <span className="text-[9px] font-bold uppercase text-rose-400 block">
                              Sale
                            </span>
                            <span className="text-[11px] font-semibold text-rose-200 truncate block">
                              {rec.replacesCardName}
                            </span>
                            <span className="text-[9px] font-mono text-slate-400">
                              {typeof outCard?.cmc === 'number' ? `CMC ${outCard.cmc}` : ''}
                              {formatCardPrice(outCard) ? ` · ${formatCardPrice(outCard)}` : ''}
                            </span>
                          </div>
                        </div>

                        {/* Incoming card (Entra) */}
                        <div
                          onClick={() => handleInspectCard(rec)}
                          className="bg-emerald-950/25 border border-emerald-800/50 hover:border-emerald-500/60 rounded-lg p-1.5 flex items-center gap-2 cursor-pointer transition"
                        >
                          {inThumb ? (
                            <img
                              src={inThumb}
                              alt={rec.cardName}
                              className="w-8 h-11 object-cover rounded flex-shrink-0"
                            />
                          ) : (
                            <div className="w-8 h-11 rounded bg-emerald-950/60 border border-emerald-800/50 flex items-center justify-center text-[8px] text-emerald-300 font-mono flex-shrink-0">
                              ENTRA
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <span className="text-[9px] font-bold uppercase text-emerald-400 block">
                              Entra
                            </span>
                            <span className="text-[11px] font-semibold text-emerald-200 truncate block">
                              {rec.cardName}
                            </span>
                            <span className="text-[9px] font-mono text-slate-400">
                              {typeof card?.cmc === 'number' ? `CMC ${card.cmc}` : ''}
                              {formatCardPrice(card) ? ` · ${formatCardPrice(card)}` : ''}
                            </span>
                          </div>
                        </div>
                      </div>

                      {onRecalculateSwap && (
                        <button
                          type="button"
                          onClick={() => onRecalculateSwap(rec)}
                          disabled={Boolean(recalculatingSwapCard) || isRethinking}
                          className="w-full py-1 text-[10px] font-semibold text-slate-300 hover:text-amber-300 bg-slate-800/70 hover:bg-slate-800 border border-slate-700/80 rounded-lg flex items-center justify-center gap-1 transition disabled:opacity-50"
                          title="Pedir a Urza otro corte alternativo para esta carta"
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${
                              recalculatingSwapCard === rec.cardName
                                ? 'animate-spin text-amber-400'
                                : ''
                            }`}
                          />
                          <span>Proponer otro corte</span>
                        </button>
                      )}
                    </div>
                  );
                })()}

                {/* Mana-base impact warning before applying */}
                {rec.manaBaseWarning && (
                  <div className="flex items-start gap-1.5 text-[11px] text-amber-200 bg-amber-950/50 border border-amber-600/50 px-2.5 py-1.5 rounded-lg">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0 mt-0.5" />
                    <span className="leading-snug">{rec.manaBaseWarning}</span>
                  </div>
                )}
              </div>

              {/* Action Button */}
              <div className="p-3 bg-[#181c2b] border-t border-mtg-border flex items-center justify-end">
                <button
                  onClick={() => onApplyRecommendation(rec)}
                  className="w-full justify-center px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold rounded-lg flex items-center gap-1.5 transition shadow"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{rec.replacesCardName ? 'Efectuar Swap' : 'Agregar al Mazo'}</span>
                </button>
              </div>
            </div>
          );
        })}

        {/* INITIAL READY STATE (before first analysis) */}
        {recommendations.length === 0 && !hasAnalyzed && (
          <div className="col-span-full py-12 px-6 bg-[#141724] border border-mtg-border rounded-2xl text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-amber-500/10 border border-amber-500/30 flex items-center justify-center mx-auto text-amber-400">
              <Wand2 className="w-6 h-6" />
            </div>
            <div className="max-w-lg mx-auto space-y-2">
              <h4 className="font-bold text-base text-slate-100">
                Listo para analizar tu mazo con Urza IA
              </h4>
              <p className="text-xs text-slate-400 leading-relaxed">
                Haz clic abajo para evaluar la sinergia de tu comandante, detectar oportunidades de mejora y obtener recomendaciones ajustadas a tu presupuesto.
              </p>
            </div>
            {onForceRethink && (
              <button
                onClick={() => onForceRethink()}
                disabled={isRethinking}
                className="px-5 py-2.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold rounded-xl text-xs inline-flex items-center gap-2 shadow-lg shadow-amber-900/20 transition disabled:opacity-50"
              >
                <Sparkles className={`w-4 h-4 ${isRethinking ? 'animate-spin' : ''}`} />
                <span>
                  {isRethinking ? 'Analizando sinergias...' : 'Ejecutar recomendación'}
                </span>
              </button>
            )}
          </div>
        )}

        {/* EXPLICIT DIAGNOSTIC WHEN NO RECOMMENDATIONS FOUND AFTER SEARCH */}
        {recommendations.length === 0 && hasAnalyzed && (
          <div className="col-span-full py-12 px-6 bg-[#141724] border border-amber-500/30 rounded-2xl text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-amber-500/10 border border-amber-500/30 flex items-center justify-center mx-auto text-amber-400">
              <AlertTriangle className="w-6 h-6" />
            </div>

            <div className="max-w-2xl mx-auto space-y-2">
              <h4 className="font-bold text-base text-slate-100">
                El agente no devolvió recomendaciones bajo los filtros actuales
              </h4>
              <div className="text-xs text-slate-300 leading-relaxed bg-[#0c0e14] p-3.5 rounded-xl border border-slate-800 text-left space-y-1">
                <strong className="text-amber-300 block">Diagnóstico Técnico de Urza:</strong>
                <pre className="font-mono text-[10px] text-amber-100/90 break-words whitespace-pre-wrap max-h-48 overflow-y-auto">
                  {errorDetails ||
                    reasonIfEmpty ||
                    'Las restricciones combinadas de presupuesto estricto, identidad de color del comandante y sinergias ya cubiertas impiden encontrar nuevas cartas elegibles.'}
                </pre>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              {onForceRethink && (
                <button
                  onClick={() => onForceRethink()}
                  disabled={isRethinking}
                  className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg text-xs flex items-center gap-1.5 transition"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRethinking ? 'animate-spin' : ''}`} />
                  <span>Recomendar nuevamente con nuevos criterios</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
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
  isRethinking = false,
  hasAnalyzed = false,
  reasonIfEmpty,
  errorDetails,
  edhrecData
}) => {
  const { formatCardPrice, formatUsdAmount } = useCurrency();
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
            {edhrecData?.ok && (
              <span className="text-[10px] bg-blue-950/80 text-blue-300 border border-blue-700/60 px-2 py-0.5 rounded font-mono flex items-center gap-1">
                <Database className="w-3 h-3" />
                EDHREC API ({edhrecData.isBudgetEndpoint ? 'Budget' : 'General'})
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400 mt-1">
            Restricción activa: <strong className="text-amber-300 font-mono">{ceilingText}</strong>. Sinergias impulsadas por datos de EDHREC (pyedhrec API) + Scryfall.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {quota.loaded && (
            <span
              className={`text-[11px] font-mono font-semibold px-2.5 py-1 rounded-lg border ${
                quota.remaining === 0
                  ? 'bg-rose-950/60 border-rose-700/60 text-rose-300'
                  : quota.remaining <= 3
                    ? 'bg-amber-950/60 border-amber-700/60 text-amber-300'
                    : 'bg-emerald-950/50 border-emerald-800/50 text-emerald-300'
              }`}
              title="Consultas IA restantes hoy (las respuestas en caché no consumen cuota)"
            >
              {quota.remaining}/{quota.limit} IA hoy
            </span>
          )}
          {onForceRethink && (
            <button
              onClick={() => onForceRethink()}
              disabled={isRethinking}
              className="px-3 py-1.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold rounded-lg text-xs flex items-center gap-1.5 shadow transition disabled:opacity-50"
              title="Generar o repensar recomendaciones con EDHREC y el agente"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRethinking ? 'animate-spin' : ''}`} />
              <span>
                {isRethinking
                  ? 'Consultando...'
                  : hasAnalyzed
                    ? 'Re-recomendar Cartas'
                    : 'Analizar y Recomendar'}
              </span>
            </button>
          )}

          <div className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300">
            {recommendations.length} activas
          </div>
        </div>
      </div>

      {/* EDHREC Themes / Archetypes Quick Filter if available */}
      {edhrecData?.ok && edhrecData.themes.length > 0 && onForceRethink && (
        <div className="bg-[#12141f] border border-mtg-border rounded-xl p-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[11px] font-semibold text-slate-300 flex items-center gap-1">
            <TrendingUp className="w-3.5 h-3.5 text-blue-400" />
            Temáticas EDHREC para este comandante:
          </span>
          {edhrecData.themes.slice(0, 7).map((theme) => (
            <button
              key={theme.slug}
              onClick={() => onForceRethink(theme.slug)}
              disabled={isRethinking}
              className="text-[11px] bg-blue-950/40 hover:bg-blue-900/60 text-blue-200 border border-blue-800/50 px-2.5 py-0.5 rounded-full transition disabled:opacity-50"
              title={`Buscar recomendaciones en EDHREC para la temática ${theme.name}`}
            >
              {theme.name}
            </button>
          ))}
        </div>
      )}

      {/* Technical error diagnostic banner (even when fallback recommendations are shown) */}
      {errorDetails && recommendations.length > 0 && (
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

      {/* Non-blocking EDHREC status note if browser access to json.edhrec.com fell back */}
      {edhrecData && !edhrecData.ok && edhrecData.errorMessage && (
        <div className="bg-slate-900/80 border border-slate-800 rounded-xl px-3.5 py-2 text-[11px] text-slate-400 flex items-center gap-2">
          <Database className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
          <span className="truncate">
            Nota EDHREC: {edhrecData.errorMessage} — usando Scryfall + Gemini IA como respaldo.
          </span>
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

                {/* Swap Indicator */}
                {rec.replacesCardName && (
                  <div
                    onMouseEnter={(e) => {
                      e.stopPropagation();
                      onCardHover && onCardHover(undefined, rec.replacesCardName!, e);
                    }}
                    onMouseMove={(e) => {
                      e.stopPropagation();
                      onCardHover && onCardHover(undefined, rec.replacesCardName!, e);
                    }}
                    onMouseLeave={() => onCardLeave && onCardLeave()}
                    className="flex items-center gap-1.5 text-xs text-rose-300 bg-rose-950/30 border border-rose-900/40 px-2.5 py-1.5 rounded-lg cursor-pointer hover:bg-rose-900/30"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />
                    <span className="truncate">
                      Reemplaza a: <strong>{rec.replacesCardName}</strong>
                    </span>
                  </div>
                )}
              </div>

              {/* Action Button */}
              <div className="p-3 bg-[#181c2b] border-t border-mtg-border flex items-center justify-between">
                <button
                  onClick={() => handleInspectCard(rec)}
                  className="text-[10px] text-slate-400 hover:text-amber-300 flex items-center gap-1 transition"
                >
                  <Eye className="w-3 h-3 text-amber-400" />
                  <span>Ver imagen</span>
                </button>
                <button
                  onClick={() => onApplyRecommendation(rec)}
                  className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold rounded-lg flex items-center gap-1.5 transition shadow"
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
                Listo para analizar tu mazo con EDHREC + Scryfall + Urza IA
              </h4>
              <p className="text-xs text-slate-400 leading-relaxed">
                Haz clic abajo para consultar los datos de sinergia de EDHREC para tu comandante, filtrar por presupuesto en Scryfall y obtener recomendaciones personalizadas.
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
                  {isRethinking ? 'Consultando EDHREC y Scryfall...' : 'Generar Recomendaciones Ahora'}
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
                  <span>Forzar Re-recomendación con Nuevos Criterios</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
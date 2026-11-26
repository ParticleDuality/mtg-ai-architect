import React, { useState, useEffect } from 'react';
import { 
  X, 
  Sparkles, 
  Check, 
  ShieldCheck, 
  Loader2, 
  ArrowRight, 
  Info, 
  CheckCircle2, 
  Layers, 
  Sliders, 
  DollarSign
} from 'lucide-react';
import { DeckCard, ScryfallCard, ManaColor } from '../types';
import { autoBalanceDeckLands, LandBalanceResult } from '../services/manaBalancerService';
import { useCurrency } from '../contexts/CurrencyContext';

interface AutoBalanceLandsModalProps {
  isOpen: boolean;
  onClose: () => void;
  cards: DeckCard[];
  commander: ScryfallCard | null;
  onApplyNewLands: (balancedDeckCards: DeckCard[]) => void;
  onPreviewCard?: (card: ScryfallCard) => void;
  onCardHover?: (card: ScryfallCard | undefined, cardName: string, event: React.MouseEvent) => void;
  onCardLeave?: () => void;
}

export const AutoBalanceLandsModal: React.FC<AutoBalanceLandsModalProps> = ({
  isOpen,
  onClose,
  cards,
  commander,
  onApplyNewLands,
  onPreviewCard,
  onCardHover,
  onCardLeave
}) => {
  const { formatCardPrice } = useCurrency();
  const [targetCount, setTargetCount] = useState<number>(37);
  const [preserveUtility, setPreserveUtility] = useState<boolean>(true);
  const [isCalculating, setIsCalculating] = useState<boolean>(true);
  const [result, setResult] = useState<LandBalanceResult | null>(null);

  useEffect(() => {
    if (isOpen) {
      runCalculation();
    }
  }, [isOpen, targetCount, preserveUtility, cards, commander]);

  const runCalculation = async () => {
    setIsCalculating(true);
    try {
      const res = await autoBalanceDeckLands({
        cards,
        commander,
        targetLandsCount: targetCount,
        preserveNonBasicLands: preserveUtility
      });
      setResult(res);
    } catch (err) {
      console.error('Error calculando balance de tierras:', err);
    } finally {
      setIsCalculating(false);
    }
  };

  if (!isOpen) return null;

  const handleApply = () => {
    if (result) {
      onApplyNewLands(result.totalResultDeckCards);
      onClose();
    }
  };

  const COLOR_BADGES: Record<ManaColor, { bg: string; text: string; label: string }> = {
    W: { bg: 'bg-[#f8f6d8] text-slate-900 border-amber-200', text: 'text-amber-100', label: 'Blanco' },
    U: { bg: 'bg-[#0e68ab] text-white border-blue-500', text: 'text-blue-300', label: 'Azul' },
    B: { bg: 'bg-[#211e1f] text-slate-200 border-slate-700', text: 'text-slate-400', label: 'Negro' },
    R: { bg: 'bg-[#d3202a] text-white border-red-500', text: 'text-red-300', label: 'Rojo' },
    G: { bg: 'bg-[#00733e] text-white border-emerald-500', text: 'text-emerald-300', label: 'Verde' },
    C: { bg: 'bg-slate-700 text-slate-200 border-slate-600', text: 'text-slate-300', label: 'Incoloro' }
  };

  const totalCalculatedLands = result 
    ? result.allNewLands.reduce((acc, c) => acc + c.quantity, 0)
    : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="bg-[#121522] border border-mtg-border w-full max-w-3xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-mtg-border bg-[#181c2b]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-slate-100 flex items-center gap-2">
                Auto-Equilibrar Tierras (37 Tierras EDH)
                <span className="text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2 py-0.5 rounded font-mono font-normal">
                  Basado en Pips de Maná
                </span>
              </h3>
              <p className="text-[11px] text-slate-400">
                Calcula la proporción matemática de devoción de color e inserta duals económicas y tierras básicas
              </p>
            </div>
          </div>
          <button 
            onClick={onClose} 
            className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Configuration settings bar */}
        <div className="px-6 py-3 bg-[#0d0f18] border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-slate-300">Cantidad Total de Tierras:</span>
            <div className="flex items-center gap-1.5 bg-[#161926] p-1 rounded-lg border border-slate-800">
              {[35, 36, 37, 38].map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => setTargetCount(num)}
                  className={`px-2.5 py-0.5 rounded font-mono font-bold transition ${
                    targetCount === num
                      ? 'bg-amber-500 text-slate-950 shadow'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {num}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2 text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={preserveUtility}
              onChange={(e) => setPreserveUtility(e.target.checked)}
              className="accent-amber-500 rounded"
            />
            <span>Conservar tierras utilitarias existentes</span>
          </label>
        </div>

        {/* Content body */}
        <div className="p-6 space-y-4 overflow-y-auto flex-1">
          {isCalculating ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-amber-300">
              <Loader2 className="w-8 h-8 animate-spin text-amber-400" />
              <p className="text-xs font-medium">Analizando pips de maná en Scryfall y calculando tierras duales económicas...</p>
            </div>
          ) : result ? (
            <>
              {/* Ratio breakdown cards */}
              <div className="bg-[#141724] border border-slate-800 p-4 rounded-xl space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-amber-300 uppercase tracking-wide">
                    Devoción de Maná ({result.pipAnalysis.totalPips} pips en hechizos)
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Tierras previas: <strong>{result.currentLandsCount}</strong> ➔ Nuevas: <strong className="text-emerald-400">{totalCalculatedLands}</strong>
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {(['W', 'U', 'B', 'R', 'G'] as ManaColor[]).map((col) => {
                    const pips = result.pipAnalysis.colorPips[col] || 0;
                    const pct = result.pipAnalysis.percentages[col] || 0;
                    if (pips === 0 && !commander?.color_identity?.includes(col)) return null;

                    return (
                      <div key={col} className="bg-[#0e1017] border border-slate-800/80 p-2 rounded-lg text-center space-y-1">
                        <div className="flex items-center justify-center gap-1.5">
                          <span className={`w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-bold ${COLOR_BADGES[col].bg}`}>
                            {col}
                          </span>
                          <span className="text-xs font-semibold text-slate-200">{COLOR_BADGES[col].label}</span>
                        </div>
                        <div className="text-xs font-mono font-bold text-amber-300">{pips} pips</div>
                        <div className="text-[10px] text-slate-400 font-mono">{pct.toFixed(1)}%</div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Recommended Lands Split List */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                
                {/* 1. Duals & Special lands */}
                <div className="bg-[#141724] border border-slate-800 p-3.5 rounded-xl space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-amber-300 flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-amber-400" />
                      Tierras Duales & Utilitarias Budget
                    </span>
                    <span className="text-[10px] bg-slate-900 px-2 py-0.5 rounded text-slate-300 font-mono">
                      {result.suggestedDualLands.length + result.keptUtilityLands.length} tierras
                    </span>
                  </div>

                  <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                    {[...result.keptUtilityLands, ...result.suggestedDualLands].map((land) => (
                      <div
                        key={land.id}
                        onClick={() => land.scryfallData && onPreviewCard && onPreviewCard(land.scryfallData)}
                        onMouseEnter={(e) => onCardHover && onCardHover(land.scryfallData, land.name, e)}
                        onMouseMove={(e) => onCardHover && onCardHover(land.scryfallData, land.name, e)}
                        onMouseLeave={() => onCardLeave && onCardLeave()}
                        className="flex items-center justify-between p-1.5 bg-[#0e1017] hover:bg-slate-900 rounded border border-slate-800/80 hover:border-amber-500/40 text-xs cursor-pointer transition"
                      >
                        <div className="flex items-center gap-2 truncate">
                          <span className="font-mono text-[11px] text-slate-500 w-3">{land.quantity}x</span>
                          <span className="truncate text-slate-200 font-medium hover:text-amber-300">{land.name}</span>
                        </div>
                        {formatCardPrice(land.scryfallData) && (
                          <span className="text-[10px] text-emerald-400 font-mono flex items-center">
                            {formatCardPrice(land.scryfallData)}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* 2. Basic Lands Allocation */}
                <div className="bg-[#141724] border border-slate-800 p-3.5 rounded-xl space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-amber-300 flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-400" />
                      Tierras Básicas Proporcionales
                    </span>
                    <span className="text-[10px] bg-slate-900 px-2 py-0.5 rounded text-emerald-300 font-mono font-bold">
                      {result.suggestedBasicLands.reduce((acc, c) => acc + c.quantity, 0)} básicas
                    </span>
                  </div>

                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {result.suggestedBasicLands.map((basic) => (
                      <div
                        key={basic.id}
                        className="flex items-center justify-between p-2 bg-[#0e1017] rounded-lg border border-slate-800 text-xs"
                      >
                        <span className="font-semibold text-slate-200">{basic.name}</span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-amber-300 text-sm bg-slate-900 px-2.5 py-0.5 rounded border border-slate-700">
                            {basic.quantity} copias
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

              </div>

              {/* Informative advice note */}
              <div className="bg-emerald-950/30 border border-emerald-900/40 p-2.5 rounded-lg flex items-start gap-2 text-xs text-emerald-300">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0 mt-0.5" />
                <p className="leading-relaxed text-[11px]">
                  Al pulsar <strong>"Aplicar Base Equilibrada"</strong>, tus tierras se actualizarán exactamente a {targetCount} tierras. Todas tus criaturas, instantáneos, conjuros y artefactos permanecerán intactos.
                </p>
              </div>
            </>
          ) : null}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-mtg-border bg-[#181c2b] flex items-center justify-between">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-300 hover:bg-slate-800 transition"
          >
            Cancelar
          </button>

          <button
            onClick={handleApply}
            disabled={isCalculating || !result}
            className="px-5 py-2 bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 text-slate-950 text-xs font-bold rounded-lg transition shadow-lg shadow-emerald-900/30 flex items-center gap-1.5 disabled:opacity-50"
          >
            <Check className="w-4 h-4 text-slate-950" />
            <span>Aplicar Base Equilibrada ({totalCalculatedLands} Tierras)</span>
          </button>
        </div>

      </div>
    </div>
  );
};

import React from 'react';
import { Sliders } from 'lucide-react';
import { BudgetConstraint } from '../types';
import { CurrencyCode, useCurrency } from '../contexts/CurrencyContext';

interface BudgetControlPanelProps {
  constraint: BudgetConstraint;
  onChange: (updated: BudgetConstraint) => void;
  currentTotalDeckPrice: number;
}

interface CurrencyBudgetConfig {
  perCard: { min: number; max: number; step: number; presets: number[] };
  totalDeck: { min: number; max: number; step: number; presets: number[] };
}

const CURRENCY_BUDGET_CONFIG: Record<CurrencyCode, CurrencyBudgetConfig> = {
  USD: {
    perCard: { min: 0.25, max: 15, step: 0.25, presets: [0.5, 1, 2.5, 5, 10] },
    totalDeck: { min: 20, max: 500, step: 5, presets: [30, 50, 75, 100, 200] }
  },
  EUR: {
    perCard: { min: 0.25, max: 15, step: 0.25, presets: [0.5, 1, 2, 5, 10] },
    totalDeck: { min: 20, max: 500, step: 5, presets: [25, 50, 75, 100, 200] }
  },
  COP: {
    perCard: { min: 1000, max: 60000, step: 1000, presets: [2000, 5000, 10000, 20000, 50000] },
    totalDeck: {
      min: 50000,
      max: 2000000,
      step: 25000,
      presets: [100000, 200000, 300000, 500000, 800000]
    }
  }
};

export const BudgetControlPanel: React.FC<BudgetControlPanelProps> = ({
  constraint,
  onChange,
  currentTotalDeckPrice
}) => {
  const { currency, rates, formatAmountInCurrency } = useCurrency();
  const isPerCard = constraint.mode === 'per_card';
  const rate = rates[currency];
  const cfg = isPerCard
    ? CURRENCY_BUDGET_CONFIG[currency].perCard
    : CURRENCY_BUDGET_CONFIG[currency].totalDeck;

  // Convert stored USD limit to active currency and snap to slider step for clean display
  const rawLimitInCurrency = (isPerCard ? constraint.maxPerCardUsd : constraint.maxTotalDeckUsd) * rate;
  const snappedLimitInCurrency =
    currency === 'COP'
      ? Math.round(rawLimitInCurrency / cfg.step) * cfg.step
      : Number((Math.round(rawLimitInCurrency / cfg.step) * cfg.step).toFixed(2));
  const clampedSliderValue = Math.min(cfg.max, Math.max(cfg.min, snappedLimitInCurrency));

  const handleModeToggle = (mode: 'per_card' | 'total_deck') => {
    onChange({
      ...constraint,
      mode
    });
  };

  const applyCurrencyLimit = (amountInCurrency: number) => {
    const usdEquivalent = Number((amountInCurrency / rate).toFixed(4));
    if (isPerCard) {
      onChange({ ...constraint, maxPerCardUsd: usdEquivalent });
    } else {
      onChange({ ...constraint, maxTotalDeckUsd: usdEquivalent });
    }
  };

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    applyCurrencyLimit(parseFloat(e.target.value));
  };

  const handlePresetSelect = (presetInCurrency: number) => {
    applyCurrencyLimit(presetInCurrency);
  };

  const totalDeckLimitInCurrency = constraint.maxTotalDeckUsd * rate;
  const isOverTotalBudget = !isPerCard && currentTotalDeckPrice > totalDeckLimitInCurrency;
  const budgetDifference = Math.abs(totalDeckLimitInCurrency - currentTotalDeckPrice);

  return (
    <div className="bg-[#141724] border border-amber-500/30 rounded-xl p-4 shadow-lg space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-amber-500/20 text-amber-400 border border-amber-500/30">
            <Sliders className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-100 flex items-center gap-1.5">
              Control de Presupuesto ({currency})
              <span className="text-[9px] bg-emerald-950 text-emerald-300 border border-emerald-800 px-1.5 py-0.2 rounded font-mono">
                Activo
              </span>
            </h4>
            <p className="text-[11px] text-slate-400">
              El agente filtrará recomendaciones para no sobrepasar este límite
            </p>
          </div>
        </div>

        {/* Mode Selector Tabs */}
        <div className="flex bg-[#0c0e14] p-0.5 rounded-lg border border-slate-800 text-[11px]">
          <button
            type="button"
            onClick={() => handleModeToggle('per_card')}
            className={`px-2.5 py-1 rounded-md transition font-medium ${
              isPerCard
                ? 'bg-amber-500 text-slate-950 font-bold shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Tope por Carta
          </button>
          <button
            type="button"
            onClick={() => handleModeToggle('total_deck')}
            className={`px-2.5 py-1 rounded-md transition font-medium ${
              !isPerCard
                ? 'bg-amber-500 text-slate-950 font-bold shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Presupuesto Total
          </button>
        </div>
      </div>

      {/* Sliders & Controls */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center bg-[#0d0f18] p-3 rounded-lg border border-slate-800/80">
        
        {/* Main Slider Column */}
        <div className="md:col-span-2 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300 font-medium">
              {isPerCard ? 'Precio Máximo por Carta Sugerida:' : 'Límite Máximo del Mazo Completo:'}
            </span>
            <span className="text-base font-extrabold text-amber-300 font-mono flex items-center">
              {formatAmountInCurrency(snappedLimitInCurrency, currency, { showCode: true })}
            </span>
          </div>

          <input
            type="range"
            min={cfg.min}
            max={cfg.max}
            step={cfg.step}
            value={clampedSliderValue}
            onChange={handleSliderChange}
            className="w-full accent-amber-500 h-2 bg-slate-800 rounded-lg cursor-pointer"
          />

          {/* Preset Buttons (native rounded values per currency) */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[10px] text-slate-500 font-medium mr-1">Rápidos:</span>
            {cfg.presets.map((preset) => {
              const isSelected = Math.abs(snappedLimitInCurrency - preset) < cfg.step / 2;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handlePresetSelect(preset)}
                  className={`text-[10px] px-2 py-0.5 rounded border transition font-mono ${
                    isSelected
                      ? 'bg-amber-500/20 text-amber-300 border-amber-500/50 font-bold'
                      : 'bg-slate-800/60 text-slate-400 border-slate-700 hover:text-slate-200'
                  }`}
                >
                  {formatAmountInCurrency(preset, currency)}
                </button>
              );
            })}
          </div>
        </div>

        {/* Current Spending Status Column */}
        <div className="bg-[#141724] border border-slate-800 rounded-lg p-2.5 flex flex-col justify-center space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-400">Coste actual mazo:</span>
            <span className="font-mono font-bold text-slate-200">
              {formatAmountInCurrency(currentTotalDeckPrice, currency, { showCode: true })}
            </span>
          </div>

          {!isPerCard && (
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400">
                {isOverTotalBudget ? 'Excedido por:' : 'Margen disponible:'}
              </span>
              <span
                className={`font-mono font-bold ${
                  isOverTotalBudget ? 'text-rose-400' : 'text-emerald-400'
                }`}
              >
                {isOverTotalBudget
                  ? `+${formatAmountInCurrency(budgetDifference, currency)}`
                  : formatAmountInCurrency(budgetDifference, currency)}
              </span>
            </div>
          )}

          {/* Strict Filter Toggle */}
          <label className="flex items-center gap-2 pt-1 text-[10px] text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={constraint.strictBudgetEnforcement}
              onChange={(e) => onChange({ ...constraint, strictBudgetEnforcement: e.target.checked })}
              className="accent-amber-500 rounded"
            />
            <span>Ocultar cartas que superen el límite</span>
          </label>
        </div>
      </div>
    </div>
  );
};

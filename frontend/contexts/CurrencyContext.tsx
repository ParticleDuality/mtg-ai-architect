import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { DeckCard, ScryfallCard } from '../types';

export type CurrencyCode = 'USD' | 'EUR' | 'COP';

export interface ExchangeRates {
  USD: number;
  EUR: number;
  COP: number;
  updatedAt?: string;
  isLive: boolean;
}

const DEFAULT_RATES: ExchangeRates = {
  USD: 1,
  EUR: 0.92,
  COP: 4200,
  isLive: false
};

const STORAGE_CURRENCY_KEY = 'mtg_selected_currency';
const STORAGE_RATES_KEY = 'mtg_fx_rates_v1';
const RATES_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

interface CurrencyContextValue {
  currency: CurrencyCode;
  setCurrency: (code: CurrencyCode) => void;
  rates: ExchangeRates;
  formatUsdAmount: (usdAmount: number, options?: { showCode?: boolean }) => string;
  formatCardPrice: (
    card?: ScryfallCard | null,
    options?: { showCode?: boolean; fallbackText?: string }
  ) => string | null;
  getCardPriceInCurrency: (card?: ScryfallCard | null, targetCurrency?: CurrencyCode) => number | null;
  getDeckTotalInCurrency: (cards: DeckCard[], targetCurrency?: CurrencyCode) => number;
  formatAmountInCurrency: (
    amount: number,
    targetCurrency: CurrencyCode,
    options?: { showCode?: boolean }
  ) => string;
}

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

function loadStoredCurrency(): CurrencyCode {
  try {
    const saved = localStorage.getItem(STORAGE_CURRENCY_KEY);
    if (saved === 'USD' || saved === 'EUR' || saved === 'COP') {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return 'USD';
}

function loadStoredRates(): { rates: ExchangeRates; fresh: boolean } {
  try {
    const raw = localStorage.getItem(STORAGE_RATES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        parsed?.rates &&
        typeof parsed.rates.EUR === 'number' &&
        typeof parsed.rates.COP === 'number' &&
        typeof parsed.fetchedAt === 'number'
      ) {
        const fresh = Date.now() - parsed.fetchedAt < RATES_TTL_MS;
        return { rates: parsed.rates, fresh };
      }
    }
  } catch {
    // Ignore storage errors
  }
  return { rates: DEFAULT_RATES, fresh: false };
}

export const CurrencyProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currency, setCurrencyState] = useState<CurrencyCode>(() => loadStoredCurrency());
  const [rates, setRates] = useState<ExchangeRates>(() => loadStoredRates().rates);

  useEffect(() => {
    const { fresh } = loadStoredRates();
    if (fresh) return;

    let cancelled = false;
    fetch('https://open.er-api.com/v6/latest/USD', {
      method: 'GET',
      headers: { Accept: 'application/json' }
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.rates) return;
        const eur = Number(data.rates.EUR);
        const cop = Number(data.rates.COP);
        if (!isNaN(eur) && eur > 0 && !isNaN(cop) && cop > 0) {
          const updated: ExchangeRates = {
            USD: 1,
            EUR: eur,
            COP: cop,
            updatedAt: data.time_last_update_utc || new Date().toISOString(),
            isLive: true
          };
          setRates(updated);
          try {
            localStorage.setItem(
              STORAGE_RATES_KEY,
              JSON.stringify({ rates: updated, fetchedAt: Date.now() })
            );
          } catch {
            // Ignore storage errors
          }
        }
      })
      .catch(() => {
        // Keep fallback rates silently
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const setCurrency = (code: CurrencyCode) => {
    setCurrencyState(code);
    try {
      localStorage.setItem(STORAGE_CURRENCY_KEY, code);
    } catch {
      // Ignore storage errors
    }
  };

  const value = useMemo<CurrencyContextValue>(() => {
    const formatAmountInCurrency = (
      amount: number,
      targetCurrency: CurrencyCode,
      options?: { showCode?: boolean }
    ): string => {
      const showCode = options?.showCode ?? false;
      if (targetCurrency === 'COP') {
        const rounded = Math.round(amount);
        const formatted = new Intl.NumberFormat('es-CO', {
          maximumFractionDigits: 0
        }).format(rounded);
        return showCode ? `$${formatted} COP` : `$${formatted}`;
      }
      if (targetCurrency === 'EUR') {
        const formatted = amount.toFixed(2);
        return showCode ? `€${formatted} EUR` : `€${formatted}`;
      }
      const formatted = amount.toFixed(2);
      return showCode ? `$${formatted} USD` : `$${formatted}`;
    };

    const formatUsdAmount = (usdAmount: number, options?: { showCode?: boolean }): string => {
      const converted = usdAmount * rates[currency];
      return formatAmountInCurrency(converted, currency, options);
    };

    const getCardPriceInCurrency = (
      card?: ScryfallCard | null,
      targetCurrency: CurrencyCode = currency
    ): number | null => {
      if (!card?.prices) return null;
      const usd = card.prices.usd ? parseFloat(card.prices.usd) : NaN;
      const usdFoil = card.prices.usd_foil ? parseFloat(card.prices.usd_foil) : NaN;
      const eur = card.prices.eur ? parseFloat(card.prices.eur) : NaN;
      const effectiveUsd = !isNaN(usd) ? usd : !isNaN(usdFoil) ? usdFoil : NaN;

      if (targetCurrency === 'USD') {
        if (!isNaN(effectiveUsd)) return effectiveUsd;
        if (!isNaN(eur)) return eur / rates.EUR;
        return null;
      }
      if (targetCurrency === 'EUR') {
        if (!isNaN(eur)) return eur;
        if (!isNaN(effectiveUsd)) return effectiveUsd * rates.EUR;
        return null;
      }
      // COP
      if (!isNaN(effectiveUsd)) return effectiveUsd * rates.COP;
      if (!isNaN(eur)) return (eur / rates.EUR) * rates.COP;
      return null;
    };

    const getDeckTotalInCurrency = (
      cards: DeckCard[],
      targetCurrency: CurrencyCode = currency
    ): number => {
      return cards.reduce((acc, c) => {
        const unit = getCardPriceInCurrency(c.scryfallData, targetCurrency);
        return acc + (unit !== null && !isNaN(unit) ? unit * c.quantity : 0);
      }, 0);
    };

    const formatCardPrice = (
      card?: ScryfallCard | null,
      options?: { showCode?: boolean; fallbackText?: string }
    ): string | null => {
      const amount = getCardPriceInCurrency(card, currency);
      if (amount === null) {
        return options?.fallbackText ?? null;
      }
      return formatAmountInCurrency(amount, currency, { showCode: options?.showCode });
    };

    return {
      currency,
      setCurrency,
      rates,
      formatUsdAmount,
      formatCardPrice,
      getCardPriceInCurrency,
      getDeckTotalInCurrency,
      formatAmountInCurrency
    };
  }, [currency, rates]);

  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
};

export function useCurrency(): CurrencyContextValue {
  const ctx = useContext(CurrencyContext);
  if (!ctx) {
    throw new Error('useCurrency must be used within a CurrencyProvider');
  }
  return ctx;
}

import React, { useEffect } from 'react';
import { X, ExternalLink, Tag, ShieldCheck } from 'lucide-react';
import { ScryfallCard } from '../types';
import { getCardImageUrl } from '../services/scryfallService';
import { CurrencyCode, useCurrency } from '../contexts/CurrencyContext';

interface CardModalProps {
  card: ScryfallCard | null;
  onClose: () => void;
}

export const CardModal: React.FC<CardModalProps> = ({ card, onClose }) => {
  const { currency, getCardPriceInCurrency, formatAmountInCurrency } = useCurrency();

  useEffect(() => {
    if (!card) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [card, onClose]);

  if (!card) return null;

  const imageUrl = getCardImageUrl(card);
  const priceEntries = (['USD', 'EUR', 'COP'] as CurrencyCode[]).map((code) => {
    const amount = getCardPriceInCurrency(card, code);
    return {
      code,
      label: amount !== null ? formatAmountInCurrency(amount, code, { showCode: true }) : `${code}: N/D`,
      isActive: code === currency
    };
  });

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-[#141724] border border-mtg-border rounded-2xl max-w-2xl w-full overflow-hidden shadow-2xl flex flex-col md:flex-row relative"
      >
        <button
          onClick={onClose}
          className="absolute top-3 right-3 text-slate-400 hover:text-white bg-slate-900/60 p-1.5 rounded-full z-10"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Card Image */}
        <div className="md:w-1/2 p-6 flex items-center justify-center bg-[#0d0f18]">
          <img
            src={imageUrl}
            alt={card.name}
            className="rounded-xl shadow-xl max-h-[420px] object-contain border border-slate-800"
          />
        </div>

        {/* Card Details */}
        <div className="md:w-1/2 p-6 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between pr-6">
              <h3 className="text-xl font-bold text-amber-300">{card.name}</h3>
              {card.mana_cost && (
                <span className="font-mono text-xs bg-slate-800 px-2 py-0.5 rounded text-amber-200 border border-slate-700">
                  {card.mana_cost}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-1 font-medium">{card.type_line}</p>

            <div className="mt-4 p-3 bg-slate-900/80 border border-slate-800 rounded-lg text-xs leading-relaxed text-slate-200 whitespace-pre-wrap max-h-48 overflow-y-auto">
              {card.oracle_text || 'Sin texto de reglas.'}
            </div>
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-800">
            {/* Price Tags (USD, EUR, COP) */}
            <div className="flex flex-wrap items-center gap-2">
              {priceEntries.map((entry) => (
                <div
                  key={entry.code}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-mono ${
                    entry.isActive
                      ? 'bg-emerald-950/70 border border-emerald-500/60 text-emerald-300 font-bold'
                      : 'bg-slate-800/70 border border-slate-700 text-slate-300'
                  }`}
                >
                  <span>{entry.label}</span>
                </div>
              ))}
            </div>

            {/* Colors & Legality */}
            <div className="flex items-center justify-between text-xs text-slate-400">
              <div className="flex items-center gap-1">
                <Tag className="w-3.5 h-3.5 text-amber-400" />
                <span>Identidad: {card.color_identity?.length ? card.color_identity.join(', ') : 'Incoloro'}</span>
              </div>
              <div className="flex items-center gap-1 text-emerald-400">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Legal en Commander</span>
              </div>
            </div>

            <a
              href={`https://scryfall.com/search?q=%21%22${encodeURIComponent(card.name)}%22`}
              target="_blank"
              rel="noreferrer"
              className="mt-2 w-full inline-flex items-center justify-center gap-2 py-2 px-3 bg-slate-800 hover:bg-slate-700 text-amber-300 rounded-lg text-xs font-medium transition"
            >
              <span>Ver en Scryfall</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};

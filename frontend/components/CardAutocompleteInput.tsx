import React, { useState, useEffect, useRef } from 'react';
import { Search, Loader2, Plus, Sparkles, Crown, X } from 'lucide-react';
import { ScryfallCard } from '../types';
import { 
  autocompleteCards, 
  searchCommanderSuggestions, 
  fetchCardByName, 
  getCardImageUrl 
} from '../services/scryfallService';
import { useCurrency } from '../contexts/CurrencyContext';

interface CardAutocompleteInputProps {
  value: string;
  onChange: (value: string) => void;
  onSelectCard: (cardName: string, cardData?: ScryfallCard | null) => void;
  placeholder?: string;
  isCommanderSearch?: boolean;
  className?: string;
  inputClassName?: string;
  autoFocus?: boolean;
  onCardHover?: (card: ScryfallCard | undefined, cardName: string, event: React.MouseEvent) => void;
  onCardLeave?: () => void;
  clearOnSelect?: boolean;
}

export const CardAutocompleteInput: React.FC<CardAutocompleteInputProps> = ({
  value,
  onChange,
  onSelectCard,
  placeholder = 'Buscar carta en tiempo real...',
  isCommanderSearch = false,
  className = '',
  inputClassName = '',
  autoFocus = false,
  onCardHover,
  onCardLeave,
  clearOnSelect = false
}) => {
  const { formatCardPrice } = useCurrency();
  const [suggestions, setSuggestions] = useState<Array<{ name: string; card?: ScryfallCard }>>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState<number>(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const skipSearchForValueRef = useRef<string | null>(null);

  // Debounced search when input value changes
  useEffect(() => {
    let cancelled = false;

    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
    }

    if (skipSearchForValueRef.current !== null && value === skipSearchForValueRef.current) {
      setIsLoading(false);
      setIsOpen(false);
      return;
    }

    const trimmed = value.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setIsLoading(false);
      setIsOpen(false);
      return;
    }

    setIsLoading(true);

    debounceTimerRef.current = window.setTimeout(async () => {
      try {
        if (isCommanderSearch) {
          // Query commander-specific search
          const cmdrResults = await searchCommanderSuggestions(trimmed);
          if (cancelled) return;
          if (cmdrResults.length > 0) {
            setSuggestions(cmdrResults.map((c) => ({ name: c.name, card: c })));
            setIsOpen(true);
            setIsLoading(false);
            return;
          }
        }

        // Standard autocomplete lookup
        const cardNames = await autocompleteCards(trimmed);
        if (cancelled) return;
        const list = cardNames.slice(0, 8).map((name) => ({ name }));
        setSuggestions(list);
        setIsOpen(list.length > 0);

        // Pre-fetch details for the top 3 cards in background for rich display
        if (list.length > 0) {
          const topCards = await Promise.all(
            list.slice(0, 3).map((item) => fetchCardByName(item.name))
          );
          if (cancelled) return;
          setSuggestions((prev) =>
            prev.map((item, idx) => ({
              ...item,
              card: topCards[idx] || item.card
            }))
          );
        }
      } catch (err) {
        console.error('Error fetching suggestions:', err);
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }, 180);

    return () => {
      cancelled = true;
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, [value, isCommanderSearch]);

  // Click outside listener to close suggestions
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelect = async (item: { name: string; card?: ScryfallCard }) => {
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
    }
    const nextValue = clearOnSelect ? '' : item.name;
    skipSearchForValueRef.current = nextValue;
    setIsOpen(false);
    setSuggestions([]);
    setSelectedIndex(-1);
    setIsLoading(false);
    onCardLeave?.();

    let cardData = item.card;
    if (!cardData) {
      cardData = (await fetchCardByName(item.name)) || undefined;
    }
    onSelectCard(item.name, cardData);
    onChange(nextValue);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen || suggestions.length === 0) {
      if (e.key === 'Enter' && value.trim()) {
        e.preventDefault();
        onSelectCard(value.trim(), null);
        if (clearOnSelect) onChange('');
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev < suggestions.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev > 0 ? prev - 1 : suggestions.length - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (selectedIndex >= 0 && selectedIndex < suggestions.length) {
        handleSelect(suggestions[selectedIndex]);
      } else {
        handleSelect(suggestions[0]);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  return (
    <div ref={containerRef} className={`relative w-full ${className}`}>
      <div className="relative flex items-center">
        <div className="absolute left-3 text-slate-400 pointer-events-none flex items-center justify-center">
          {isLoading ? (
            <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
          ) : isCommanderSearch ? (
            <Crown className="w-4 h-4 text-amber-400" />
          ) : (
            <Search className="w-4 h-4 text-slate-400" />
          )}
        </div>

        <input
          ref={inputRef}
          type="text"
          value={value}
          autoFocus={autoFocus}
          placeholder={placeholder}
          onChange={(e) => {
            skipSearchForValueRef.current = null;
            onChange(e.target.value);
            setSelectedIndex(-1);
          }}
          onFocus={() => {
            if (suggestions.length > 0) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className={`w-full bg-[#0c0e14] border border-mtg-border rounded-lg pl-9 pr-8 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-500 transition ${inputClassName}`}
        />

        {value && (
          <button
            type="button"
            onClick={() => {
              onChange('');
              setSuggestions([]);
              setIsOpen(false);
              inputRef.current?.focus();
            }}
            className="absolute right-2.5 text-slate-500 hover:text-slate-300 transition p-0.5 rounded"
            title="Limpiar"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Real-time Suggestions Dropdown */}
      {isOpen && suggestions.length > 0 && (
        <div className="absolute left-0 right-0 top-full mt-1.5 bg-[#141724] border border-amber-500/40 rounded-xl shadow-2xl z-50 overflow-hidden divide-y divide-slate-800/80 max-h-72 overflow-y-auto animate-in fade-in duration-100">
          <div className="px-3 py-1.5 bg-[#0e1019] text-[10px] font-semibold uppercase tracking-wider text-amber-400/90 flex items-center justify-between border-b border-slate-800">
            <span className="flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-amber-400" />
              Sugerencias en tiempo real (Scryfall)
            </span>
            <span className="text-slate-500 font-mono text-[9px]">Usa ↑↓ y Enter</span>
          </div>

          {suggestions.map((item, index) => {
            const isSelected = selectedIndex === index;
            const card = item.card;
            const smallThumb = card ? getCardImageUrl(card, 'small') : null;

            return (
              <div
                key={`${item.name}-${index}`}
                onClick={() => handleSelect(item)}
                onMouseEnter={(e) => {
                  setSelectedIndex(index);
                  if (onCardHover) {
                    onCardHover(card, item.name, e);
                  }
                }}
                onMouseMove={(e) => {
                  if (onCardHover) {
                    onCardHover(card, item.name, e);
                  }
                }}
                onMouseLeave={() => {
                  if (onCardLeave) onCardLeave();
                }}
                className={`px-3 py-2 text-xs cursor-pointer flex items-center justify-between gap-2.5 transition ${
                  isSelected
                    ? 'bg-amber-500 text-slate-950 font-medium'
                    : 'text-slate-200 hover:bg-slate-800/70'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  {smallThumb ? (
                    <img
                      src={smallThumb}
                      alt={item.name}
                      className="w-6 h-8 object-cover rounded shadow flex-shrink-0 border border-slate-700/60"
                    />
                  ) : (
                    <div className="w-6 h-8 rounded bg-slate-800 border border-slate-700 flex items-center justify-center text-[10px] text-slate-500 flex-shrink-0 font-mono">
                      MTG
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <span className="truncate block font-semibold">
                      {item.name}
                    </span>
                    {card && (
                      <div className="flex items-center gap-2 text-[10px] opacity-80 truncate">
                        <span>{card.type_line}</span>
                        {card.mana_cost && (
                          <span className="font-mono bg-black/20 px-1 rounded">
                            {card.mana_cost}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 flex-shrink-0">
                  {formatCardPrice(card) && (
                    <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded flex items-center ${
                      isSelected
                        ? 'bg-slate-950/20 text-slate-950'
                        : 'bg-emerald-950/70 text-emerald-400 border border-emerald-800/40'
                    }`}>
                      {formatCardPrice(card)}
                    </span>
                  )}
                  <span className={`p-1 rounded ${isSelected ? 'text-slate-950' : 'text-slate-400'}`}>
                    <Plus className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

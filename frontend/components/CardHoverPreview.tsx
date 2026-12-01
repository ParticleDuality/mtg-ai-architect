import React, { useState, useEffect } from 'react';
import { ScryfallCard } from '../types';
import { getCardImageUrl, fetchCardByName } from '../services/scryfallService';
import { Loader2 } from 'lucide-react';
import { useCurrency } from '../contexts/CurrencyContext';

export interface HoverPreviewState {
  card?: ScryfallCard | null;
  cardName?: string;
  x: number;
  y: number;
  visible: boolean;
}

interface CardHoverPreviewProps {
  hoverState: HoverPreviewState;
}

export const CardHoverPreview: React.FC<CardHoverPreviewProps> = ({ hoverState }) => {
  const { formatCardPrice } = useCurrency();
  const [fetchedCard, setFetchedCard] = useState<{ queryName: string; card: ScryfallCard | null } | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const requestedName = (hoverState.cardName || '').trim().toLowerCase();

  useEffect(() => {
    if (!hoverState.visible) {
      setFetchedCard(null);
      setIsLoading(false);
      return;
    }

    if (hoverState.card) {
      setIsLoading(false);
      return;
    }

    if (hoverState.cardName) {
      const targetName = hoverState.cardName.trim().toLowerCase();
      setIsLoading(true);
      let isMounted = true;
      fetchCardByName(hoverState.cardName).then((scryCard) => {
        if (isMounted) {
          setFetchedCard({ queryName: targetName, card: scryCard });
          setIsLoading(false);
        }
      });
      return () => {
        isMounted = false;
      };
    }
  }, [hoverState.card, hoverState.cardName, hoverState.visible]);

  const loadedCard: ScryfallCard | null = hoverState.card
    ? hoverState.card
    : fetchedCard && fetchedCard.queryName === requestedName
      ? fetchedCard.card
      : null;

  if (!hoverState.visible || (!loadedCard && !hoverState.cardName)) {
    return null;
  }

  // Viewport bounds calculation so preview never goes offscreen
  const cardWidth = 260;
  const cardHeight = 364;
  const padding = 16;

  let posX = hoverState.x + 20;
  let posY = hoverState.y - 120;

  if (typeof window !== 'undefined') {
    if (posX + cardWidth + padding > window.innerWidth) {
      posX = hoverState.x - cardWidth - 20;
    }
    if (posY + cardHeight + padding > window.innerHeight) {
      posY = window.innerHeight - cardHeight - padding;
    }
    if (posY < padding) {
      posY = padding;
    }
  }

  const imageUrl = loadedCard ? getCardImageUrl(loadedCard, 'normal') : null;

  return (
    <div
      className="fixed z-50 pointer-events-none transition-transform duration-75 ease-out select-none"
      style={{
        left: `${posX}px`,
        top: `${posY}px`,
        width: `${cardWidth}px`,
      }}
    >
      <div className="relative rounded-2xl p-1 bg-gradient-to-b from-amber-500/50 via-slate-800 to-slate-950 shadow-2xl border border-amber-500/40 backdrop-blur-md">
        {imageUrl ? (
          <div className="relative overflow-hidden rounded-xl bg-slate-900 min-h-[340px]">
            <img
              key={imageUrl}
              src={imageUrl}
              alt={loadedCard?.name || hoverState.cardName || 'Card preview'}
              className="w-full h-auto object-cover rounded-xl shadow-inner block"
              loading="eager"
            />
          </div>
        ) : (
          <div className="h-[340px] flex flex-col items-center justify-center p-4 bg-slate-900/90 rounded-xl text-center space-y-2">
            {isLoading ? (
              <>
                <Loader2 className="w-6 h-6 animate-spin text-amber-400" />
                <span className="text-xs text-amber-200">Cargando carta...</span>
                <span className="text-[11px] text-slate-400">{hoverState.cardName}</span>
              </>
            ) : (
              <span className="text-xs text-slate-400">Sin imagen disponible</span>
            )}
          </div>
        )}

        <div className="mt-1.5 px-1.5 py-1 flex items-center justify-between gap-2 text-[10px] text-slate-300 bg-slate-950/80 rounded-lg border border-slate-800/80">
          <span className="truncate font-semibold text-amber-200">
            {loadedCard?.name || hoverState.cardName}
          </span>
          {formatCardPrice(loadedCard, { showCode: true }) ? (
            <span className="bg-emerald-950/90 border border-emerald-500/50 px-1.5 py-0.5 rounded text-[10px] font-bold text-emerald-300 font-mono flex-shrink-0">
              {formatCardPrice(loadedCard, { showCode: true })}
            </span>
          ) : (
            <span className="text-slate-500 font-mono text-[9px] uppercase flex-shrink-0">
              Clic para detalles
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

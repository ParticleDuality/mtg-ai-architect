import React, { useState } from 'react';
import { X, Upload, Sparkles, Loader2, AlertCircle, Crown } from 'lucide-react';
import { fetchCardByName, parseCategoryFromType } from '../services/scryfallService';
import { DeckCard, ScryfallCard } from '../types';
import { CardAutocompleteInput } from './CardAutocompleteInput';

interface DeckImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImportSuccess: (commander: ScryfallCard | null, cards: DeckCard[], objectiveText?: string) => void;
  onCardHover?: (card: ScryfallCard | undefined, cardName: string, event: React.MouseEvent) => void;
  onCardLeave?: () => void;
}

export const DeckImportModal: React.FC<DeckImportModalProps> = ({ 
  isOpen, 
  onClose, 
  onImportSuccess,
  onCardHover,
  onCardLeave 
}) => {
  const [deckText, setDeckText] = useState('');
  const [commanderInput, setCommanderInput] = useState('');
  const [selectedCommanderData, setSelectedCommanderData] = useState<ScryfallCard | null>(null);
  const [objectiveInput, setObjectiveInput] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  if (!isOpen) return null;

  const handleProcessImport = async () => {
    if (!deckText.trim() && !commanderInput.trim()) {
      alert('Ingresa al menos el nombre de tu Comandante o una lista de cartas.');
      return;
    }

    setIsProcessing(true);
    setStatusMsg('Buscando comandante en Scryfall...');

    try {
      let foundCommander: ScryfallCard | null = selectedCommanderData;
      if (!foundCommander && commanderInput.trim()) {
        foundCommander = await fetchCardByName(commanderInput.trim());
      }

      const lines = deckText.split('\n');
      const parsedDeckCards: DeckCard[] = [];
      let inSideboardSection = false;

      setStatusMsg(`Procesando ${lines.length} líneas con Scryfall...`);

      const lineRegex = /^(?:(\d+)x?\s+)?([^(/\n]+)/;

      for (let i = 0; i < lines.length; i++) {
        const rawLine = lines[i].trim();
        if (!rawLine || rawLine.startsWith('#')) continue;

        const lower = rawLine.toLowerCase();

        // Check for sideboard section headers
        if (lower.includes('// sideboard') || lower.startsWith('sideboard:') || lower === 'sideboard') {
          inSideboardSection = true;
          continue;
        }
        if (lower.includes('// commander') || lower.includes('// mainboard') || lower === 'mainboard') {
          inSideboardSection = false;
          continue;
        }

        if (rawLine.startsWith('//')) continue;

        // Support Cockatrice prefix SB: 1 Card
        let lineToParse = rawLine;
        let isCardExplicitSideboard = inSideboardSection;
        if (rawLine.startsWith('SB:')) {
          lineToParse = rawLine.substring(3).trim();
          isCardExplicitSideboard = true;
        }

        const match = lineToParse.match(lineRegex);
        if (match) {
          const qty = match[1] ? parseInt(match[1], 10) : 1;
          const cardName = match[2].trim();

          if (!foundCommander && (i === 0 || lower.includes('commander')) && !isCardExplicitSideboard) {
            const possibleCmdr = await fetchCardByName(cardName);
            if (possibleCmdr?.type_line?.toLowerCase().includes('legendary')) {
              foundCommander = possibleCmdr;
            }
          }

          const scryCard = await fetchCardByName(cardName);
          const isCommanderCard = foundCommander?.id === scryCard?.id && !isCardExplicitSideboard;

          parsedDeckCards.push({
            id: scryCard ? scryCard.id : `custom-${Date.now()}-${Math.random()}`,
            name: scryCard ? scryCard.name : cardName,
            quantity: qty,
            scryfallData: scryCard || undefined,
            isCommander: isCommanderCard,
            isSideboard: isCardExplicitSideboard,
            category: isCardExplicitSideboard ? 'Sideboard' : parseCategoryFromType(scryCard?.type_line)
          });
        }
      }

      if (foundCommander && !parsedDeckCards.some(c => !c.isSideboard && c.name.toLowerCase() === foundCommander!.name.toLowerCase())) {
        parsedDeckCards.unshift({
          id: foundCommander.id,
          name: foundCommander.name,
          quantity: 1,
          scryfallData: foundCommander,
          isCommander: true,
          isSideboard: false,
          category: parseCategoryFromType(foundCommander.type_line)
        });
      }

      onImportSuccess(foundCommander, parsedDeckCards, objectiveInput);
      onClose();
    } catch (err) {
      console.error('Error importando mazo:', err);
      alert('Hubo un inconveniente al consultar Scryfall. Se importaron los nombres registrados.');
    } finally {
      setIsProcessing(false);
      setStatusMsg('');
    }
  };

  const handleLoadSample = () => {
    setCommanderInput("Atraxa, Praetors' Voice");
    fetchCardByName("Atraxa, Praetors' Voice").then((c) => setSelectedCommanderData(c));
    setObjectiveInput('Proliferar contadores +1/+1 y veneno de forma sinérgica a bajo presupuesto.');
    setDeckText(`1 Atraxa, Praetors' Voice
1 Sol Ring
1 Arcane Signet
1 Cultivate
1 Farseek
1 Kodama's Reach
1 Swords to Plowshares
1 Counterspell
1 Beast Within
1 Evolution Sage
1 Flux Channeler
1 Thrummingbird
1 Grateful Apparition
1 Deepglow Skate
1 Forgotten Ancient
1 Cathars' Crusade
1 Command Tower
1 Exotic Orchard
1 Opulent Palace
1 Sandsteppe Citadel
1 Seaside Citadel
4 Forest
4 Plains
4 Island
4 Swamp

// Sideboard
1 Heroic Intervention
1 Teferi's Protection
1 Doubling Season`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="bg-[#131620] border border-mtg-border w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-mtg-border bg-[#181c2b]">
          <div className="flex items-center gap-2">
            <Upload className="w-5 h-5 text-amber-400" />
            <h3 className="font-bold text-lg text-slate-100">Importar Mazo de Commander</h3>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white transition">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-4 overflow-y-auto">
          {/* Commander Input with Real-time Scryfall Suggestions */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                <Crown className="w-3.5 h-3.5" />
                Comandante (Sugerencias en tiempo real de Scryfall)
              </label>
              {selectedCommanderData && (
                <span className="text-[10px] text-emerald-400 font-mono bg-emerald-950/70 px-2 py-0.5 rounded border border-emerald-800/50">
                  {selectedCommanderData.color_identity?.join('') || 'Incoloro'} | ${selectedCommanderData.prices?.usd || 'N/D'} USD
                </span>
              )}
            </div>

            <CardAutocompleteInput
              value={commanderInput}
              onChange={(val) => {
                setCommanderInput(val);
                if (!val) setSelectedCommanderData(null);
              }}
              onSelectCard={(name, data) => {
                setCommanderInput(name);
                setSelectedCommanderData(data || null);
              }}
              isCommanderSearch={true}
              placeholder="Escribe el nombre del comandante (ej. Atraxa, Krenko, Prosper...)"
              onCardHover={onCardHover}
              onCardLeave={onCardLeave}
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-amber-400 mb-1">
              ¿Cuál es tu objetivo o mecánica a explotar? (Opcional)
            </label>
            <input
              type="text"
              placeholder="Ej: Sacrificio Aristocrats, Contadores +1/+1, Blink/ETB, Spellslinger tempo..."
              value={objectiveInput}
              onChange={(e) => setObjectiveInput(e.target.value)}
              className="w-full bg-[#0c0e14] border border-mtg-border rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
            />
          </div>

          <div>
            <div className="flex justify-between items-center mb-1">
              <label className="block text-xs font-semibold uppercase tracking-wider text-amber-400">
                Lista de Cartas (Mazo y/o // Sideboard)
              </label>
              <button
                type="button"
                onClick={handleLoadSample}
                className="text-xs text-amber-300 hover:underline flex items-center gap-1"
              >
                <Sparkles className="w-3 h-3" /> Cargar mazo de ejemplo con Sideboard
              </button>
            </div>
            <textarea
              rows={8}
              placeholder={`Pega tu mazo aquí. Soporta secciones de sideboard:\n1 Sol Ring\n1 Arcane Signet\n\n// Sideboard\n1 Heroic Intervention`}
              value={deckText}
              onChange={(e) => setDeckText(e.target.value)}
              className="w-full bg-[#0c0e14] border border-mtg-border rounded-lg p-3 text-xs font-mono text-slate-200 focus:outline-none focus:border-amber-500"
            />
          </div>

          <div className="flex items-start gap-2 bg-blue-950/40 border border-blue-800/40 p-3 rounded-lg text-xs text-blue-200">
            <AlertCircle className="w-4 h-4 text-blue-400 flex-shrink-0 mt-0.5" />
            <p>
              Las cartas bajo la sección <strong>// Sideboard</strong> se guardarán aparte para no afectar las 100 cartas reglamentarias, pero el agente las evaluará como recomendaciones viables.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-mtg-border bg-[#181c2b] flex items-center justify-between">
          <div className="text-xs text-amber-400 font-medium">
            {statusMsg}
          </div>
          <div className="flex gap-2">
            <button
              onClick={onClose}
              disabled={isProcessing}
              className="px-4 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-slate-800 transition"
            >
              Cancelar
            </button>
            <button
              onClick={handleProcessImport}
              disabled={isProcessing}
              className="px-5 py-2 bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-400 text-slate-950 font-bold rounded-lg text-xs flex items-center gap-2 shadow-lg shadow-amber-900/20 disabled:opacity-50 transition"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Conectando a Scryfall...
                </>
              ) : (
                'Importar y Analizar'
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

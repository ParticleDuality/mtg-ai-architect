import React, { useState, useMemo } from 'react';
import { 
  X, 
  Copy, 
  Check, 
  Download, 
  Layers, 
  ExternalLink, 
  FileText, 
  Share2, 
  Sparkles,
  ShieldAlert
} from 'lucide-react';
import { DeckCard, ScryfallCard } from '../types';

export type ExportFormat = 'moxfield' | 'archidekt' | 'cockatrice' | 'simple';

interface DeckExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  cards: DeckCard[];
  commander: ScryfallCard | null;
  deckName: string;
}

export const DeckExportModal: React.FC<DeckExportModalProps> = ({
  isOpen,
  onClose,
  cards,
  commander,
  deckName
}) => {
  const [selectedFormat, setSelectedFormat] = useState<ExportFormat>('moxfield');
  const [copied, setCopied] = useState(false);

  // Group cards into Commander, Mainboard, and Sideboard
  const { totalMainboardCount, totalSideboardCount, formattedOutput } = useMemo(() => {
    const commanderNameLower = commander?.name.toLowerCase();
    
    // Separate into Commander, Mainboard, Sideboard
    const sideboardCards = cards.filter(c => c.isSideboard);
    const nonSideboardCards = cards.filter(c => !c.isSideboard);

    const commanderCards = nonSideboardCards.filter(
      c => c.isCommander || (commanderNameLower && c.name.toLowerCase() === commanderNameLower)
    );
    const mainboardCards = nonSideboardCards.filter(c => !commanderCards.some(cm => cm.id === c.id));

    const totalMain = nonSideboardCards.reduce((acc, c) => acc + c.quantity, 0);
    const totalSide = sideboardCards.reduce((acc, c) => acc + c.quantity, 0);

    const formatLine = (c: DeckCard, format: ExportFormat, forceTag?: string): string => {
      const setCode = c.scryfallData?.set ? c.scryfallData.set.toUpperCase() : '';
      const colNum = c.scryfallData?.collector_number || '';

      switch (format) {
        case 'moxfield':
          if (forceTag === 'commander') {
            return setCode && colNum
              ? `${c.quantity} ${c.name} (${setCode}) ${colNum} *CMDR*`
              : setCode
                ? `${c.quantity} ${c.name} (${setCode}) *CMDR*`
                : `${c.quantity} ${c.name} *CMDR*`;
          }
          return setCode && colNum
            ? `${c.quantity} ${c.name} (${setCode}) ${colNum}`
            : setCode
              ? `${c.quantity} ${c.name} (${setCode})`
              : `${c.quantity} ${c.name}`;

        case 'archidekt':
          if (forceTag === 'commander') {
            return setCode 
              ? `${c.quantity}x ${c.name} (${setCode}) [Commander]` 
              : `${c.quantity}x ${c.name} [Commander]`;
          }
          return setCode 
            ? `${c.quantity}x ${c.name} (${setCode})` 
            : `${c.quantity}x ${c.name}`;

        case 'cockatrice':
          if (forceTag === 'commander' || forceTag === 'sideboard') {
            return setCode 
              ? `SB: ${c.quantity} [${setCode}] ${c.name}` 
              : `SB: ${c.quantity} ${c.name}`;
          }
          return setCode 
            ? `${c.quantity} [${setCode}] ${c.name}` 
            : `${c.quantity} ${c.name}`;

        case 'simple':
        default:
          return `${c.quantity} ${c.name}`;
      }
    };

    let textOutput = '';

    if (selectedFormat === 'moxfield') {
      const commanderLines = commanderCards.map(c => formatLine(c, 'moxfield', 'commander')).join('\n');
      const mainLines = mainboardCards.map(c => formatLine(c, 'moxfield')).join('\n');
      const sideLines = sideboardCards.length > 0
        ? `\n\n// Sideboard\n` + sideboardCards.map(c => formatLine(c, 'moxfield')).join('\n')
        : '';
      textOutput = commanderLines ? `${commanderLines}\n\n${mainLines}${sideLines}` : `${mainLines}${sideLines}`;
    } else if (selectedFormat === 'archidekt') {
      const commanderLines = commanderCards.map(c => formatLine(c, 'archidekt', 'commander')).join('\n');
      const mainLines = mainboardCards.map(c => formatLine(c, 'archidekt')).join('\n');
      const sideLines = sideboardCards.length > 0
        ? `\n\n// Sideboard\n` + sideboardCards.map(c => formatLine(c, 'archidekt')).join('\n')
        : '';
      textOutput = commanderLines ? `// Commander\n${commanderLines}\n\n// Mainboard\n${mainLines}${sideLines}` : `${mainLines}${sideLines}`;
    } else if (selectedFormat === 'cockatrice') {
      const commanderLines = commanderCards.map(c => formatLine(c, 'cockatrice', 'commander')).join('\n');
      const mainLines = mainboardCards.map(c => formatLine(c, 'cockatrice')).join('\n');
      const sideLines = sideboardCards.map(c => formatLine(c, 'cockatrice', 'sideboard')).join('\n');
      const combinedSide = [commanderLines, sideLines].filter(Boolean).join('\n');
      textOutput = `// ${deckName} - Cockatrice / MTGO\n${mainLines}\n\n// Sideboard & Commander\n${combinedSide}`;
    } else {
      const mainLines = nonSideboardCards.map(c => `${c.quantity} ${c.name}`).join('\n');
      const sideLines = sideboardCards.length > 0
        ? `\n\nSideboard:\n` + sideboardCards.map(c => `${c.quantity} ${c.name}`).join('\n')
        : '';
      textOutput = `${mainLines}${sideLines}`;
    }

    return {
      totalMainboardCount: totalMain,
      totalSideboardCount: totalSide,
      formattedOutput: textOutput.trim()
    };
  }, [cards, commander, selectedFormat, deckName]);

  if (!isOpen) return null;

  const handleCopy = () => {
    navigator.clipboard.writeText(formattedOutput);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleDownload = () => {
    const ext = selectedFormat === 'cockatrice' ? 'dec' : 'txt';
    const blob = new Blob([formattedOutput], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${deckName.replace(/\s+/g, '_').toLowerCase()}_${selectedFormat}.${ext}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="bg-[#121522] border border-mtg-border w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-mtg-border bg-[#181c2b]">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-amber-500/20 text-amber-400 border border-amber-500/30">
              <Share2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-base text-slate-100 flex items-center gap-2">
                Exportar Lista de Commander
                <span className={`text-[10px] px-2 py-0.5 rounded font-mono font-bold ${
                  totalMainboardCount === 100 
                    ? 'bg-emerald-950 text-emerald-300 border border-emerald-800' 
                    : 'bg-amber-950 text-amber-300 border border-amber-800'
                }`}>
                  {totalMainboardCount} / 100 Main
                </span>
                {totalSideboardCount > 0 && (
                  <span className="text-[10px] bg-purple-950 text-purple-300 border border-purple-800 px-2 py-0.5 rounded font-mono">
                    +{totalSideboardCount} Sideboard
                  </span>
                )}
              </h3>
              <p className="text-[11px] text-slate-400">
                Formato listo para importar en Moxfield, Archidekt o Cockatrice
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

        {/* Format Selector Pills */}
        <div className="px-6 py-3 bg-[#0d0f18] border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-300">Selecciona el destino:</span>
          <div className="flex bg-[#161926] p-1 rounded-lg border border-slate-700/60 text-xs">
            <button
              onClick={() => setSelectedFormat('moxfield')}
              className={`px-3 py-1 rounded font-medium transition flex items-center gap-1.5 ${
                selectedFormat === 'moxfield'
                  ? 'bg-amber-500 text-slate-950 font-bold shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>Moxfield</span>
              <span className="text-[9px] opacity-75 font-mono">(*CMDR*)</span>
            </button>
            <button
              onClick={() => setSelectedFormat('archidekt')}
              className={`px-3 py-1 rounded font-medium transition flex items-center gap-1.5 ${
                selectedFormat === 'archidekt'
                  ? 'bg-amber-500 text-slate-950 font-bold shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>Archidekt</span>
              <span className="text-[9px] opacity-75 font-mono">([Commander])</span>
            </button>
            <button
              onClick={() => setSelectedFormat('cockatrice')}
              className={`px-3 py-1 rounded font-medium transition flex items-center gap-1.5 ${
                selectedFormat === 'cockatrice'
                  ? 'bg-amber-500 text-slate-950 font-bold shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <span>Cockatrice / MTGO</span>
              <span className="text-[9px] opacity-75 font-mono">(.dec / SB:)</span>
            </button>
            <button
              onClick={() => setSelectedFormat('simple')}
              className={`px-3 py-1 rounded font-medium transition ${
                selectedFormat === 'simple'
                  ? 'bg-amber-500 text-slate-950 font-bold shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Texto Simple
            </button>
          </div>
        </div>

        {/* Textarea Preview */}
        <div className="p-6 space-y-3 flex-1 overflow-hidden flex flex-col">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-amber-400" />
              Vista previa del texto generado:
            </span>
            <span className="text-[11px] font-mono text-slate-500">
              {formattedOutput.split('\n').filter(l => l.trim() && !l.startsWith('//')).length} entradas
            </span>
          </div>

          <textarea
            readOnly
            value={formattedOutput}
            onClick={(e) => (e.target as HTMLTextAreaElement).select()}
            className="w-full flex-1 min-h-[220px] bg-[#0c0e14] border border-mtg-border rounded-xl p-3.5 text-xs font-mono text-amber-100/90 focus:outline-none focus:border-amber-500/80 resize-none selection:bg-amber-500/30"
          />

          {totalMainboardCount < 100 && (
            <div className="flex items-center gap-2 p-2.5 rounded-lg bg-amber-950/40 border border-amber-900/50 text-xs text-amber-300">
              <ShieldAlert className="w-4 h-4 flex-shrink-0 text-amber-400" />
              <span>
                Aviso: Tu mazo principal contiene <strong>{totalMainboardCount} cartas</strong> ({100 - totalMainboardCount} faltantes para 100). Las cartas en el sideboard no cuentan para las 100 principales.
              </span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-mtg-border bg-[#181c2b] flex items-center justify-between">
          <div className="flex items-center gap-3 text-xs text-slate-400">
            <a
              href={
                selectedFormat === 'archidekt'
                  ? 'https://archidekt.com/'
                  : selectedFormat === 'cockatrice'
                    ? 'https://cockatrice.github.io/'
                    : 'https://www.moxfield.com/'
              }
              target="_blank"
              rel="noreferrer"
              className="hover:text-amber-300 flex items-center gap-1 transition"
            >
              <span>Abrir {selectedFormat === 'archidekt' ? 'Archidekt' : selectedFormat === 'cockatrice' ? 'Cockatrice' : 'Moxfield'}</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleDownload}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg transition border border-slate-700 flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Descargar .{selectedFormat === 'cockatrice' ? 'dec' : 'txt'}</span>
            </button>

            <button
              onClick={handleCopy}
              className="px-5 py-2 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 text-xs font-bold rounded-lg transition shadow-lg shadow-amber-900/20 flex items-center gap-1.5"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 text-slate-950" />
                  <span>¡Copiado al Portapapeles!</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 text-slate-950" />
                  <span>Copiar Formato</span>
                </>
              )}
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};

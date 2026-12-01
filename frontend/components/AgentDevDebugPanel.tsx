import React, { useEffect, useState } from 'react';
import {
  Bug,
  ChevronDown,
  ChevronUp,
  Trash2,
  Zap,
  Clock,
  AlertTriangle,
  CheckCircle2,
  Database
} from 'lucide-react';
import {
  AgentDebugEntry,
  clearAgentDebugLogs,
  getAgentDebugLogs,
  isAgentDebugEnabled,
  subscribeAgentDebugLogs
} from '../services/agentDebugLogger';

export const AgentDevDebugPanel: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [entries, setEntries] = useState<AgentDebugEntry[]>(() => getAgentDebugLogs());
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    if (!isAgentDebugEnabled()) return;
    return subscribeAgentDebugLogs(() => {
      setEntries([...getAgentDebugLogs()]);
    });
  }, []);

  if (!isAgentDebugEnabled()) {
    return null;
  }

  const sessionTotals = entries.reduce(
    (acc, e) => {
      if (e.cacheHit) acc.cacheHits += 1;
      else acc.liveCalls += 1;
      acc.promptTokens += e.usageMetadata?.promptTokenCount || 0;
      acc.outputTokens += e.usageMetadata?.candidatesTokenCount || 0;
      acc.thoughtTokens += e.usageMetadata?.thoughtsTokenCount || 0;
      acc.totalTokens += e.usageMetadata?.totalTokenCount || 0;
      return acc;
    },
    { liveCalls: 0, cacheHits: 0, promptTokens: 0, outputTokens: 0, thoughtTokens: 0, totalTokens: 0 }
  );

  return (
    <div className="fixed bottom-4 left-4 z-50 font-mono text-xs">
      {!isOpen ? (
        <button
          onClick={() => setIsOpen(true)}
          className="flex items-center gap-2 px-3 py-2 bg-[#141827]/95 hover:bg-[#1c2237] text-amber-300 border border-amber-500/50 rounded-xl shadow-xl backdrop-blur transition"
          title="Abrir panel de debug del agente (solo desarrollo)"
        >
          <Bug className="w-4 h-4 text-amber-400" />
          <span className="font-bold">DEV Debug ({entries.length})</span>
          {sessionTotals.totalTokens > 0 && (
            <span className="text-[10px] bg-amber-500/15 text-amber-200 px-1.5 py-0.5 rounded border border-amber-500/30">
              {sessionTotals.totalTokens.toLocaleString()} tok
            </span>
          )}
          {sessionTotals.cacheHits > 0 && (
            <span className="text-[10px] bg-emerald-500/15 text-emerald-300 px-1.5 py-0.5 rounded border border-emerald-500/30">
              {sessionTotals.cacheHits} caché
            </span>
          )}
        </button>
      ) : (
        <div className="w-[min(92vw,720px)] max-h-[75vh] bg-[#0e111b]/95 border border-amber-500/50 rounded-2xl shadow-2xl backdrop-blur flex flex-col overflow-hidden">
          {/* Header */}
          <div className="px-4 py-2.5 bg-[#161b2c] border-b border-slate-700/80 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <Bug className="w-4 h-4 text-amber-400" />
              <span className="font-bold text-amber-300">Agent Dev Inspector</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                API: {sessionTotals.liveCalls}
              </span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800/60">
                Caché: {sessionTotals.cacheHits}
              </span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-950 text-blue-300 border border-blue-800/60">
                Tokens: {sessionTotals.totalTokens.toLocaleString()} (in:{' '}
                {sessionTotals.promptTokens.toLocaleString()} / out:{' '}
                {sessionTotals.outputTokens.toLocaleString()} / think:{' '}
                {sessionTotals.thoughtTokens.toLocaleString()})
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={clearAgentDebugLogs}
                className="p-1.5 text-slate-400 hover:text-rose-300 hover:bg-slate-800 rounded transition"
                title="Limpiar logs"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setIsOpen(false)}
                className="px-2 py-1 text-slate-300 hover:text-amber-300 bg-slate-800 hover:bg-slate-700 rounded flex items-center gap-1 transition"
              >
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Ocultar</span>
              </button>
            </div>
          </div>

          {/* Entries list */}
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {entries.length === 0 ? (
              <div className="text-center py-8 text-slate-500">
                Aún no hay llamadas al agente en esta sesión. Haz una pregunta en el chat o pide recomendaciones.
              </div>
            ) : (
              entries.map((entry) => {
                const isExpanded = expandedId === entry.id;
                return (
                  <div
                    key={entry.id}
                    className="bg-[#141928] border border-slate-800 rounded-xl overflow-hidden"
                  >
                    <button
                      onClick={() => setExpandedId(isExpanded ? null : entry.id)}
                      className="w-full px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-800/50 text-left transition"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        {entry.cacheHit ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-700/60 flex items-center gap-1">
                            <Zap className="w-2.5 h-2.5" /> CACHÉ
                          </span>
                        ) : entry.status === 'ok' ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-950 text-blue-300 border border-blue-700/60 flex items-center gap-1">
                            <CheckCircle2 className="w-2.5 h-2.5" /> OK
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-950 text-rose-300 border border-rose-700/60 flex items-center gap-1">
                            <AlertTriangle className="w-2.5 h-2.5" /> {entry.status.toUpperCase()}
                          </span>
                        )}

                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-slate-800 text-amber-300">
                          {entry.source}
                        </span>
                        <span className="text-slate-400 text-[10px]">{entry.timestamp}</span>
                        <span className="text-slate-200 truncate max-w-[230px]">
                          {entry.userPrompt}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 flex-shrink-0 text-[10px] text-slate-400">
                        <span className="flex items-center gap-0.5">
                          <Clock className="w-3 h-3 text-slate-500" />
                          {entry.durationMs}ms
                        </span>
                        {entry.usageMetadata?.totalTokenCount !== undefined && (
                          <span className="text-amber-300">
                            {entry.usageMetadata.totalTokenCount} tok
                          </span>
                        )}
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="px-3 pb-3 pt-2 border-t border-slate-800/80 space-y-2.5 text-[11px] text-slate-300">
                        {/* Timings & Tokens */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div className="bg-black/30 p-2 rounded border border-slate-800">
                            <div className="text-amber-300 font-bold mb-1">Tiempos y Modelo</div>
                            <div>Modelo: {entry.model}</div>
                            <div>
                              EDHREC: {entry.timings.edhrecMs}ms | Scryfall: {entry.timings.scryfallMs}ms
                            </div>
                            <div>
                              Gemini: {entry.timings.geminiMs}ms | Enrich: {entry.timings.enrichMs}ms
                            </div>
                          </div>
                          <div className="bg-black/30 p-2 rounded border border-slate-800">
                            <div className="text-amber-300 font-bold mb-1">Cuota / Tokens</div>
                            {entry.usageMetadata ? (
                              <>
                                <div>Prompt: {entry.usageMetadata.promptTokenCount ?? 'N/D'}</div>
                                <div>
                                  Output: {entry.usageMetadata.candidatesTokenCount ?? 'N/D'} | Think:{' '}
                                  {entry.usageMetadata.thoughtsTokenCount ?? 0}
                                </div>
                                <div className="text-emerald-300 font-bold">
                                  Total: {entry.usageMetadata.totalTokenCount ?? 'N/D'}
                                </div>
                              </>
                            ) : (
                              <div>
                                {entry.cacheHit
                                  ? '0 tokens (respuesta servida desde caché local)'
                                  : `Estimado prompt: ~${entry.prompt.approxTokens} tok (${entry.prompt.charLength} chars)`}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* EDHREC / Scryfall / Parsing */}
                        <div className="bg-black/30 p-2 rounded border border-slate-800 space-y-1">
                          <div className="text-blue-300 font-bold flex items-center gap-1">
                            <Database className="w-3 h-3" /> Fuentes y Filtrado
                          </div>
                          <div>
                            EDHREC: {entry.edhrec.ok ? 'OK' : 'FALLO'} ({entry.edhrec.candidatesCount}{' '}
                            candidatas){entry.edhrec.error ? ` — ${entry.edhrec.error}` : ''}
                          </div>
                          <div>
                            Scryfall: pool={entry.scryfall.poolCount}, verificadas EDHREC=
                            {entry.scryfall.verifiedEdhrecCount}
                          </div>
                          <div>
                            Recomendaciones: parseadas={entry.parsing.parsedCount}, finales=
                            {entry.parsing.finalCount}
                          </div>
                          {entry.parsing.filteredOut.length > 0 && (
                            <div className="text-amber-200/90 mt-1">
                              Descartadas:{' '}
                              {entry.parsing.filteredOut
                                .map((f) => `${f.cardName} (${f.reason})`)
                                .join(', ')}
                            </div>
                          )}
                        </div>

                        {/* Pre-AI Curation (Phase 1: Commander Spellbook + Scryfall otag:) */}
                        {entry.preAiCuration && (
                          <div className="bg-black/30 p-2 rounded border border-purple-800/50 space-y-1.5">
                            <div className="text-purple-300 font-bold">
                              Curaduría Pre-IA (Spellbook + Scryfall otag:)
                            </div>
                            <div className="text-slate-300">
                              <span className="text-purple-200 font-semibold">Spellbook:</span>{' '}
                              {entry.preAiCuration.spellbook.ok ? 'OK' : 'FALLO'}{' '}
                              ({entry.preAiCuration.spellbook.durationMs}ms
                              {entry.preAiCuration.spellbook.cached ? ', caché' : ''})
                              {entry.preAiCuration.spellbook.bracket
                                ? ` | ${entry.preAiCuration.spellbook.bracket}`
                                : ''}
                              {entry.preAiCuration.spellbook.error
                                ? ` — ${entry.preAiCuration.spellbook.error}`
                                : ''}
                            </div>
                            <div>
                              Combos activos: {entry.preAiCuration.spellbook.includedCombosCount}
                              {entry.preAiCuration.spellbook.protectedCards.length > 0 && (
                                <span className="text-emerald-300">
                                  {' '}
                                  | Protegidas:{' '}
                                  {entry.preAiCuration.spellbook.protectedCards.join(', ')}
                                </span>
                              )}
                            </div>
                            {entry.preAiCuration.spellbook.almostCombos.length > 0 && (
                              <div className="text-amber-200">
                                Combos a 1 carta:{' '}
                                {entry.preAiCuration.spellbook.almostCombos
                                  .map(
                                    (c) =>
                                      `${c.missingCardName} (+ ${c.existingCards.join(' + ')})`
                                  )
                                  .join(' | ')}
                              </div>
                            )}
                            <div className="pt-1 border-t border-slate-800/80">
                              <span className="text-cyan-300 font-semibold">
                                Pilares del mazo ({entry.preAiCuration.roleGaps.durationMs}ms):
                              </span>{' '}
                              Tierras {entry.preAiCuration.roleGaps.counts.lands} | Rampa{' '}
                              {entry.preAiCuration.roleGaps.counts.ramp} | Robo{' '}
                              {entry.preAiCuration.roleGaps.counts.draw} | Remoción{' '}
                              {entry.preAiCuration.roleGaps.counts.removal} | Limpiezas{' '}
                              {entry.preAiCuration.roleGaps.counts.boardWipe} | Protección{' '}
                              {entry.preAiCuration.roleGaps.counts.protection}
                            </div>
                            {entry.preAiCuration.roleGaps.gaps.length > 0 && (
                              <div className="text-cyan-200/90">
                                Brechas:{' '}
                                {entry.preAiCuration.roleGaps.gaps
                                  .map((g) => `${g.label} (${g.currentCount}/${g.targetCount})`)
                                  .join(', ')}
                              </div>
                            )}
                            {entry.preAiCuration.roleGaps.candidates.length > 0 && (
                              <div className="text-slate-300">
                                Candidatas otag:{' '}
                                {entry.preAiCuration.roleGaps.candidates
                                  .map(
                                    (c) =>
                                      `${c.name} [${c.roleLabel}${c.priceUsd ? ` $${c.priceUsd}` : ''}]`
                                  )
                                  .join(', ')}
                              </div>
                            )}
                            {entry.preAiCuration.averageDeck && (
                              <div className="pt-1 border-t border-slate-800/80">
                                <span className="text-emerald-300 font-semibold">
                                  Average Deck ({entry.preAiCuration.averageDeck.durationMs}ms
                                  {entry.preAiCuration.averageDeck.cached ? ', caché' : ''}):
                                </span>{' '}
                                {entry.preAiCuration.averageDeck.ok
                                  ? entry.preAiCuration.averageDeck.notableDeltas.length > 0
                                    ? entry.preAiCuration.averageDeck.notableDeltas.join(' | ')
                                    : 'Proporciones alineadas al promedio'
                                  : `FALLO — ${entry.preAiCuration.averageDeck.error || 'N/D'}`}
                              </div>
                            )}
                            {entry.preAiCuration.mechanicSearch &&
                              entry.preAiCuration.mechanicSearch.tags.length > 0 && (
                                <div className="pt-1 border-t border-slate-800/80 space-y-0.5">
                                  <div>
                                    <span className="text-amber-300 font-semibold">
                                      Mecánicas ({entry.preAiCuration.mechanicSearch.source},{' '}
                                      {entry.preAiCuration.mechanicSearch.durationMs}ms):
                                    </span>{' '}
                                    {entry.preAiCuration.mechanicSearch.tags.join(', ')}
                                  </div>
                                  {entry.preAiCuration.mechanicSearch.candidates.length > 0 && (
                                    <div className="text-slate-300">
                                      Joyas mecánicas:{' '}
                                      {entry.preAiCuration.mechanicSearch.candidates
                                        .map((c) => `${c.name}${c.priceUsd ? ` ($${c.priceUsd})` : ''}`)
                                        .join(', ')}
                                    </div>
                                  )}
                                  {entry.preAiCuration.mechanicSearch.error && (
                                    <div className="text-rose-300">
                                      Error mecánicas: {entry.preAiCuration.mechanicSearch.error}
                                    </div>
                                  )}
                                </div>
                              )}
                          </div>
                        )}

                        {/* Collapsible Prompt */}
                        {entry.prompt.text && (
                          <details className="bg-black/30 p-2 rounded border border-slate-800">
                            <summary className="cursor-pointer text-slate-300 font-semibold">
                              Prompt enviado ({entry.prompt.charLength} chars, ~{entry.prompt.approxTokens}{' '}
                              tok)
                            </summary>
                            <pre className="mt-2 whitespace-pre-wrap break-words text-[10px] text-slate-400 max-h-48 overflow-y-auto">
                              {entry.prompt.text}
                            </pre>
                          </details>
                        )}

                        {/* Collapsible Raw Response */}
                        {entry.rawGeminiText && (
                          <details className="bg-black/30 p-2 rounded border border-slate-800">
                            <summary className="cursor-pointer text-slate-300 font-semibold">
                              Respuesta cruda de Gemini ({entry.rawGeminiText.length} chars)
                            </summary>
                            <pre className="mt-2 whitespace-pre-wrap break-words text-[10px] text-slate-400 max-h-48 overflow-y-auto">
                              {entry.rawGeminiText}
                            </pre>
                          </details>
                        )}

                        {/* Error */}
                        {entry.error && (
                          <div className="bg-rose-950/40 p-2 rounded border border-rose-800/60">
                            <div className="text-rose-300 font-bold mb-1">Error</div>
                            <pre className="whitespace-pre-wrap break-words text-[10px] text-rose-200 max-h-36 overflow-y-auto">
                              {entry.error}
                            </pre>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

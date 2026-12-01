import React, { useState, useRef, useEffect } from 'react';
import {
  Bot,
  Send,
  Sparkles,
  Loader2,
  ArrowRight,
  CheckCircle,
  Eye,
  RefreshCw,
  AlertTriangle,
  TrendingUp
} from 'lucide-react';
import {
  AgentChatMessage,
  DeckState,
  CardRecommendation,
  ScryfallCard,
  EdhrecCommanderData
} from '../types';
import { askCommanderAgent, recalculateSwapTarget } from '../services/geminiAgentService';
import { fetchCardByName, getCardImageUrl } from '../services/scryfallService';
import { useCurrency } from '../contexts/CurrencyContext';
import {
  getQuotaStatus,
  QuotaStatus,
  refreshQuotaStatus,
  subscribeQuotaStatus
} from '../services/quotaService';

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-bold text-amber-200">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="font-mono text-[11px] bg-black/40 text-amber-300 px-1 py-0.5 rounded"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

interface MarkdownTextProps {
  content: string;
  isUserMessage: boolean;
}

const MarkdownText: React.FC<MarkdownTextProps> = ({ content, isUserMessage }) => {
  if (isUserMessage) {
    return <div className="whitespace-pre-wrap">{content}</div>;
  }

  const lines = content.split('\n');
  return (
    <div className="space-y-1.5">
      {lines.map((rawLine, index) => {
        const trimmed = rawLine.trim();
        if (!trimmed) {
          return <div key={index} className="h-1" />;
        }

        if (trimmed.startsWith('### ')) {
          return (
            <h4 key={index} className="font-bold text-amber-300 text-xs pt-1">
              {renderInlineMarkdown(trimmed.slice(4))}
            </h4>
          );
        }

        if (trimmed.startsWith('## ') || trimmed.startsWith('# ')) {
          const titleText = trimmed.replace(/^#{1,3}\s+/, '');
          return (
            <h3 key={index} className="font-bold text-amber-300 text-sm pt-1">
              {renderInlineMarkdown(titleText)}
            </h3>
          );
        }

        if (/^(?:[-*]|\d+\.)\s+/.test(trimmed)) {
          const itemText = trimmed.replace(/^(?:[-*]|\d+\.)\s+/, '');
          return (
            <div key={index} className="flex items-start gap-1.5 pl-1">
              <span className="text-amber-400 font-bold mt-0.5">•</span>
              <span className="flex-1 leading-relaxed">{renderInlineMarkdown(itemText)}</span>
            </div>
          );
        }

        return (
          <p key={index} className="leading-relaxed">
            {renderInlineMarkdown(trimmed)}
          </p>
        );
      })}
    </div>
  );
};

interface AgentChatDrawerProps {
  deckState: DeckState;
  onApplyRecommendation: (rec: CardRecommendation) => void;
  onRecommendationsReceived: (
    recs: CardRecommendation[],
    reasonIfEmpty?: string,
    edhrecData?: EdhrecCommanderData,
    errorDetails?: string
  ) => void;
  onSetObjective: (objective: string) => void;
  onSelectCardPreview?: (card: ScryfallCard) => void;
  onCardHover?: (card: ScryfallCard | undefined, cardName: string, event: React.MouseEvent) => void;
  onCardLeave?: () => void;
  isExternalBusy?: boolean;
  onBusyChange?: (busy: boolean) => void;
}

export const AgentChatDrawer: React.FC<AgentChatDrawerProps> = ({
  deckState,
  onApplyRecommendation,
  onRecommendationsReceived,
  onSetObjective,
  onSelectCardPreview,
  onCardHover,
  onCardLeave,
  isExternalBusy = false,
  onBusyChange
}) => {
  const { formatCardPrice } = useCurrency();
  const [quota, setQuota] = useState<QuotaStatus>(() => getQuotaStatus());
  const [messages, setMessages] = useState<AgentChatMessage[]>([
    {
      id: 'welcome',
      sender: 'agent',
      text: `¡Saludos, Planeswalker! Soy Urza, tu Agente Especialista en Commander.

Analizo tu comandante, las sinergias del mazo y tu presupuesto para sugerirte cartas y ajustes precisos para tu mazo principal y Sideboard.
¿Qué objetivo o mecánica principal deseas explotar en este mazo? (ej. Hordas de trasgos, Contadores +1/+1, Sacrificio/Aristocrats, Spellslinger o Reanimator)`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      suggestedPromptOptions: [
        'Analiza mi mazo y recomienda cartas sinérgicas',
        '¿Qué cartas de mi sideboard debería pasar al mazo principal?',
        'Quiero explotar daño directo y sacrificio económico'
      ]
    }
  ]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [recalculatingKey, setRecalculatingKey] = useState<string | null>(null);
  const [rejectedCutsMap, setRejectedCutsMap] = useState<Record<string, string[]>>({});
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const handleRecalculateInChatSwap = async (msgId: string, rec: CardRecommendation) => {
    const key = `${msgId}::${rec.cardName.toLowerCase()}`;
    if (recalculatingKey || isBusy) return;

    const prevRejected = rejectedCutsMap[rec.cardName.toLowerCase()] || [];
    const nextRejected = rec.replacesCardName
      ? Array.from(new Set([...prevRejected, rec.replacesCardName]))
      : prevRejected;

    setRecalculatingKey(key);
    try {
      const res = await recalculateSwapTarget({
        deckState,
        recommendation: rec,
        rejectedCutNames: nextRejected
      });

      if (res.replacesCardName) {
        setRejectedCutsMap((prev) => ({
          ...prev,
          [rec.cardName.toLowerCase()]: nextRejected
        }));
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId && m.recommendations
              ? {
                  ...m,
                  recommendations: m.recommendations.map((r) =>
                    r.cardName === rec.cardName
                      ? {
                          ...r,
                          replacesCardName: res.replacesCardName,
                          replacesCardData: res.replacesCardData,
                          reason: res.reason || r.reason,
                          manaBaseWarning: res.manaBaseWarning
                        }
                      : r
                  )
                }
              : m
          )
        );
      }
    } finally {
      setRecalculatingKey(null);
    }
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isLoading]);

  useEffect(() => {
    refreshQuotaStatus();
    return subscribeQuotaStatus(() => setQuota(getQuotaStatus()));
  }, []);

  const isBusy = isLoading || isExternalBusy;

  const handleSendMessage = async (textToSend?: string, forceRethink: boolean = false) => {
    const text = textToSend || inputText;
    if (!text.trim() && !forceRethink) return;
    if (isBusy) return;

    const queryText = forceRethink
      ? 'Recomienda nuevamente cartas diferentes con nuevas sinergias económicas'
      : text.trim();

    const userMsg: AgentChatMessage = {
      id: `usr-${Date.now()}`,
      sender: 'user',
      text: queryText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    const currentHistory = messages.slice(-6).map((m) => ({
      role: (m.sender === 'agent' ? 'model' : 'user') as 'user' | 'model',
      parts: [{ text: m.text }]
    }));

    setMessages((prev) => [...prev, userMsg]);
    setInputText('');
    setIsLoading(true);
    onBusyChange?.(true);

    try {
      const previouslySuggested = messages
        .flatMap((m) => m.recommendations || [])
        .map((r) => r.cardName);

      const response = await askCommanderAgent({
        deckState,
        userPrompt: queryText,
        conversationHistory: currentHistory,
        forceRethink,
        excludedCardNames: forceRethink ? previouslySuggested : undefined,
        source: 'chat'
      });

      if (response.detectedObjective) {
        onSetObjective(response.detectedObjective);
      }

      if (
        response.recommendations.length > 0 ||
        response.reasonIfEmpty ||
        response.error ||
        response.edhrecData
      ) {
        onRecommendationsReceived(
          response.recommendations,
          response.reasonIfEmpty,
          response.edhrecData,
          response.error
        );
      }

      const agentMsg: AgentChatMessage = {
        id: `agent-${Date.now()}`,
        sender: 'agent',
        text: response.agentResponseText,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        recommendations: response.recommendations,
        reasonIfEmpty: response.reasonIfEmpty,
        errorDetails: response.error,
        suggestedPromptOptions: response.suggestedPromptOptions
      };

      setMessages((prev) => [...prev, agentMsg]);
    } catch (err: any) {
      const errStatus = err?.status ?? err?.statusCode ?? err?.code ?? 'N/A';
      const errMessage = err?.message || String(err);
      const errStack = err?.stack || '(sin error.stack)';
      const formattedErr = `[Fallo en Gemini] ${err?.name || 'Error'} (status: ${errStatus}): ${errMessage}\nStack:\n${errStack}`;
      console.error('Error en AgentChatDrawer:', formattedErr, err);

      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          sender: 'agent',
          text: 'Ocurrió un error al consultar al agente. Revisa el diagnóstico técnico a continuación.',
          reasonIfEmpty: formattedErr,
          errorDetails: formattedErr,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          suggestedPromptOptions: ['Reintentar análisis del mazo']
        }
      ]);
    } finally {
      setIsLoading(false);
      onBusyChange?.(false);
    }
  };

  const handleCardClick = async (rec: CardRecommendation) => {
    if (rec.scryfallData && onSelectCardPreview) {
      onSelectCardPreview(rec.scryfallData);
    } else {
      try {
        const fetched = await fetchCardByName(rec.cardName);
        if (fetched && onSelectCardPreview) {
          onSelectCardPreview(fetched);
        }
      } catch (err: any) {
        console.error('[Fallo en Scryfall] al inspeccionar carta:', err?.message, err?.stack);
      }
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#11131c] border border-mtg-border rounded-xl overflow-hidden shadow-xl">
      {/* Agent Header */}
      <div className="p-4 bg-gradient-to-r from-[#181c2b] to-[#121522] border-b border-mtg-border flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-gradient-to-br from-amber-500 to-amber-700 flex items-center justify-center shadow-lg shadow-amber-900/30">
            <Bot className="w-5 h-5 text-slate-950" />
          </div>
          <div>
            <h3 className="font-bold text-sm text-slate-100 flex items-center gap-2 flex-wrap">
              Urza EDH Architect
              {quota.loaded && !quota.unlimited && (
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded font-mono border ${
                    quota.remaining === 0
                      ? 'bg-rose-950/70 text-rose-300 border-rose-700/60'
                      : quota.remaining <= 3
                        ? 'bg-amber-950/70 text-amber-300 border-amber-700/60'
                        : 'bg-emerald-950/60 text-emerald-300 border-emerald-800/50'
                  }`}
                  title="Consultas al asistente IA restantes hoy"
                >
                  {quota.remaining}/{quota.limit} IA hoy
                </span>
              )}
            </h3>
            <p className="text-[11px] text-slate-400">
              Filtro: {deckState.commander ? deckState.commander.name : 'Sin comandante'} (
              {deckState.commander?.color_identity?.join('') || 'C'})
            </p>
          </div>
        </div>

        <button
          onClick={() => handleSendMessage('Recomendar nuevamente', true)}
          disabled={isBusy}
          className="p-1.5 text-amber-400 hover:text-amber-200 bg-slate-800/80 hover:bg-slate-700 rounded-lg border border-slate-700 text-xs flex items-center gap-1 transition disabled:opacity-50"
          title="Recomendar nuevamente con otras opciones"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">Otra opción</span>
        </button>
      </div>

      {/* Messages Feed */}
      <div className="flex-1 p-4 overflow-y-auto space-y-4 text-xs">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-[92%] rounded-2xl p-3.5 leading-relaxed ${
                msg.sender === 'user'
                  ? 'bg-amber-600 text-slate-950 font-medium rounded-tr-none'
                  : 'bg-[#181b29] text-slate-200 border border-mtg-border rounded-tl-none shadow-md'
              }`}
            >
              <MarkdownText content={msg.text} isUserMessage={msg.sender === 'user'} />

              {/* Unified in-chat visual Card Recommendations */}
              {msg.recommendations && msg.recommendations.length > 0 && (
                <div className="mt-3 pt-3 border-t border-slate-700/60 space-y-2">
                  <div className="text-[11px] font-semibold text-amber-300 flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5" /> Cartas recomendadas:
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {msg.recommendations.map((rec, i) => {
                      const thumbUrl = rec.scryfallData
                        ? getCardImageUrl(rec.scryfallData, 'small')
                        : null;
                      return (
                        <div
                          key={i}
                          className="bg-[#0e1017] hover:bg-slate-900 border border-slate-800 hover:border-amber-500/50 p-2.5 rounded-lg flex items-start justify-between gap-2.5 transition group"
                        >
                          <div
                            onClick={() => handleCardClick(rec)}
                            onMouseEnter={(e) =>
                              onCardHover && onCardHover(rec.scryfallData, rec.cardName, e)
                            }
                            onMouseMove={(e) =>
                              onCardHover && onCardHover(rec.scryfallData, rec.cardName, e)
                            }
                            onMouseLeave={() => onCardLeave && onCardLeave()}
                            className="relative cursor-pointer overflow-hidden rounded-md border border-slate-800 group-hover:border-amber-500/40 flex-shrink-0 w-11 h-16 bg-slate-900 flex items-center justify-center"
                            title="Ver carta en detalle"
                          >
                            {thumbUrl ? (
                              <img
                                src={thumbUrl}
                                alt={rec.cardName}
                                loading="lazy"
                                className="w-full h-full object-cover transition duration-200 group-hover:scale-105"
                              />
                            ) : (
                              <span className="text-[9px] font-mono text-slate-500">MTG</span>
                            )}
                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                              <Eye className="w-3.5 h-3.5 text-amber-300" />
                            </div>
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                onClick={() => handleCardClick(rec)}
                                onMouseEnter={(e) =>
                                  onCardHover && onCardHover(rec.scryfallData, rec.cardName, e)
                                }
                                onMouseMove={(e) =>
                                  onCardHover && onCardHover(rec.scryfallData, rec.cardName, e)
                                }
                                onMouseLeave={() => onCardLeave && onCardLeave()}
                                className="font-bold text-amber-300 hover:underline truncate cursor-pointer"
                              >
                                {rec.cardName}
                              </span>
                              <span className="text-[10px] font-mono text-emerald-400 bg-emerald-950/70 px-1.5 py-0.2 rounded border border-emerald-800/40">
                                {formatCardPrice(rec.scryfallData, { showCode: true }) || rec.estimatedPriceUsd}
                              </span>
                              {typeof rec.edhrecSynergy === 'number' && (
                                <span className="text-[10px] text-blue-300 bg-blue-950/70 px-1.5 py-0.2 rounded border border-blue-800/40 font-mono flex items-center gap-0.5">
                                  <TrendingUp className="w-2.5 h-2.5" />
                                  {rec.edhrecSynergy >= 0
                                    ? `+${rec.edhrecSynergy}%`
                                    : `${rec.edhrecSynergy}%`}
                                </span>
                              )}
                              <span className="text-[10px] text-slate-400 bg-slate-800 px-1.5 py-0.2 rounded">
                                {rec.roleCategory}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-300 mt-1 leading-relaxed whitespace-normal">
                              {rec.reason}
                            </p>
                            {rec.isSideboardCandidate && (
                              <p className="text-[10px] text-purple-300 font-semibold mt-0.5">
                                ★ Proviene de tu Sideboard
                              </p>
                            )}
                            {rec.replacesCardName && (
                              <div className="mt-1.5 flex items-center justify-between gap-1.5 flex-wrap">
                                <span
                                  onMouseEnter={(e) => {
                                    e.stopPropagation();
                                    const outgoing = deckState.cards.find(
                                      (c) =>
                                        c.name.toLowerCase() === rec.replacesCardName!.toLowerCase()
                                    )?.scryfallData;
                                    onCardHover &&
                                      onCardHover(outgoing, rec.replacesCardName!, e);
                                  }}
                                  onMouseMove={(e) => {
                                    e.stopPropagation();
                                    const outgoing = deckState.cards.find(
                                      (c) =>
                                        c.name.toLowerCase() === rec.replacesCardName!.toLowerCase()
                                    )?.scryfallData;
                                    onCardHover &&
                                      onCardHover(outgoing, rec.replacesCardName!, e);
                                  }}
                                  onMouseLeave={() => onCardLeave && onCardLeave()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const outgoing = deckState.cards.find(
                                      (c) =>
                                        c.name.toLowerCase() === rec.replacesCardName!.toLowerCase()
                                    )?.scryfallData;
                                    if (outgoing && onSelectCardPreview) {
                                      onSelectCardPreview(outgoing);
                                    } else {
                                      fetchCardByName(rec.replacesCardName!).then(
                                        (c) => c && onSelectCardPreview && onSelectCardPreview(c)
                                      );
                                    }
                                  }}
                                  className="text-[10px] text-rose-300 bg-rose-950/40 hover:bg-rose-900/50 border border-rose-900/50 px-1.5 py-0.5 rounded cursor-pointer transition inline-flex items-center gap-1"
                                  title="Pasa el cursor o haz clic para ver la carta a reemplazar"
                                >
                                  ↺ Reemplaza a: <strong className="underline decoration-rose-400/60">{rec.replacesCardName}</strong>
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleRecalculateInChatSwap(msg.id, rec);
                                  }}
                                  disabled={Boolean(recalculatingKey) || isBusy}
                                  className="text-[10px] text-slate-300 hover:text-amber-300 bg-slate-800/80 hover:bg-slate-700 border border-slate-700 px-1.5 py-0.5 rounded flex items-center gap-1 transition disabled:opacity-50"
                                  title="Pedir a Urza que proponga otra carta del mazo para reemplazar"
                                >
                                  <RefreshCw
                                    className={`w-2.5 h-2.5 ${
                                      recalculatingKey === `${msg.id}::${rec.cardName.toLowerCase()}`
                                        ? 'animate-spin text-amber-400'
                                        : ''
                                    }`}
                                  />
                                  <span>Otro corte</span>
                                </button>
                              </div>
                            )}
                            {rec.manaBaseWarning && (
                              <p className="text-[10px] text-amber-300 bg-amber-950/60 border border-amber-700/50 rounded px-1.5 py-0.5 mt-1 flex items-start gap-1">
                                <AlertTriangle className="w-3 h-3 flex-shrink-0 mt-0.5" />
                                <span>{rec.manaBaseWarning}</span>
                              </p>
                            )}
                          </div>
                          <div className="flex items-center gap-1 flex-shrink-0">
                            <button
                              onClick={() => onApplyRecommendation(rec)}
                              className="px-2.5 py-1.5 bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-slate-950 border border-amber-500/40 rounded text-[11px] font-bold flex items-center gap-1 transition flex-shrink-0"
                              title="Añadir al mazo"
                            >
                              <CheckCircle className="w-3 h-3" />
                              <span>Aplicar</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Diagnosis if no recommendations found or error occurred */}
              {(msg.reasonIfEmpty || msg.errorDetails) && (
                <div className="mt-3 p-2.5 bg-amber-950/40 border border-amber-900/50 rounded-lg text-[11px] text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <span className="font-bold block">Diagnóstico Técnico:</span>
                    {msg.reasonIfEmpty && (
                      <pre className="leading-relaxed mt-1 whitespace-pre-wrap break-words font-mono text-[10px] text-amber-100 max-h-36 overflow-y-auto">
                        {msg.reasonIfEmpty}
                      </pre>
                    )}
                    {msg.errorDetails && msg.errorDetails !== msg.reasonIfEmpty && (
                      <pre className="leading-relaxed mt-1 whitespace-pre-wrap break-words font-mono text-[10px] text-rose-300 max-h-36 overflow-y-auto">
                        {msg.errorDetails}
                      </pre>
                    )}
                  </div>
                </div>
              )}
            </div>

            <span className="text-[10px] text-slate-500 mt-1 px-1">{msg.timestamp}</span>

            {/* Quick suggested prompts */}
            {msg.suggestedPromptOptions && msg.suggestedPromptOptions.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2 max-w-[95%]">
                {msg.suggestedPromptOptions.map((opt, i) => (
                  <button
                    key={i}
                    onClick={() =>
                      handleSendMessage(
                        opt,
                        opt.toLowerCase().includes('recomendar nuevamente') ||
                          opt.toLowerCase().includes('re-recomendar')
                      )
                    }
                    disabled={isBusy}
                    className="text-[11px] bg-[#1a1e2d] hover:bg-amber-950/50 hover:text-amber-300 text-slate-300 border border-slate-700/60 px-2.5 py-1 rounded-full transition text-left flex items-center gap-1 disabled:opacity-50"
                  >
                    <span>{opt}</span>
                    <ArrowRight className="w-2.5 h-2.5 text-amber-500" />
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}

        {isLoading && (
          <div className="flex items-center gap-2 text-slate-400 bg-[#181b29] p-3 rounded-xl border border-mtg-border w-fit text-xs">
            <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
            <span>Analizando tu mazo y calculando sinergias...</span>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input bar */}
      <div className="p-3 bg-[#181c2b] border-t border-mtg-border">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSendMessage();
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            placeholder="Define tu estrategia o pide cartas al agente..."
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            disabled={isBusy}
            className="flex-1 bg-[#0d0f18] border border-mtg-border rounded-lg px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-500"
          />
          <button
            type="submit"
            disabled={isBusy || !inputText.trim()}
            className="p-2 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 rounded-lg transition"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
};
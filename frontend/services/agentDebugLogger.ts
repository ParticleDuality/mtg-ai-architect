export interface AgentUsageMetadata {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  totalTokenCount?: number;
}

export interface AgentDebugEntry {
  id: string;
  timestamp: string;
  source: 'chat' | 'recommendations';
  model: string;
  userPrompt: string;
  commander: string;
  forceRethink: boolean;
  cacheHit: boolean;
  deduped: boolean;
  status: 'ok' | 'fallback' | 'error';
  durationMs: number;
  timings: {
    edhrecMs: number;
    scryfallMs: number;
    geminiMs: number;
    enrichMs: number;
  };
  edhrec: {
    ok: boolean;
    url?: string;
    candidatesCount: number;
    error?: string;
  };
  scryfall: {
    poolCount: number;
    verifiedEdhrecCount: number;
    errors: string[];
  };
  prompt: {
    charLength: number;
    approxTokens: number;
    text: string;
  };
  usageMetadata?: AgentUsageMetadata;
  rawGeminiText?: string;
  parsing: {
    parsedCount: number;
    finalCount: number;
    filteredOut: Array<{ cardName: string; reason: string }>;
  };
  error?: string;
}

const MAX_LOGS = 25;
let logs: AgentDebugEntry[] = [];
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((fn) => fn());
}

export function isAgentDebugEnabled(): boolean {
  return Boolean(import.meta.env?.DEV);
}

export function getAgentDebugLogs(): AgentDebugEntry[] {
  return logs;
}

export function clearAgentDebugLogs(): void {
  if (!isAgentDebugEnabled()) return;
  logs = [];
  notifyListeners();
}

export function subscribeAgentDebugLogs(listener: () => void): () => void {
  if (!isAgentDebugEnabled()) return () => {};
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function recordAgentDebugLog(entry: AgentDebugEntry): void {
  if (!isAgentDebugEnabled()) return;

  logs = [entry, ...logs].slice(0, MAX_LOGS);
  notifyListeners();

  const tokenSummary = entry.usageMetadata
    ? `tokens(in=${entry.usageMetadata.promptTokenCount ?? '?'}, out=${
        entry.usageMetadata.candidatesTokenCount ?? '?'
      }, think=${entry.usageMetadata.thoughtsTokenCount ?? 0}, total=${
        entry.usageMetadata.totalTokenCount ?? '?'
      })`
    : `~${entry.prompt.approxTokens} prompt tokens (est.)`;

  const tag = entry.cacheHit ? 'CACHE HIT' : entry.status.toUpperCase();
  console.groupCollapsed(
    `[Urza Debug][${entry.source}][${tag}] ${entry.durationMs}ms | ${entry.model} | ${tokenSummary}`
  );
  console.log('Resumen:', {
    commander: entry.commander,
    userPrompt: entry.userPrompt,
    forceRethink: entry.forceRethink,
    cacheHit: entry.cacheHit,
    deduped: entry.deduped,
    timings: entry.timings,
    usageMetadata: entry.usageMetadata
  });
  console.log('EDHREC:', entry.edhrec);
  console.log('Scryfall:', entry.scryfall);
  console.log('Parsing:', entry.parsing);
  if (entry.prompt.text) {
    console.log(`Prompt (${entry.prompt.charLength} chars):`, entry.prompt.text);
  }
  if (entry.rawGeminiText) {
    console.log('Respuesta cruda Gemini:', entry.rawGeminiText);
  }
  if (entry.error) {
    console.error('Error:', entry.error);
  }
  console.groupEnd();
}

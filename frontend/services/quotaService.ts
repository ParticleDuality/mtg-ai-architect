export interface QuotaStatus {
  limit: number;
  remaining: number;
  resetAt?: string;
  globalRemaining?: number;
  unlimited?: boolean;
  loaded: boolean;
}

let currentQuota: QuotaStatus = {
  limit: 10,
  remaining: 10,
  loaded: false
};

const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((fn) => fn());
}

export function getQuotaStatus(): QuotaStatus {
  return currentQuota;
}

export function subscribeQuotaStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function updateQuotaStatus(partial: Partial<QuotaStatus>): void {
  currentQuota = {
    ...currentQuota,
    ...partial,
    loaded: true
  };
  notify();
}

export async function refreshQuotaStatus(): Promise<QuotaStatus> {
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    try {
      const inviteCode = localStorage.getItem('mtg_invite_code');
      if (inviteCode) headers['X-Invite-Code'] = inviteCode;
    } catch {
      // Ignore storage errors
    }

    const res = await fetch('/api-quota', {
      method: 'GET',
      headers
    });
    if (res.ok) {
      const data = await res.json();
      if (typeof data?.limit === 'number' && typeof data?.remaining === 'number') {
        updateQuotaStatus({
          limit: data.limit,
          remaining: data.remaining,
          resetAt: data.resetAt,
          globalRemaining: data.globalRemaining,
          unlimited: Boolean(data.unlimited)
        });
      }
    }
  } catch {
    // Backend may not be running yet; ignore silently
  }
  return currentQuota;
}

// Listen for real-time quota header updates emitted by vertex-ai-proxy-interceptor.js
if (typeof window !== 'undefined') {
  window.addEventListener('mtg-quota-update', (event: Event) => {
    const detail = (event as CustomEvent)?.detail;
    if (detail && typeof detail.limit === 'number' && typeof detail.remaining === 'number') {
      updateQuotaStatus({
        limit: detail.limit,
        remaining: detail.remaining,
        resetAt: detail.resetAt,
        globalRemaining: detail.globalRemaining,
        unlimited: Boolean(detail.unlimited)
      });
    }
  });
}

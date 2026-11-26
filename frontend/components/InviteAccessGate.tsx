import React, { useEffect, useState } from 'react';
import { Crown, KeyRound, Loader2, Lock, AlertCircle } from 'lucide-react';

const INVITE_STORAGE_KEY = 'mtg_invite_code';

export const InviteAccessGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [status, setStatus] = useState<'checking' | 'unlocked' | 'locked'>('checking');
  const [codeInput, setCodeInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let storedCode = '';
    try {
      storedCode = localStorage.getItem(INVITE_STORAGE_KEY) || '';
    } catch {
      // Ignore storage errors
    }

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (storedCode) {
      headers['X-Invite-Code'] = storedCode;
    }

    fetch('/api-auth/status', { method: 'GET', headers })
      .then((res) => (res.ok ? res.json() : { required: false, valid: true }))
      .then((data) => {
        if (cancelled) return;
        if (!data?.required || data?.valid) {
          setStatus('unlocked');
        } else {
          try {
            localStorage.removeItem(INVITE_STORAGE_KEY);
          } catch {
            // Ignore
          }
          setStatus('locked');
        }
      })
      .catch(() => {
        // If backend is unreachable during static preview, don't block the UI
        if (!cancelled) setStatus('unlocked');
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = codeInput.trim();
    if (!trimmed || isSubmitting) return;

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api-auth/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({ code: trimmed })
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.valid) {
        try {
          localStorage.setItem(INVITE_STORAGE_KEY, trimmed);
        } catch {
          // Ignore storage errors
        }
        setStatus('unlocked');
      } else {
        setErrorMsg(data?.message || 'Código de invitación inválido.');
      }
    } catch {
      setErrorMsg('No se pudo conectar con el servidor para validar el código.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (status === 'checking') {
    return (
      <div className="min-h-screen bg-[#0b0d14] text-slate-200 flex items-center justify-center">
        <div className="flex items-center gap-2 text-xs text-amber-300 font-mono">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Verificando acceso...</span>
        </div>
      </div>
    );
  }

  if (status === 'unlocked') {
    return <>{children}</>;
  }

  return (
    <div className="min-h-screen bg-[#0b0d14] text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#131622] border border-amber-500/30 rounded-2xl p-6 shadow-2xl space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-amber-500 via-amber-600 to-amber-700 flex items-center justify-center shadow-lg shadow-amber-900/40">
            <Crown className="w-6 h-6 text-slate-950" />
          </div>
          <div>
            <h1 className="font-extrabold text-lg text-slate-100">Commander Architect</h1>
            <p className="text-xs text-slate-400 flex items-center gap-1">
              <Lock className="w-3 h-3 text-amber-400" />
              Acceso privado para beta con amigos
            </p>
          </div>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">
          Ingresa el <strong>código de invitación</strong> para desbloquear el armador de mazos y el asistente Urza IA.
        </p>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="relative">
            <KeyRound className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="password"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder="Código de invitación..."
              autoFocus
              disabled={isSubmitting}
              className="w-full bg-[#0b0d14] border border-mtg-border rounded-lg pl-9 pr-3 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-500"
            />
          </div>

          {errorMsg && (
            <div className="flex items-center gap-1.5 text-xs text-rose-300 bg-rose-950/50 border border-rose-800/60 px-3 py-2 rounded-lg">
              <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting || !codeInput.trim()}
            className="w-full py-2.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-slate-950 font-bold rounded-lg text-xs flex items-center justify-center gap-2 transition disabled:opacity-50 shadow-lg shadow-amber-900/20"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Verificando...</span>
              </>
            ) : (
              <span>Ingresar</span>
            )}
          </button>
        </form>
      </div>
    </div>
  );
};

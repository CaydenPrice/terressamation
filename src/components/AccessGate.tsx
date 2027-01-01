import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { AlertCircle, KeyRound, Loader2, LockKeyhole, ShieldCheck } from 'lucide-react';
import { ApiError, api, errorMessage, setStoredAccessKey } from '../lib/api';
import { isPublicPath } from '../lib/publicPaths';
import { Logo } from './Logo';

type GateState = 'checking' | 'locked' | 'open';

/**
 * Stands in front of the studio pages. Public form, chat, sponsors, and legal
 * pages stay open. When the server has an access key configured, the studio
 * asks for it once per browser tab and keeps it in session storage.
 */
export function AccessGate({ children }: { children: ReactNode }) {
  const location = useLocation();
  const isPublicPage = isPublicPath(location.pathname);
  const [state, setState] = useState<GateState>(() => (isPublicPage ? 'open' : 'checking'));
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const check = useCallback(async () => {
    if (isPublicPage) return;
    try {
      const session = await api.session();
      setState(session.locked && !session.unlocked ? 'locked' : 'open');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setStoredAccessKey('');
        setState('locked');
        return;
      }
      if (err instanceof ApiError && err.status === 429) {
        setState('locked');
        return;
      }
      // Server offline: let the normal pages show their own error states.
      setState('open');
    }
  }, [isPublicPage]);

  useEffect(() => {
    if (isPublicPage) {
      setState('open');
      return;
    }
    setState('checking');
    void check();
  }, [check, isPublicPage]);

  useEffect(() => {
    const onLock = () => {
      setStoredAccessKey('');
      setKey('');
      setError('');
      setState('locked');
    };
    window.addEventListener('terressamation:access-key-required', onLock);
    return () => window.removeEventListener('terressamation:access-key-required', onLock);
  }, []);

  async function handleUnlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = key.trim();
    if (!value || busy) return;
    setBusy(true);
    setError('');
    try {
      const session = await api.unlock(value);
      if (session.locked && !session.unlocked) {
        setError('That access key is not correct.');
        return;
      }
      setKey('');
      setState('open');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (state === 'open') return <>{children}</>;

  if (state === 'checking') {
    return (
      <div className="gate-screen" role="status" aria-live="polite">
        <div className="gate-card gate-card--checking">
          <Logo size={36} />
          <span className="gate-checking-row">
            <Loader2 size={16} className="gate-spin" aria-hidden="true" />
            Checking studio lock…
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="gate-screen">
      <span className="gate-glow" aria-hidden="true" />
      <div className="gate-card">
        <div className="gate-brand">
          <Logo size={34} />
        </div>
        <span className="gate-icon" aria-hidden="true">
          <LockKeyhole size={22} strokeWidth={2.1} />
        </span>
        <p className="gate-eyebrow">Studio locked</p>
        <h1 className="gate-title">Enter your access key.</h1>
        <p className="gate-copy" id="gate-help">
          This Terressamation studio asks for its access key before it opens. Use the value of{' '}
          <code>TERRESSAMATION_ACCESS_KEY</code>, or the key in <code>access-key.txt</code> inside your data
          folder.
        </p>
        <form
          className="gate-form"
          aria-busy={busy}
          onSubmit={(event) => {
            void handleUnlock(event);
          }}
        >
          <label className="sr-only" htmlFor="gate-key">
            Studio access key
          </label>
          <div className="gate-input-wrap">
            <KeyRound size={17} aria-hidden="true" className="gate-input-icon" />
            <input
              id="gate-key"
              className="gate-input"
              type="password"
              value={key}
              onChange={(event) => setKey(event.target.value)}
              placeholder="Paste your access key"
              autoComplete="current-password"
              autoFocus
              spellCheck={false}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'gate-error' : 'gate-help'}
              aria-required="true"
            />
          </div>
          {error ? (
            <p className="gate-error" id="gate-error" role="alert">
              <AlertCircle size={14} aria-hidden="true" />
              {error}
            </p>
          ) : null}
          <button type="submit" className="gate-submit" disabled={busy || !key.trim()} aria-busy={busy}>
            {busy ? (
              <Loader2 size={17} className="gate-spin" aria-hidden="true" />
            ) : (
              <KeyRound size={17} aria-hidden="true" />
            )}
            {busy ? 'Unlocking…' : 'Unlock studio'}
          </button>
        </form>
        <p className="gate-foot">
          <ShieldCheck size={15} aria-hidden="true" />
          <span>No account, no cloud. One shared key protects this studio.</span>
        </p>
      </div>
    </div>
  );
}

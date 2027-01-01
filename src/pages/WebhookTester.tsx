import { useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, CheckCircle2, Play, Webhook } from 'lucide-react';
import { Logo } from '../components/Logo';
import { SkipLink } from '../components/SkipLink';
import { BROWSER_EDITION } from '../lib/edition';
import { errorMessage } from '../lib/api';
import { DEFAULT_HMAC_HEADER, hmacSha256Hex } from '../../shared/webhook-auth';

interface TesterResult {
  ok: boolean;
  status: number;
  body: string;
  executionId?: string;
}

const METHODS = ['POST', 'GET', 'PUT', 'PATCH', 'DELETE'] as const;
type TesterMethod = (typeof METHODS)[number];

export function WebhookTester() {
  const { path = '' } = useParams();
  const rawPath = path.replace(/^\/+|\/+$/g, '');
  const [method, setMethod] = useState<TesterMethod>('POST');
  const [body, setBody] = useState('{\n  "message": "Hello from the local tester"\n}');
  const [headerName, setHeaderName] = useState('X-Webhook-Token');
  const [headerToken, setHeaderToken] = useState('');
  const [extraHeaders, setExtraHeaders] = useState('');
  const [hmacSecret, setHmacSecret] = useState('');
  const [hmacHeader, setHmacHeader] = useState(DEFAULT_HMAC_HEADER);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<TesterResult | null>(null);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  useEffect(() => {
    document.title = 'Local webhook tester · Terressamation';
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || !rawPath) return;
    let parsedBody: unknown;
    if (method !== 'GET' && body.trim()) {
      try {
        parsedBody = JSON.parse(body);
      } catch {
        setResult({ ok: false, status: 0, body: 'The request body must be valid JSON.' });
        return;
      }
    }
    const requestHeaders: Record<string, string> = {};
    if (extraHeaders.trim()) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(extraHeaders);
      } catch {
        setResult({
          ok: false,
          status: 0,
          body: 'Extra headers must be valid JSON, like {"Authorization": "Basic dXNlcjpwYXNz"}.',
        });
        return;
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setResult({ ok: false, status: 0, body: 'Extra headers must be a JSON object of header names and text values.' });
        return;
      }
      for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (!key.trim()) {
          setResult({ ok: false, status: 0, body: 'Extra header names cannot be empty.' });
          return;
        }
        if (typeof value !== 'string') {
          setResult({ ok: false, status: 0, body: `Extra header "${key}" must have a text value.` });
          return;
        }
        requestHeaders[key.trim()] = value;
      }
    }
    setSending(true);
    setResult(null);
    try {
      if (!BROWSER_EDITION) {
        throw new Error('The local webhook tester runs in the browser edition. Send requests to the server URL instead.');
      }
      const { browserRequest } = await import('../lib/browser/backend');
      const encodedPath = rawPath
        .split('/')
        .map((part) => encodeURIComponent(part))
        .join('/');
      const token = headerToken.trim();
      if (token) requestHeaders[headerName.trim() || 'X-Webhook-Token'] = token;
      if (hmacSecret) {
        const rawBodyText =
          method === 'GET' || parsedBody === undefined || parsedBody === null
            ? ''
            : JSON.stringify(parsedBody);
        const signature = await hmacSha256Hex(hmacSecret, rawBodyText);
        requestHeaders[hmacHeader.trim() || DEFAULT_HMAC_HEADER] = `sha256=${signature}`;
      }
      const headers = Object.keys(requestHeaders).length > 0 ? requestHeaders : undefined;
      const data = await browserRequest(
        method,
        `/api/webhooks/${encodedPath}`,
        parsedBody,
        headers ? { headers } : undefined,
      );
      const record = (data ?? {}) as Record<string, unknown>;
      setResult({
        ok: record.ok !== false,
        status: typeof record.status === 'number' ? record.status : 200,
        body: JSON.stringify(data, null, 2),
        executionId: typeof record.executionId === 'string' ? record.executionId : undefined,
      });
    } catch (err) {
      const status =
        typeof (err as { status?: unknown })?.status === 'number' ? (err as { status: number }).status : 0;
      setResult({ ok: false, status, body: errorMessage(err) });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="webhook-tester-page">
      <SkipLink />
      <main id="main-content" tabIndex={-1} className="webhook-tester-wrap">
        <Link to="/" className="webhook-tester-back">
          <ArrowLeft size={15} aria-hidden="true" />
          Back to Studio
        </Link>

        <div className="webhook-tester-head">
          <span className="webhook-tester-icon" aria-hidden="true">
            <Webhook size={21} />
          </span>
          <div>
            <p className="eyebrow">
              <Logo size={20} markOnly />
              Terressamation
            </p>
            <h1>Local webhook tester</h1>
            <p>
              {BROWSER_EDITION
                ? 'Send a test request to a published Webhook trigger. Everything runs inside this browser and stays on this device. External webhook URLs and callers on other devices need the server edition.'
                : 'The local webhook tester is for the browser edition. On this server, send requests to the real webhook URL instead.'}
            </p>
          </div>
        </div>

        <div className="webhook-tester-card">
          <div className="webhook-tester-path">
            <span>Path</span>
            <code>/{rawPath || 'missing-path'}</code>
          </div>

          {!BROWSER_EDITION ? (
            <div className="local-banner local-banner--wide" role="note">
              <AlertCircle size={15} aria-hidden="true" />
              <span>
                Server edition webhook URL: <code>{origin}/api/webhooks/{rawPath || '<path>'}</code>. Publish a
                workflow with a Webhook trigger to accept requests there.
              </span>
            </div>
          ) : !rawPath ? (
            <div className="local-banner local-banner--wide" role="note">
              <AlertCircle size={15} aria-hidden="true" />
              <span>No webhook path was given. Open the tester from a Webhook trigger in the builder.</span>
            </div>
          ) : (
            <form
              className="webhook-tester-form"
              aria-busy={sending}
              onSubmit={(event) => void handleSubmit(event)}
              noValidate
            >
              <div className="webhook-tester-row">
                <div className="webhook-tester-field">
                  <label htmlFor="wt-method">Method</label>
                  <select
                    id="wt-method"
                    value={method}
                    onChange={(event) => setMethod(event.target.value as TesterMethod)}
                  >
                    {METHODS.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="webhook-tester-field">
                  <label htmlFor="wt-body">JSON body</label>
                  <textarea
                    id="wt-body"
                    rows={6}
                    value={body}
                    onChange={(event) => setBody(event.target.value)}
                    spellCheck={false}
                    disabled={method === 'GET'}
                  />
                </div>
              </div>

              <div className="webhook-tester-row">
                <div className="webhook-tester-field">
                  <label htmlFor="wt-header-name">Auth header</label>
                  <input
                    id="wt-header-name"
                    className="mono"
                    value={headerName}
                    onChange={(event) => setHeaderName(event.target.value)}
                    placeholder="X-Webhook-Token"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
                <div className="webhook-tester-field">
                  <label htmlFor="wt-header-token">Auth token (only if the trigger uses header auth)</label>
                  <input
                    id="wt-header-token"
                    className="mono"
                    type="password"
                    value={headerToken}
                    onChange={(event) => setHeaderToken(event.target.value)}
                    placeholder="Leave blank when auth is off"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
              </div>

              <div className="webhook-tester-row">
                <div className="webhook-tester-field">
                  <label htmlFor="wt-hmac-secret">HMAC secret for local signing (optional)</label>
                  <input
                    id="wt-hmac-secret"
                    className="mono"
                    type="password"
                    value={hmacSecret}
                    onChange={(event) => setHmacSecret(event.target.value)}
                    placeholder="Only for HMAC-signed triggers"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
                <div className="webhook-tester-field">
                  <label htmlFor="wt-hmac-header">HMAC signature header</label>
                  <input
                    id="wt-hmac-header"
                    className="mono"
                    value={hmacHeader}
                    onChange={(event) => setHmacHeader(event.target.value)}
                    placeholder={DEFAULT_HMAC_HEADER}
                    autoComplete="off"
                    spellCheck={false}
                  />
                </div>
              </div>

              <div className="webhook-tester-row">
                <div className="webhook-tester-field" style={{ gridColumn: '1 / -1' }}>
                  <label htmlFor="wt-extra-headers">
                    Extra headers (JSON, optional — use for Basic Authorization or your own signature)
                  </label>
                  <textarea
                    id="wt-extra-headers"
                    rows={3}
                    className="mono"
                    value={extraHeaders}
                    onChange={(event) => setExtraHeaders(event.target.value)}
                    placeholder={'{\n  "Authorization": "Basic dXNlcjpwYXNz"\n}'}
                    spellCheck={false}
                  />
                </div>
              </div>

              <div className="webhook-tester-actions">
                <button type="submit" className="btn btn-primary" disabled={sending} aria-busy={sending}>
                  {sending ? (
                    <>
                      <span className="spinner spinner-sm" aria-hidden="true" />
                      Sending…
                    </>
                  ) : (
                    <>
                      <Play size={15} aria-hidden="true" />
                      Send test request
                    </>
                  )}
                </button>
                <Link to="/executions">Open Runs</Link>
              </div>
            </form>
          )}

          {result && (
            <div
              className={`webhook-tester-result ${result.ok ? 'is-ok' : 'is-error'}`}
              role={result.ok ? 'status' : 'alert'}
              aria-live={result.ok ? 'polite' : 'assertive'}
              aria-atomic="true"
            >
              <div className="webhook-tester-result-head">
                {result.ok ? (
                  <CheckCircle2 size={16} aria-hidden="true" />
                ) : (
                  <AlertCircle size={16} aria-hidden="true" />
                )}
                <span>
                  {result.ok ? 'Request accepted' : 'Request failed'}
                  {result.status ? ` · HTTP ${result.status}` : ''}
                </span>
              </div>
              <pre>{result.body}</pre>
              {result.executionId && (
                <div className="webhook-tester-actions" style={{ padding: '10px 12px' }}>
                  <Link to="/executions">View this run in Runs</Link>
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      <footer className="pub-footer webhook-tester-footer">
        <span>Test tools run locally in this browser.</span>
        <nav className="pub-footer-links" aria-label="Legal and accessibility">
          <Link to="/privacy">Privacy</Link>
          <Link to="/terms">Terms</Link>
          <Link to="/cookies">Cookies</Link>
          <Link to="/accessibility">Accessibility</Link>
          <Link to="/licenses">Licenses</Link>
        </nav>
      </footer>
    </div>
  );
}

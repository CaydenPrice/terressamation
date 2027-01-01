import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, ArrowUp, MessagesSquare, RotateCcw } from 'lucide-react';
import { api, errorMessage, type PublicChat as PublicChatConfig } from '../lib/api';
import { Logo } from '../components/Logo';
import { SkipLink } from '../components/SkipLink';
import { BROWSER_EDITION } from '../lib/edition';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  failed?: boolean;
}

let counter = 0;
function nextId(): string {
  counter += 1;
  return `m${counter}-${Date.now()}`;
}

function makeSessionId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch {
    // Fall through to the simple id below.
  }
  return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function PublicChat() {
  const { path = '' } = useParams();
  const [chat, setChat] = useState<PublicChatConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [lastSent, setLastSent] = useState<string | null>(null);
  const sessionRef = useRef<string>(makeSessionId());
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    setNotFound(false);
    setChat(null);
    setMessages([]);
    setDraft('');
    setSendError(null);
    setLastSent(null);
    document.title = 'Chat · Terressamation';
    api
      .getPublicChat(path)
      .then((config) => {
        if (!active) return;
        setChat(config);
        setMessages(
          config.greeting.trim()
            ? [{ id: nextId(), role: 'assistant', content: config.greeting.trim() }]
            : [],
        );
        document.title = `${config.title || 'Chat'} · Terressamation`;
      })
      .catch((err) => {
        if (!active) return;
        const message = errorMessage(err);
        setLoadError(message);
        document.title = 'Chat not available · Terressamation';
        if (/not found|could not find|404|draft|not live/i.test(message)) setNotFound(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [path]);

  const scrollToBottom = () => {
    const scroller = scrollRef.current;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, sending]);

  useEffect(() => {
    if (!loading && chat) {
      const timer = window.setTimeout(() => inputRef.current?.focus(), 120);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [loading, chat]);

  useEffect(() => {
    const area = inputRef.current;
    if (!area) return;
    area.style.height = 'auto';
    area.style.height = `${Math.min(140, area.scrollHeight)}px`;
  }, [draft]);

  async function send(text: string) {
    const message = text.trim();
    if (!message || sending || !chat) return;
    setSendError(null);
    setLastSent(message);
    setDraft('');
    const userMessage: ChatMessage = { id: nextId(), role: 'user', content: message };
    setMessages((previous) => [...previous, userMessage]);
    setSending(true);
    try {
      const history = messages
        .filter((entry) => !entry.failed)
        .slice(-12)
        .map((entry) => ({ role: entry.role, content: entry.content }));
      const result = await api.sendPublicChat(path, {
        message,
        sessionId: sessionRef.current,
        history,
      });
      if (result.sessionId) sessionRef.current = result.sessionId;
      const reply = (result.reply ?? '').trim();
      setMessages((previous) => [
        ...previous,
        {
          id: nextId(),
          role: 'assistant',
          content: reply || 'The workflow finished without a text reply.',
        },
      ]);
    } catch (err) {
      const detail = errorMessage(err);
      setSendError(detail);
      setMessages((previous) => [
        ...previous,
        {
          id: nextId(),
          role: 'assistant',
          content: 'That message did not go through. Check the error above and try again.',
          failed: true,
        },
      ]);
    } finally {
      setSending(false);
      window.setTimeout(() => inputRef.current?.focus(), 40);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(draft);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send(draft);
    }
  }

  function retryLast() {
    if (sending || !lastSent) return;
    setMessages((previous) => {
      const copy = [...previous];
      while (copy.length > 0) {
        const last = copy[copy.length - 1];
        if (last.role === 'assistant' && last.failed) copy.pop();
        else break;
      }
      if (copy.length > 0 && copy[copy.length - 1].role === 'user' && copy[copy.length - 1].content === lastSent) {
        copy.pop();
      }
      return copy;
    });
    setSendError(null);
    void send(lastSent);
  }

  return (
    <div className="pub-page pub-chat-page">
      <SkipLink />
      <div className="pub-bg" aria-hidden="true" />
      <header className="pub-topbar">
        <Link to="/" className="pub-brand" aria-label="Terressamation home">
          <Logo />
        </Link>
        <span className="pub-made">
          <span className="pub-made-dot" aria-hidden="true" />
          {BROWSER_EDITION ? 'Local browser demo' : 'Live chat page'}
        </span>
      </header>

      <main id="main-content" tabIndex={-1} className="pub-chat-main">
        {BROWSER_EDITION ? (
          <div className="local-banner local-banner--wide" role="note">
            <AlertCircle size={15} aria-hidden="true" />
            <span>
              Local demo: this chat runs in this browser only. Messages stay on this device. A public link for
              other people needs the server edition.
            </span>
          </div>
        ) : null}
        {loading ? (
          <section className="pub-chat-shell" aria-busy="true">
            <div className="pub-chat-loading">
              <span className="skeleton pub-skel-line is-short" />
              <span className="skeleton pub-skel-title" />
              <span className="skeleton pub-skel-line" />
            </div>
            <span className="sr-only">Loading chat…</span>
          </section>
        ) : !chat ? (
          <section className="pub-card pub-missing pub-chat-missing">
            <span className="pub-missing-icon" aria-hidden="true">
              <AlertCircle size={24} />
            </span>
            <h1>{notFound ? 'This chat is not open' : 'Could not load this chat'}</h1>
            <p>
              {notFound
                ? BROWSER_EDITION
                  ? 'This local chat is not open. Check the link, or flip the workflow Live in this browser.'
                  : 'The link may be wrong, or the workflow behind it is still in draft. Ask the owner to flip it Live and share the link again.'
                : loadError ?? 'Something went wrong. Try again in a moment.'}
            </p>
            <Link to="/" className="btn btn-outline">
              <ArrowLeft size={15} aria-hidden="true" />
              Go to Terressamation
            </Link>
          </section>
        ) : (
          <section className="pub-chat-shell" aria-label={`Chat with ${chat.title || 'Terressamation workflow'}`}>
            <div className="pub-chat-head">
              <span className="pub-chat-avatar" aria-hidden="true">
                <MessagesSquare size={20} />
              </span>
              <div className="pub-chat-head-copy">
                <h1>{chat.title || 'Chat'}</h1>
                <p>
                  <span className="pub-online-dot" aria-hidden="true" />
                  {chat.workflowName}
                </p>
              </div>
            </div>

            <div
              className="pub-chat-list"
              ref={scrollRef}
              role="log"
              aria-live="polite"
              aria-relevant="additions text"
              aria-label="Messages"
              tabIndex={0}
            >
              {messages.length === 0 && (
                <div className="pub-chat-empty">
                  <span aria-hidden="true">
                    <MessagesSquare size={22} />
                  </span>
                  <p>Send a message to start the conversation.</p>
                </div>
              )}
              {messages.map((message) => (
                <div
                  key={message.id}
                  className={`pub-bubble-row is-${message.role}${message.failed ? ' is-failed' : ''}`}
                >
                  {message.role === 'assistant' && (
                    <span className="pub-bubble-avatar" aria-hidden="true">
                      <MessagesSquare size={14} />
                    </span>
                  )}
                  <div className={`pub-bubble is-${message.role}${message.failed ? ' is-failed' : ''}`}>
                    <p>{message.content}</p>
                    <span className="sr-only">{message.role === 'user' ? 'You said:' : 'Reply:'}</span>
                  </div>
                </div>
              ))}
              {sending && (
                <div className="pub-bubble-row is-assistant">
                  <span className="pub-bubble-avatar" aria-hidden="true">
                    <MessagesSquare size={14} />
                  </span>
                  <div className="pub-bubble is-assistant pub-typing" role="status" aria-label="The workflow is typing">
                    <span />
                    <span />
                    <span />
                  </div>
                </div>
              )}
            </div>

            {sendError && (
              <div className="pub-chat-error" role="alert">
                <AlertCircle size={15} aria-hidden="true" />
                <span>{sendError}</span>
                {lastSent && (
                  <button
                    type="button"
                    className="pub-chat-retry"
                    onClick={retryLast}
                    disabled={sending}
                  >
                    <RotateCcw size={13} aria-hidden="true" />
                    Try again
                  </button>
                )}
              </div>
            )}

            <form className="pub-chat-form" aria-busy={sending} onSubmit={handleSubmit}>
              <label className="sr-only" htmlFor="pub-chat-input">
                Type your message
              </label>
              <textarea
                id="pub-chat-input"
                ref={inputRef}
                className="pub-chat-input"
                rows={1}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={chat.placeholder || 'Type a message…'}
                maxLength={4000}
                disabled={sending}
                aria-describedby="pub-chat-hint"
              />
              <button
                type="submit"
                className="pub-chat-send"
                disabled={sending || !draft.trim()}
                aria-label="Send message"
                aria-busy={sending}
                title="Send message"
              >
                {sending ? <span className="spinner spinner-sm" aria-hidden="true" /> : <ArrowUp size={18} aria-hidden="true" />}
              </button>
            </form>
            <p className="pub-chat-hint" id="pub-chat-hint">
              Press Enter to send, Shift + Enter for a new line. Replies come from an automation, so check
              important facts.
            </p>
          </section>
        )}
      </main>

      <footer className="pub-footer">
        <span>Built with Terressamation — free, self-hosted automations.</span>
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

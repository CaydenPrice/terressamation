import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, CheckCircle2, Send } from 'lucide-react';
import type { FormFieldDef } from '../../shared/types';
import { api, errorMessage, type PublicForm as PublicFormConfig } from '../lib/api';
import { Logo } from '../components/Logo';
import { SkipLink } from '../components/SkipLink';
import { BROWSER_EDITION } from '../lib/edition';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Values = Record<string, string | boolean>;

function initialValues(fields: FormFieldDef[]): Values {
  const values: Values = {};
  for (const field of fields) {
    values[field.name] = field.type === 'checkbox' ? false : '';
  }
  return values;
}

export function PublicForm() {
  const { path = '' } = useParams();
  const [form, setForm] = useState<PublicFormConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [values, setValues] = useState<Values>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<{ message: string } | null>(null);
  const doneHeadingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (done) doneHeadingRef.current?.focus({ preventScroll: true });
  }, [done]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    setNotFound(false);
    setForm(null);
    setDone(null);
    document.title = 'Form · Terressamation';
    api
      .getPublicForm(path)
      .then((config) => {
        if (!active) return;
        setForm(config);
        setValues(initialValues(config.fields));
        setErrors({});
        setSubmitError(null);
        document.title = `${config.title} · Terressamation`;
      })
      .catch((err) => {
        if (!active) return;
        const message = errorMessage(err);
        setLoadError(message);
        document.title = 'Form not available · Terressamation';
        if (/not found|could not find|404|draft|not live/i.test(message)) setNotFound(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [path]);

  const fields = form?.fields ?? [];
  const hasFields = fields.length > 0;

  const validate = useMemo(
    () => (): Record<string, string> => {
      const next: Record<string, string> = {};
      for (const field of fields) {
        const raw = values[field.name];
        const label = field.label || field.name;
        if (field.type === 'checkbox') {
          if (field.required && raw !== true) next[field.name] = 'Please tick this box to continue.';
          continue;
        }
        const text = typeof raw === 'string' ? raw.trim() : '';
        if (field.required && !text) {
          next[field.name] = 'This field is required.';
          continue;
        }
        if (!text) continue;
        if (field.type === 'email' && !EMAIL_RE.test(text)) {
          next[field.name] = 'Enter a valid email address, like name@example.com.';
        }
        if (field.type === 'number' && !Number.isFinite(Number(text))) {
          next[field.name] = 'Enter a number.';
        }
      }
      return next;
    },
    [fields, values],
  );

  async function handleSubmit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (submitting || !form) return;
    setSubmitError(null);
    const nextErrors = validate();
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      const first = fields.find((field) => nextErrors[field.name]);
      if (first) document.getElementById(`pf-${first.name}`)?.focus();
      return;
    }
    const payload: Record<string, unknown> = {};
    for (const field of fields) {
      const raw = values[field.name];
      if (field.type === 'checkbox') {
        payload[field.name] = raw === true;
      } else if (field.type === 'number') {
        const text = typeof raw === 'string' ? raw.trim() : '';
        payload[field.name] = text ? Number(text) : '';
      } else {
        payload[field.name] = typeof raw === 'string' ? raw.trim() : '';
      }
    }
    setSubmitting(true);
    try {
      const result = await api.submitPublicForm(path, payload);
      setDone({ message: result.message?.trim() || form.successMessage || 'Thanks — your response was sent.' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setSubmitError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  function resetForAnother() {
    if (!form) return;
    setValues(initialValues(form.fields));
    setErrors({});
    setSubmitError(null);
    setDone(null);
    const firstField = form.fields[0];
    if (firstField) {
      window.setTimeout(() => document.getElementById(`pf-${firstField.name}`)?.focus(), 40);
    }
  }

  return (
    <div className="pub-page">
      <SkipLink />
      <div className="pub-bg" aria-hidden="true" />
      <header className="pub-topbar">
        <Link to="/" className="pub-brand" aria-label="Terressamation home">
          <Logo />
        </Link>
        <span className="pub-made">
          <span className="pub-made-dot" aria-hidden="true" />
          {BROWSER_EDITION ? 'Local browser demo' : 'Hosted by Terressamation'}
        </span>
      </header>

      <main id="main-content" tabIndex={-1} className="pub-main">
        {BROWSER_EDITION ? (
          <div className="local-banner" role="note">
            <AlertCircle size={15} aria-hidden="true" />
            <span>
              Local demo: this form runs in this browser only. Responses stay on this device. A public link
              for other people needs the server edition.
            </span>
          </div>
        ) : null}
        {loading ? (
          <section className="pub-card" aria-busy="true">
            <div className="pub-skeleton">
              <span className="skeleton pub-skel-title" />
              <span className="skeleton pub-skel-line" />
              <span className="skeleton pub-skel-line is-short" />
              <span className="skeleton pub-skel-input" />
              <span className="skeleton pub-skel-input" />
              <span className="skeleton pub-skel-button" />
            </div>
            <span className="sr-only">Loading form…</span>
          </section>
        ) : !form ? (
          <section className="pub-card pub-missing">
            <span className="pub-missing-icon" aria-hidden="true">
              <AlertCircle size={24} />
            </span>
            <h1>{notFound ? 'This form is not open' : 'Could not load this form'}</h1>
            <p>
              {notFound
                ? BROWSER_EDITION
                  ? 'This local form is not open. Check the link, or flip the workflow Live in this browser.'
                  : 'The link may be wrong, or the workflow behind it is still in draft. Ask the owner to flip it Live and share the link again.'
                : loadError ?? 'Something went wrong. Try again in a moment.'}
            </p>
            <Link to="/" className="btn btn-outline">
              <ArrowLeft size={15} aria-hidden="true" />
              Go to Terressamation
            </Link>
          </section>
        ) : done ? (
          <section className="pub-card pub-success" role="status" aria-live="polite">
            <span className="pub-success-icon" aria-hidden="true">
              <CheckCircle2 size={30} />
            </span>
            <p className="pub-eyebrow">Response received</p>
            <h1 ref={doneHeadingRef} tabIndex={-1}>
              {done.message}
            </h1>
            <p className="pub-success-sub">
              Your answer went to <strong>{form.workflowName}</strong>.
            </p>
            {hasFields && (
              <button type="button" className="btn btn-outline pub-again" onClick={resetForAnother}>
                Send another response
              </button>
            )}
          </section>
        ) : (
          <section className="pub-card pub-form-card">
            <div className="pub-form-head">
              <p className="pub-eyebrow">{form.workflowName}</p>
              <h1>{form.title || 'Share your details'}</h1>
              {form.description && <p className="pub-desc">{form.description}</p>}
            </div>

            {hasFields ? (
              <form
                className="pub-form"
                aria-busy={submitting}
                onSubmit={(event) => void handleSubmit(event)}
                noValidate
              >
                {fields.map((field) => {
                  const id = `pf-${field.name}`;
                  const errorId = `${id}-error`;
                  const label = field.label || field.name;
                  const fieldError = errors[field.name];
                  const type = field.type ?? 'text';
                  const value = values[field.name];
                  const common = {
                    id,
                    name: field.name,
                    'aria-invalid': fieldError ? true : undefined,
                    'aria-describedby': fieldError ? errorId : undefined,
                    'aria-required': field.required ? true : undefined,
                    className: `pub-input${fieldError ? ' has-error' : ''}`,
                  };
                  return (
                    <div className={`pub-field${type === 'checkbox' ? ' is-checkbox' : ''}`} key={field.name}>
                      {type === 'checkbox' ? (
                        <>
                          <label className="pub-check" htmlFor={id}>
                            <input
                              id={id}
                              name={field.name}
                              type="checkbox"
                              checked={value === true}
                              aria-invalid={fieldError ? true : undefined}
                              aria-describedby={fieldError ? errorId : undefined}
                              aria-required={field.required ? true : undefined}
                              required={field.required}
                              onChange={(event) =>
                                setValues((previous) => ({ ...previous, [field.name]: event.target.checked }))
                              }
                            />
                            <span className="pub-check-box" aria-hidden="true" />
                            <span>
                              {label}
                              {field.required && (
                                <span className="pub-required" aria-hidden="true">
                                  {' '}
                                  *
                                </span>
                              )}
                            </span>
                          </label>
                        </>
                      ) : (
                        <>
                          <label className="pub-label" htmlFor={id}>
                            {label}
                            {field.required ? (
                              <span className="pub-required" aria-hidden="true">
                                {' '}
                                *
                              </span>
                            ) : (
                              <span className="pub-optional"> optional</span>
                            )}
                          </label>
                          {type === 'textarea' ? (
                            <textarea
                              {...common}
                              rows={5}
                              value={typeof value === 'string' ? value : ''}
                              placeholder={field.placeholder}
                              required={field.required}
                              onChange={(event) =>
                                setValues((previous) => ({ ...previous, [field.name]: event.target.value }))
                              }
                            />
                          ) : type === 'select' ? (
                            <select
                              {...common}
                              value={typeof value === 'string' ? value : ''}
                              required={field.required}
                              onChange={(event) =>
                                setValues((previous) => ({ ...previous, [field.name]: event.target.value }))
                              }
                            >
                              <option value="">Choose one…</option>
                              {(field.options ?? []).map((option) => (
                                <option key={option} value={option}>
                                  {option}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              {...common}
                              type={type === 'number' ? 'number' : type === 'email' ? 'email' : 'text'}
                              value={typeof value === 'string' ? value : ''}
                              placeholder={field.placeholder}
                              required={field.required}
                              autoComplete={
                                type === 'email' ? 'email' : field.name.toLowerCase().includes('name') ? 'name' : 'off'
                              }
                              onChange={(event) =>
                                setValues((previous) => ({ ...previous, [field.name]: event.target.value }))
                              }
                            />
                          )}
                        </>
                      )}
                      {fieldError && (
                        <p className="pub-field-error" id={errorId} role="alert">
                          <AlertCircle size={14} aria-hidden="true" />
                          {fieldError}
                        </p>
                      )}
                    </div>
                  );
                })}

                {submitError && (
                  <div className="form-error" role="alert">
                    <AlertCircle size={16} aria-hidden="true" />
                    <span>{submitError}</span>
                  </div>
                )}

                <button type="submit" className="btn btn-primary pub-submit" disabled={submitting} aria-busy={submitting}>
                  {submitting ? (
                    <>
                      <span className="spinner spinner-sm" aria-hidden="true" />
                      Sending…
                    </>
                  ) : (
                    <>
                      <Send size={16} aria-hidden="true" />
                      {form.submitLabel || 'Send'}
                    </>
                  )}
                </button>
                <p className="pub-privacy">Your answer goes only to the team that shared this form.</p>
              </form>
            ) : (
              <div className="pub-form">
                <p className="pub-desc">
                  This workflow is connected to a form page but has no fields yet. Press the button to send an
                  empty response, or ask the owner to add fields.
                </p>
                {submitError && (
                  <div className="form-error" role="alert">
                    <AlertCircle size={16} aria-hidden="true" />
                    <span>{submitError}</span>
                  </div>
                )}
                <button
                  type="button"
                  className="btn btn-primary pub-submit"
                  disabled={submitting}
                  onClick={() => void handleSubmit()}
                >
                  {submitting ? 'Sending…' : form.submitLabel || 'Send'}
                </button>
              </div>
            )}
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

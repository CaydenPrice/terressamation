import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { prettyJson } from '../../lib/workflow';

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy path (for insecure contexts or denied permission).
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-9999px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

interface CopyButtonProps {
  text: string;
  label?: string;
  title?: string;
  compact?: boolean;
  tone?: 'light' | 'dark';
}

export function CopyButton({
  text,
  label = 'Copy',
  title,
  compact = false,
  tone = 'light',
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  async function handleCopy() {
    const ok = await copyText(text);
    if (!ok) return;
    setCopied(true);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1700);
  }

  const accessibleLabel = title ?? (copied ? 'Copied' : label);
  return (
    <button
      type="button"
      className={`insp-copy insp-copy--${tone}${compact ? ' is-compact' : ''}${copied ? ' is-copied' : ''}`}
      onClick={handleCopy}
      aria-label={accessibleLabel}
      title={accessibleLabel}
    >
      {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
      {!compact && <span aria-live="polite">{copied ? 'Copied' : label}</span>}
    </button>
  );
}

interface JsonViewProps {
  value?: unknown;
  /** Raw text (for logs). When set, value is ignored. */
  text?: string;
  showCopy?: boolean;
  copyLabel?: string;
  maxHeight?: number;
  emptyText?: string;
}

export function JsonView({
  value,
  text,
  showCopy = true,
  copyLabel = 'Copy',
  maxHeight = 270,
  emptyText = 'Nothing to show yet.',
}: JsonViewProps) {
  const display = text !== undefined ? text : prettyJson(value);
  if (!display || display === 'undefined') {
    return <div className="json-empty">{emptyText}</div>;
  }
  return (
    <div className="json-view">
      {showCopy && (
        <div className="json-view-tools">
          <CopyButton text={display} label={copyLabel} tone="dark" />
        </div>
      )}
      <pre className="json-view-pre" style={{ maxHeight }} tabIndex={0}>
        {display}
      </pre>
    </div>
  );
}

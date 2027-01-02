import type { Workflow } from '../../shared/types';

export type PublicTriggerKind = 'forms' | 'chats' | 'webhooks';

export interface TriggerPublicPaths {
  /** Public form paths from non-disabled form triggers. */
  forms: string[];
  /** Public chat paths from non-disabled chat triggers. */
  chats: string[];
  /** Webhook paths from non-disabled webhook triggers. */
  webhooks: string[];
}

export interface RunDetailUrlOptions {
  /** True for the static browser edition, which uses hash routes. */
  browserEdition?: boolean;
  /** Origin such as https://example.test. Defaults to empty. */
  origin?: string;
  /** Current pathname for the browser edition (for example /terressamation/). */
  pathname?: string;
  /** Current query string, preserved in the browser edition share URL. */
  search?: string;
}

/** Trim whitespace and leading or trailing slashes from a public trigger path. */
export function normalizePublicPath(value: unknown): string {
  return String(value ?? '')
    .trim()
    .replace(/^\/+|\/+$/g, '');
}

/**
 * Collect public trigger paths for a workflow. Disabled and revoked triggers
 * are skipped, and duplicate paths are removed within each trigger kind.
 */
export function triggerPublicPaths(workflow: Pick<Workflow, 'nodes'> | null | undefined): TriggerPublicPaths {
  const result: TriggerPublicPaths = { forms: [], chats: [], webhooks: [] };
  if (!workflow || !Array.isArray(workflow.nodes)) return result;
  for (const node of workflow.nodes) {
    if (!node || node.disabled) continue;
    if (node.config?.revoked === true) continue;
    const path = normalizePublicPath(node.config?.path);
    if (!path) continue;
    if (node.type === 'trigger.form') {
      if (!result.forms.includes(path)) result.forms.push(path);
    } else if (node.type === 'trigger.chat') {
      if (!result.chats.includes(path)) result.chats.push(path);
    } else if (node.type === 'trigger.webhook') {
      if (!result.webhooks.includes(path)) result.webhooks.push(path);
    }
  }
  return result;
}

/** Route path used with React Router Links, for example /forms/feedback-intake. */
export function publicTriggerRoute(kind: PublicTriggerKind, path: string): string {
  const clean = normalizePublicPath(path);
  const base = kind === 'chats' ? 'chat' : kind;
  if (!clean) return `/${base}`;
  return `/${base}/${encodeURIComponent(clean)}`;
}

/** Absolute browser or server URL for a public trigger path. */
export function publicTriggerUrl(
  kind: PublicTriggerKind,
  path: string,
  browserEdition = false,
  origin = '',
  pathname = '/',
): string {
  const route = publicTriggerRoute(kind, path);
  const cleanOrigin = origin.replace(/\/+$/, '');
  return browserEdition ? `${cleanOrigin}${pathname}#${route}` : `${cleanOrigin}${route}`;
}

/** Route path for a run detail page, used by React Router navigate(). */
export function runDetailPath(id: string): string {
  return `/executions/${encodeURIComponent(id)}`;
}

/**
 * Build a shareable run URL. Browser edition links keep the static page base
 * and put the run in the hash route; server edition links use /executions/<id>.
 */
export function runDetailUrl(id: string, options: RunDetailUrlOptions = {}): string {
  const cleanOrigin = (options.origin ?? '').replace(/\/+$/, '');
  const encoded = encodeURIComponent(id);
  if (options.browserEdition) {
    const pathname = options.pathname ?? '/';
    const search = options.search ?? '';
    const base = `${cleanOrigin}${pathname}${search}`.replace(/#.*$/, '');
    return `${base}#/executions/${encoded}`;
  }
  return `${cleanOrigin}/executions/${encoded}`;
}

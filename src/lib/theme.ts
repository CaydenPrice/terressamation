/**
 * Theme preference helpers for the warm-paper light theme and its dark counterpart.
 * Defaults to light so the warm paper look stays the default.
 */

export type Theme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'terressamation.theme';

export const THEME_COLORS: Record<Theme, string> = {
  light: '#f4f0e7',
  dark: '#171411',
};

type ReadStorage = Pick<Storage, 'getItem'>;
type WriteStorage = Pick<Storage, 'setItem'>;

export function parseTheme(value: unknown): Theme {
  return value === 'dark' ? 'dark' : 'light';
}

function defaultStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // Local storage can be blocked in private windows or sandboxed frames.
  }
  return null;
}

/** Read the saved theme. Falls back to light when storage is unavailable or invalid. */
export function loadTheme(storage?: ReadStorage | null): Theme {
  const target = storage === undefined ? defaultStorage() : storage;
  if (!target) return 'light';
  try {
    return parseTheme(target.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'light';
  }
}

/** Save the theme. Storage failures are ignored so the toggle still works for this visit. */
export function saveTheme(theme: Theme, storage?: WriteStorage | null): void {
  const target = storage === undefined ? defaultStorage() : storage;
  if (!target) return;
  try {
    target.setItem(THEME_STORAGE_KEY, parseTheme(theme));
  } catch {
    // Ignore quota or privacy-mode errors.
  }
}

export interface ThemeDocument {
  documentElement?: {
    dataset?: Record<string, string | undefined>;
    style?: { colorScheme?: string };
    setAttribute?: (name: string, value: string) => void;
  } | null;
  querySelector?: (selector: string) => { setAttribute?: (name: string, value: string) => void } | null;
}

/** Apply the theme to the document root and keep the browser toolbar color in sync. */
export function applyTheme(theme: Theme, doc?: ThemeDocument | null): Theme {
  const next = parseTheme(theme);
  const target =
    doc === undefined ? ((typeof document !== 'undefined' ? document : null) as ThemeDocument | null) : doc;
  if (!target) return next;
  const root = target.documentElement;
  if (root) {
    if (root.dataset) root.dataset.theme = next;
    root.setAttribute?.('data-theme', next);
    if (root.style) root.style.colorScheme = next;
  }
  try {
    const meta = target.querySelector?.('meta[name="theme-color"]');
    meta?.setAttribute?.('content', THEME_COLORS[next]);
  } catch {
    // A missing meta tag must never block the toggle.
  }
  return next;
}

export function toggleTheme(current: Theme): Theme {
  return parseTheme(current) === 'dark' ? 'light' : 'dark';
}

/** Load and apply the saved theme. Safe when called before React renders. */
export function initTheme(): Theme {
  const theme = loadTheme();
  return applyTheme(theme);
}

/** Save and apply a theme in one step. */
export function setTheme(theme: Theme): Theme {
  const next = parseTheme(theme);
  saveTheme(next);
  return applyTheme(next);
}

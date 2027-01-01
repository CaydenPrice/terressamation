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

// ---------------------------------------------------------------------------
// Accessibility themes: built-in light/dark presets plus any number of saved
// custom themes. A custom theme sets the font, text color, and background
// across the whole site.
// ---------------------------------------------------------------------------

export type PresetThemeId = 'light' | 'dark';

export interface CustomTheme {
  id: string;
  name: string;
  font: string;
  textColor: string;
  backgroundColor: string;
  createdAt: string;
}

export interface Appearance {
  preset: 'light' | 'dark' | 'custom';
  activeCustomThemeId?: string;
  customThemes: CustomTheme[];
}

export interface PresetTheme {
  id: string;
  name: string;
  description: string;
}

export const PRESET_THEMES: PresetTheme[] = [
  { id: 'light', name: 'Light', description: 'Warm paper light theme' },
  { id: 'dark', name: 'Dark', description: 'Dark counterpart' },
];

export const APPEARANCE_STORAGE_KEY = 'terressamation.appearance';
export const CUSTOM_THEME_STORAGE_KEY = 'terressamation.customThemes';
export const ACCESSIBILITY_STORAGE_KEY = 'terressamation.accessibility';
export const CUSTOM_THEMES_STORAGE_KEY = CUSTOM_THEME_STORAGE_KEY;
export const ACCESSIBILITY_THEMES_STORAGE_KEY = ACCESSIBILITY_STORAGE_KEY;

const CUSTOM_STYLE_PROPS = [
  '--paper',
  '--paper-deep',
  '--canvas',
  '--surface',
  '--surface-raised',
  '--surface-dim',
  '--ink',
  '--ink-soft',
  '--muted',
  '--faint',
  '--line',
  '--line-strong',
  '--ink-wash',
  '--font-sans',
  '--font-serif',
  '--font-mono',
];

function normalizeHexColor(value: unknown, fallback: string): string {
  const text = String(value ?? '').trim();
  if (/^#[0-9a-fA-F]{3}$/.test(text)) {
    return '#' + text.slice(1).split('').map((c) => c + c).join('');
  }
  if (/^#[0-9a-fA-F]{6}$/.test(text)) return text.toLowerCase();
  return fallback;
}

export function sanitizeCssValue(value: unknown): string {
  const text = String(value ?? '').trim();
  if (!text) return '';
  if (!/^[A-Za-z0-9 #,.'"()/%+-]+$/.test(text)) return '';
  if (/[<>]/.test(text)) return '';
  return text;
}

export function normalizeColor(value: unknown, fallback = '#f4f0e7'): string {
  return normalizeHexColor(value, fallback);
}

export function sanitizeFont(value: unknown, fallback = 'inherit'): string {
  const text = sanitizeCssValue(value);
  if (!text) return fallback;
  if (/url|expression|javascript|import/i.test(text)) return fallback;
  return text;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const value = normalizeHexColor(hex, '#000000').slice(1);
  return {
    r: parseInt(value.slice(0, 2), 16),
    g: parseInt(value.slice(2, 4), 16),
    b: parseInt(value.slice(4, 6), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return '#' + [clamp(r), clamp(g), clamp(b)].map((n) => n.toString(16).padStart(2, '0')).join('');
}

function mixHex(a: string, b: string, amount: number): string {
  const left = hexToRgb(a);
  const right = hexToRgb(b);
  const t = Math.max(0, Math.min(1, amount));
  return rgbToHex(
    left.r + (right.r - left.r) * t,
    left.g + (right.g - left.g) * t,
    left.b + (right.b - left.b) * t,
  );
}

function lighten(hex: string, amount: number): string {
  return mixHex(hex, '#ffffff', amount);
}

function darken(hex: string, amount: number): string {
  return mixHex(hex, '#000000', amount);
}

export function colorLuminance(hex: string): number {
  const value = normalizeHexColor(hex, '#000000').slice(1);
  const channels = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255);
  const linear = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

export function isDarkColor(hex: string): boolean {
  return colorLuminance(hex) < 0.45;
}

export function deriveThemeTokens(backgroundColor: unknown, textColor: unknown): Record<string, string> {
  const bg = normalizeColor(backgroundColor, '#f4f0e7');
  const ink = normalizeColor(textColor, '#181914');
  return {
    '--paper': bg,
    '--paper-deep': darken(bg, 0.06),
    '--canvas': mixHex(bg, ink, 0.02),
    '--surface': lighten(bg, 0.04),
    '--surface-raised': lighten(bg, 0.08),
    '--surface-dim': mixHex(bg, lighten(bg, 0.04), 0.5),
    '--ink': ink,
    '--ink-soft': mixHex(ink, bg, 0.35),
    '--muted': mixHex(ink, bg, 0.55),
    '--faint': mixHex(ink, bg, 0.65),
    '--line': mixHex(bg, ink, 0.18),
    '--line-strong': mixHex(bg, ink, 0.28),
    '--ink-wash': mixHex(bg, ink, 0.1),
  };
}

function normalizeCustomTheme(value: unknown): CustomTheme | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const id = typeof record.id === 'string' && record.id.trim() ? record.id.trim() : `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const name = String(record.name ?? 'Custom theme').trim().slice(0, 60) || 'Custom theme';
  return {
    id,
    name,
    font: sanitizeFont(record.font, 'inherit'),
    textColor: normalizeColor(record.textColor ?? record.text_color ?? record.color, '#181914'),
    backgroundColor: normalizeColor(record.backgroundColor ?? record.background_color ?? record.background, '#f4f0e7'),
    createdAt: typeof record.createdAt === 'string' ? record.createdAt : new Date().toISOString(),
  };
}

function normalizeAppearance(value: unknown): Appearance {
  const record = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const preset = record.preset === 'dark' || record.preset === 'custom' ? record.preset : 'light';
  let customThemes: CustomTheme[] = [];
  if (Array.isArray(record.customThemes)) customThemes = record.customThemes.map(normalizeCustomTheme).filter(Boolean) as CustomTheme[];
  else if (Array.isArray(record.themes)) customThemes = record.themes.map(normalizeCustomTheme).filter(Boolean) as CustomTheme[];
  else if (Array.isArray(record.custom_themes)) customThemes = record.custom_themes.map(normalizeCustomTheme).filter(Boolean) as CustomTheme[];
  let activeCustomThemeId = typeof record.activeCustomThemeId === 'string' ? record.activeCustomThemeId : (typeof record.active_custom_theme_id === 'string' ? record.active_custom_theme_id : undefined);
  if (preset === 'custom' && !customThemes.some((theme) => theme.id === activeCustomThemeId)) {
    activeCustomThemeId = customThemes[customThemes.length - 1]?.id;
  }
  return { preset, activeCustomThemeId, customThemes };
}

function appearanceStorageKeys(): string[] {
  return [APPEARANCE_STORAGE_KEY, CUSTOM_THEME_STORAGE_KEY, ACCESSIBILITY_STORAGE_KEY, ACCESSIBILITY_THEMES_STORAGE_KEY, CUSTOM_THEMES_STORAGE_KEY];
}

function readAppearanceRaw(storage: ReadStorage): string | null {
  for (const key of appearanceStorageKeys()) {
    try {
      const raw = storage.getItem(key);
      if (raw) return raw;
    } catch {
      // Ignore blocked storage.
    }
  }
  return null;
}

export function loadAppearance(storage?: ReadStorage | null): Appearance {
  const target = storage === undefined ? defaultStorage() : storage;
  if (!target) return { preset: 'light', customThemes: [] };
  try {
    const raw = readAppearanceRaw(target);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return normalizeAppearance({ preset: 'light', customThemes: parsed });
      return normalizeAppearance(parsed);
    }
    const legacy = target.getItem(THEME_STORAGE_KEY);
    if (legacy === 'dark') return { preset: 'dark', customThemes: [] };
  } catch {
    // Ignore malformed saved data.
  }
  return { preset: 'light', customThemes: [] };
}

export function saveAppearance(appearance: Appearance, storage?: WriteStorage | null): Appearance {
  const target = storage === undefined ? defaultStorage() : storage;
  const next = normalizeAppearance(appearance);
  if (target) {
    const json = JSON.stringify(next);
    for (const key of appearanceStorageKeys()) {
      try {
        target.setItem(key, json);
      } catch {
        // Ignore quota or privacy-mode errors.
      }
    }
    try {
      target.setItem(THEME_STORAGE_KEY, next.preset === 'dark' ? 'dark' : 'light');
    } catch {
      // Ignore storage failures.
    }
  }
  return next;
}

export function applyAppearance(appearance: Appearance, doc?: ThemeDocument | null): Appearance {
  const next = normalizeAppearance(appearance);
  const target = doc === undefined ? ((typeof document !== 'undefined' ? document : null) as ThemeDocument | null) : doc;
  const activeCustom = next.customThemes.find((theme) => theme.id === next.activeCustomThemeId) ?? (next.preset === 'custom' ? next.customThemes[next.customThemes.length - 1] : undefined);
  const theme: Theme = next.preset === 'dark' ? 'dark' : next.preset === 'custom' && activeCustom ? (isDarkColor(activeCustom.backgroundColor) ? 'dark' : 'light') : 'light';
  applyTheme(theme, target);

  const root = target?.documentElement;
  if (root?.style) {
    for (const name of CUSTOM_STYLE_PROPS) {
      try {
        (root.style as any).removeProperty(name);
      } catch {
        // Some test doubles do not implement removeProperty.
      }
    }
    try {
      if ((root.style as any).fontFamily !== undefined) (root.style as any).fontFamily = '';
    } catch {
      // Ignore.
    }

    if (next.preset === 'custom' && activeCustom) {
      const tokens = deriveThemeTokens(activeCustom.backgroundColor, activeCustom.textColor);
      for (const [name, value] of Object.entries(tokens)) {
        try {
          (root.style as any).setProperty(name, value);
        } catch {
          // Ignore.
        }
      }
      const font = sanitizeFont(activeCustom.font, 'inherit');
      for (const name of ['--font-sans', '--font-serif', '--font-mono']) {
        try {
          (root.style as any).setProperty(name, font);
        } catch {
          // Ignore.
        }
      }
      try {
        (root.style as any).fontFamily = font;
      } catch {
        // Ignore.
      }
    }
  }
  return next;
}

export function setAppearance(appearance: Appearance, storage?: WriteStorage | null): Appearance {
  const next = normalizeAppearance(appearance);
  saveAppearance(next, storage === undefined ? undefined : storage);
  return applyAppearance(next);
}

export function initAppearance(): Appearance {
  return applyAppearance(loadAppearance());
}

export function createCustomTheme(input: { name?: unknown; font?: unknown; textColor?: unknown; text_color?: unknown; color?: unknown; backgroundColor?: unknown; background_color?: unknown; background?: unknown } = {}): CustomTheme {
  return {
    id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: String(input.name ?? 'Custom theme').trim().slice(0, 60) || 'Custom theme',
    font: sanitizeFont(input.font, 'inherit'),
    textColor: normalizeColor(input.textColor ?? input.text_color ?? input.color, '#181914'),
    backgroundColor: normalizeColor(input.backgroundColor ?? input.background_color ?? input.background, '#f4f0e7'),
    createdAt: new Date().toISOString(),
  };
}

export function loadCustomThemes(storage?: ReadStorage | null): CustomTheme[] {
  return loadAppearance(storage as any).customThemes;
}

export function saveCustomThemes(themes: unknown, storage?: WriteStorage | null): CustomTheme[] {
  const appearance = loadAppearance(storage as any);
  appearance.customThemes = Array.isArray(themes) ? themes.map(normalizeCustomTheme).filter(Boolean) as CustomTheme[] : [];
  saveAppearance(appearance, storage as any);
  return appearance.customThemes;
}

export function addCustomTheme(input: Parameters<typeof createCustomTheme>[0], storage?: WriteStorage | null): CustomTheme {
  const appearance = loadAppearance(storage as any);
  const theme = createCustomTheme(input);
  appearance.customThemes = [...appearance.customThemes, theme];
  appearance.preset = 'custom';
  appearance.activeCustomThemeId = theme.id;
  saveAppearance(appearance, storage as any);
  applyAppearance(appearance);
  return theme;
}

export function deleteCustomTheme(id: string, storage?: WriteStorage | null): Appearance {
  const appearance = loadAppearance(storage as any);
  appearance.customThemes = appearance.customThemes.filter((theme) => theme.id !== id);
  if (appearance.activeCustomThemeId === id) {
    appearance.activeCustomThemeId = undefined;
    appearance.preset = 'light';
  }
  saveAppearance(appearance, storage as any);
  applyAppearance(appearance);
  return appearance;
}

export function applyCustomTheme(theme: unknown, doc?: ThemeDocument | null): Appearance {
  const normalized = normalizeCustomTheme(theme);
  if (!normalized) return loadAppearance();
  return applyAppearance({ preset: 'custom', activeCustomThemeId: normalized.id, customThemes: [normalized] }, doc);
}

export function applyPresetTheme(preset: unknown, doc?: ThemeDocument | null): Appearance {
  const nextPreset = preset === 'dark' ? 'dark' : 'light';
  return applyAppearance({ preset: nextPreset, customThemes: loadAppearance().customThemes }, doc);
}

export function applyAccessibilityTheme(...args: [Appearance, ThemeDocument | null | undefined] | [Appearance]): Appearance {
  return applyAppearance(args[0], args[1]);
}

export const loadAccessibilitySettings = loadAppearance;
export const saveAccessibilitySettings = saveAppearance;
export const initAccessibilityTheme = initAppearance;

export function getAccessibilityThemes(storage?: ReadStorage | null): Array<{ id: string; name: string; kind: 'preset' | 'custom' }> {
  const appearance = loadAppearance(storage as any);
  return [
    ...PRESET_THEMES.map((theme) => ({ id: theme.id, name: theme.name, kind: 'preset' as const })),
    ...appearance.customThemes.map((theme) => ({ id: theme.id, name: theme.name, kind: 'custom' as const })),
  ];
}

export function removeCustomStyles(doc?: ThemeDocument | null): void {
  const target = doc === undefined ? ((typeof document !== 'undefined' ? document : null) as ThemeDocument | null) : doc;
  const root = target?.documentElement;
  if (!root?.style) return;
  for (const name of CUSTOM_STYLE_PROPS) {
    try {
      (root.style as any).removeProperty(name);
    } catch {
      // Ignore.
    }
  }
  try {
    (root.style as any).fontFamily = '';
  } catch {
    // Ignore.
  }
}

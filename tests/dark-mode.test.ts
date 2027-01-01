import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  THEME_COLORS,
  THEME_STORAGE_KEY,
  applyTheme,
  initTheme,
  loadTheme,
  parseTheme,
  saveTheme,
  setTheme,
  toggleTheme,
  type ThemeDocument,
} from '../src/lib/theme';

function read(file: string): string {
  return fs.readFileSync(file, 'utf8');
}

function luminance(hex: string): number {
  const value = hex.replace('#', '');
  const channels = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255);
  const linear = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function darkTokens(): Record<string, string> {
  const css = read('src/styles/tokens.css');
  const match = /html\[data-theme=['"]dark['"]\]\s*\{([^}]*)\}/.exec(css);
  if (!match) throw new Error('Missing dark token block in tokens.css');
  const tokens: Record<string, string> = {};
  for (const m of match[1].matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\b/g)) {
    tokens[m[1]] = m[2];
  }
  return tokens;
}

function fakeDocument() {
  const attrs: Record<string, Record<string, string>> = {};
  const metaAttrs: Record<string, string> = {};
  const root = {
    dataset: {} as Record<string, string | undefined>,
    style: {} as { colorScheme?: string },
    setAttribute(name: string, value: string) {
      attrs[name] = { ...(attrs[name] ?? {}), value };
      if (name === 'data-theme') this.dataset.theme = value;
    },
  };
  const doc: ThemeDocument = {
    documentElement: root,
    querySelector: (selector: string) =>
      selector.includes('theme-color')
        ? {
            setAttribute(name: string, value: string) {
              metaAttrs[name] = value;
            },
          }
        : null,
  };
  return { doc, root, metaAttrs };
}

describe('theme helpers', () => {
  it('defaults to the warm paper light theme and only accepts dark explicitly', () => {
    expect(parseTheme('dark')).toBe('dark');
    expect(parseTheme('light')).toBe('light');
    expect(parseTheme('DARK')).toBe('light');
    expect(parseTheme('')).toBe('light');
    expect(parseTheme(null)).toBe('light');
    expect(parseTheme(undefined)).toBe('light');
    expect(parseTheme(1)).toBe('light');
    expect(THEME_STORAGE_KEY).toBe('terressamation.theme');
    expect(THEME_COLORS.light).toBe('#f4f0e7');
  });

  it('loads and saves safely with storage, including storage failures', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    };
    expect(loadTheme(storage)).toBe('light');
    saveTheme('dark', storage);
    expect(store.get(THEME_STORAGE_KEY)).toBe('dark');
    expect(loadTheme(storage)).toBe('dark');
    saveTheme('light', storage);
    expect(loadTheme(storage)).toBe('light');
    // Junk saved values never turn on the dark theme.
    store.set(THEME_STORAGE_KEY, 'sepia');
    expect(loadTheme(storage)).toBe('light');

    const throwing = {
      getItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadTheme(throwing)).toBe('light');
    expect(() =>
      saveTheme('dark', {
        setItem: () => {
          throw new Error('quota');
        },
      }),
    ).not.toThrow();
    expect(loadTheme(null)).toBe('light');
    expect(() => saveTheme('dark', null)).not.toThrow();
  });

  it('applies the theme to the document root and theme-color meta tag', () => {
    const { doc, root, metaAttrs } = fakeDocument();
    expect(applyTheme('dark', doc)).toBe('dark');
    expect(root.dataset.theme).toBe('dark');
    expect(root.style.colorScheme).toBe('dark');
    expect(metaAttrs.content).toBe(THEME_COLORS.dark);
    expect(applyTheme('light', doc)).toBe('light');
    expect(root.dataset.theme).toBe('light');
    expect(root.style.colorScheme).toBe('light');
    expect(metaAttrs.content).toBe(THEME_COLORS.light);
    // Bad input falls back to light.
    expect(applyTheme('neon' as never, doc)).toBe('light');
    expect(root.dataset.theme).toBe('light');
    // Missing document or meta must not throw.
    expect(applyTheme('dark', null)).toBe('dark');
    expect(applyTheme('dark', { documentElement: null })).toBe('dark');
    expect(applyTheme('dark', {})).toBe('dark');
  });

  it('toggles, initTheme, and setTheme work without a browser document', () => {
    expect(toggleTheme('light')).toBe('dark');
    expect(toggleTheme('dark')).toBe('light');
    expect(toggleTheme('nonsense' as never)).toBe('dark');
    expect(initTheme()).toBe('light');
    expect(setTheme('light')).toBe('light');
  });
});

describe('dark theme tokens and contrast', () => {
  const dark = darkTokens();

  it('defines all core and semantic dark tokens', () => {
    for (const name of [
      'paper',
      'paper-deep',
      'canvas',
      'surface',
      'surface-raised',
      'surface-dim',
      'ink',
      'ink-soft',
      'muted',
      'faint',
      'line',
      'line-strong',
      'ink-wash',
      'lime',
      'lime-strong',
      'lime-soft',
      'lime-ink',
      'coral',
      'coral-soft',
      'coral-ink',
      'iris',
      'iris-soft',
      'iris-ink',
      'teal',
      'teal-soft',
      'teal-ink',
      'amber',
      'amber-soft',
      'amber-ink',
      'rose',
      'rose-soft',
      'rose-ink',
      'cyan',
      'cyan-soft',
      'cyan-ink',
      'success',
      'success-soft',
      'danger',
      'danger-soft',
      'danger-ink',
      'warning',
      'warning-soft',
      'warning-ink',
    ]) {
      expect(dark[name], `--${name}`).toMatch(/^#[0-9a-fA-F]{6}$/);
    }
  });

  it('keeps light tokens first so the default warm paper palette is unchanged', () => {
    const css = read('src/styles/tokens.css');
    const rootBlock = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rootBlock).toMatch(/--paper:\s*#f4f0e7/);
    expect(rootBlock).toMatch(/--ink:\s*#181914/);
    expect(css.indexOf(':root')).toBeLessThan(css.indexOf("html[data-theme='dark']"));
  });

  it('meets AA contrast for body text, muted text, and small labels on every dark surface', () => {
    for (const surface of ['paper', 'paper-deep', 'surface', 'surface-raised', 'surface-dim', 'ink-wash']) {
      expect(contrast(dark.ink, dark[surface]), `ink on ${surface}`).toBeGreaterThanOrEqual(7);
      expect(contrast(dark['ink-soft'], dark[surface]), `ink-soft on ${surface}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(dark.muted, dark[surface]), `muted on ${surface}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(dark.faint, dark[surface]), `faint on ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('meets AA contrast for accent text and UI labels on dark backgrounds', () => {
    for (const accent of ['coral', 'iris', 'teal', 'amber', 'rose', 'cyan', 'success', 'danger', 'warning', 'lime']) {
      for (const bg of ['paper', 'surface', 'surface-raised']) {
        expect(contrast(dark[accent], dark[bg]), `${accent} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('meets AA contrast for soft badges, icons, and primary buttons', () => {
    for (const name of ['coral', 'iris', 'teal', 'amber', 'rose', 'cyan']) {
      expect(contrast(dark[`${name}-ink`], dark[`${name}-soft`]), `${name}-ink on ${name}-soft`).toBeGreaterThanOrEqual(
        4.5,
      );
    }
    expect(contrast(dark.success, dark['success-soft'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark.danger, dark['danger-soft'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark['danger-ink'], dark['danger-soft'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark.warning, dark['warning-soft'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark['warning-ink'], dark['warning-soft'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark['amber-ink'], dark['amber-soft'])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(dark['lime-ink'], dark.lime)).toBeGreaterThanOrEqual(7);
    expect(contrast(dark.lime, dark['lime-soft'])).toBeGreaterThanOrEqual(4.5);
    // Inverted dark button and danger button on dark surfaces.
    expect(contrast(dark.ink, dark['paper-deep'])).toBeGreaterThanOrEqual(7);
    expect(contrast('#2b0c08', dark.danger)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps focus rings and hard-coded dark surfaces readable', () => {
    for (const bg of ['paper', 'surface', 'surface-raised', 'surface-dim']) {
      expect(contrast(dark.ink, dark[bg]), `focus ring on ${bg}`).toBeGreaterThanOrEqual(3);
    }
    expect(contrast('#fbf8f1', '#342e26')).toBeGreaterThanOrEqual(7);
    expect(contrast('#fbf8f1', '#0f0d0b')).toBeGreaterThanOrEqual(7);
    expect(contrast(dark.lime, '#342e26')).toBeGreaterThanOrEqual(7);
    expect(contrast(dark.lime, '#0f0d0b')).toBeGreaterThanOrEqual(7);
    expect(contrast('#f7f0e4', '#171411')).toBeGreaterThanOrEqual(7);
  });
});

describe('dark styling coverage and wiring', () => {
  const darkCss = read('src/styles/dark.css');
  const tokens = read('src/styles/tokens.css');

  it('ships dark overrides for every major surface', () => {
    const selectors = [
      '.card',
      '.chip-lime',
      '.input',
      '.sidebar',
      '.sidebar-theme',
      '.btn-dark',
      '.btn-danger',
      '.code-block',
      '.prompt-panel',
      '.promise-card',
      '.free-band h2',
      '.modal-panel',
      '.toast-error',
      '.canvas-shell',
      '.flow-node.flow-note',
      '.node-palette',
      '.insp-switch',
      '.insp-code-wrap',
      '.run-head',
      '.run-orbit',
      '.lint-panel',
      '.vd-chip.is-added',
      '.ie-preview-code',
      '.pub-page',
      '.pub-card',
      '.pub-input',
      '.wh-page',
      '.tc-badge.is-pass',
      '.tc-result',
      '.expr-pill',
      '.dv-json-pre',
      '.ws-callout--warn',
      '.dev-console-status.is-ok',
      '.docs-chip.is-active',
      '.legal-callout',
      '.sponsors-cta',
      '.json-view',
      '.tpl-visual',
    ];
    for (const selector of selectors) {
      expect(darkCss, `missing dark rule for ${selector}`).toContain(`html[data-theme='dark'] ${selector}`);
    }
  });

  it('does not invert pages or auto-switch away from the default light theme', () => {
    expect(darkCss).not.toContain('filter: invert');
    expect(darkCss).not.toContain('prefers-color-scheme');
    expect(tokens).not.toContain('prefers-color-scheme');
    expect(tokens).toContain("html[data-theme='dark']");
    expect(darkCss).toContain('color-scheme: dark');
  });

  it('loads the override sheet last and applies the saved theme before render', () => {
    const main = read('src/main.tsx');
    expect(main).toContain("import './styles/dark.css'");
    expect(main).toContain('initTheme()');
    expect(main.indexOf("import './styles/dark.css'")).toBeGreaterThan(main.indexOf("import './styles/tokens.css'"));
    expect(main.indexOf("import './styles/dark.css'")).toBeGreaterThan(main.indexOf("import './styles/base.css'"));
    expect(main.indexOf("import './styles/dark.css'")).toBeGreaterThan(main.indexOf("import App from './App'"));
    expect(main.indexOf('initTheme()')).toBeGreaterThan(main.indexOf("import './styles/dark.css'"));
    expect(main.indexOf('initTheme()')).toBeLessThan(main.indexOf('createRoot('));
  });

  it('offers an accessible theme toggle in the sidebar', () => {
    const sidebar = read('src/components/Sidebar.tsx');
    expect(sidebar).toContain("from 'lucide-react'");
    expect(sidebar).toContain('Moon');
    expect(sidebar).toContain('Sun');
    expect(sidebar).toContain('className="sidebar-theme"');
    expect(sidebar).toContain("'Switch to dark theme'");
    expect(sidebar).toContain("'Switch to light theme'");
    expect(sidebar).toContain('aria-pressed={theme === \'dark\'}');
    expect(sidebar).toContain('{theme === \'dark\' ? \'Light theme\' : \'Dark theme\'}');
    expect(sidebar).toContain('handleThemeToggle');
    expect(sidebar).toContain('toggleTheme(theme)');
    expect(sidebar).toContain('saveTheme(next)');
    expect(sidebar).toContain('applyTheme(next)');
    expect(sidebar).toContain('THEME_STORAGE_KEY');
    expect(sidebar).toContain("addEventListener('storage'");
    const pagesCss = read('src/styles/pages.css');
    expect(pagesCss).toContain('.sidebar-theme');
    expect(pagesCss).toContain('.sidebar-theme:hover');
  });

  it('declares browser color-scheme and theme-color metadata', () => {
    const html = read('index.html');
    expect(html).toContain('name="color-scheme" content="light dark"');
    expect(html).toContain('name="theme-color"');
    // No inline script or style introduced for theming (CSP stays strict).
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)/);
    expect(html).not.toContain('<style');
  });

  it('documents the dark theme and removes it from the planned roadmap', () => {
    expect(read('docs/FEATURES.md')).toContain('| Dark theme | S |');
    expect(read('docs/USAGE.md')).toContain('Dark theme');
    expect(read('docs/ROADMAP.md')).toContain('Dark theme');
    expect(read('docs/ROADMAP.md')).not.toContain('Dark mode and reduced-motion audit');
  });
});

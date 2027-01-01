import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function read(file: string): string {
  return fs.readFileSync(file, 'utf8');
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function luminance(hex: string): number {
  const value = hex.replace('#', '');
  const channels = [0, 2, 4].map((i) => parseInt(value.slice(i, i + 2), 16) / 255);
  const linear = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(foreground: string, background: string): number {
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function token(name: string): string {
  const css = read('src/styles/tokens.css');
  const match = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
  if (!match) throw new Error(`Missing token --${name}`);
  return match[1];
}

describe('accessibility foundations', () => {
  it('sets the page language and responsive viewport in index.html', () => {
    const html = read('index.html');
    expect(html).toMatch(/<html lang="en">/);
    expect(html).toMatch(/name="viewport"[^>]*width=device-width/);
  });

  it('has a working skip link and one main landmark per shell or public page', () => {
    const skip = read('src/components/SkipLink.tsx');
    expect(skip).toContain('href="#main-content"');
    expect(skip).toContain('preventDefault');
    expect(skip).toContain('Skip to main content');

    const shell = read('src/components/AppShell.tsx');
    expect(shell).toContain("import { SkipLink } from './SkipLink'");
    expect(shell).toContain('<SkipLink />');
    expect(shell).toContain('id="main-content"');
    expect(shell).toContain('tabIndex={-1}');

    for (const file of ['src/pages/PublicForm.tsx', 'src/pages/PublicChat.tsx', 'src/pages/WebhookTester.tsx']) {
      const source = read(file);
      expect(source, file).toContain('<SkipLink />');
      expect(source, file).toContain('id="main-content"');
      expect((source.match(/<main\b/g) ?? []).length, `${file} should have one main landmark`).toBe(1);
    }
  });

  it('announces route changes and sets unique page titles', () => {
    const shell = read('src/components/AppShell.tsx');
    expect(shell).toContain('export function pageTitleForPath');
    for (const route of ['/sponsors', '/privacy', '/terms', '/accessibility', '/cookies', '/licenses', '/documentation']) {
      expect(shell).toContain(`'${route}'`);
    }
    // Route focus + announcements live at router level so they persist across
    // page remounts.
    const app = read('src/App.tsx');
    expect(app).toContain('document.title = title');
    expect(app).toContain('role="status"');
    expect(app).toContain('aria-live="polite"');
    expect(app).toContain("getElementById('main-content')?.focus");
    expect(app).toMatch(/window\.scrollTo\(\{ top: 0/);
  });

  it('keeps primary navigation state and the Sponsors tab accessible', () => {
    const sidebar = read('src/components/Sidebar.tsx');
    expect(sidebar).toContain("label: 'Sponsors'");
    expect(sidebar).toContain("to: '/sponsors'");
    expect(sidebar).toContain("aria-current={isActive ? 'page' : undefined}");
    expect(sidebar).toContain('aria-label="Legal and accessibility"');
    expect(sidebar).toContain("aria-current={location.pathname === '/accessibility' ? 'page' : undefined}");

    const shell = read('src/components/AppShell.tsx');
    expect(shell).toContain('aria-expanded={mobileOpen}');
    expect(shell).toContain('aria-controls="app-sidebar"');
    expect(shell).toMatch(/event\.key === 'Escape'/);
  });

  it('gives dialogs, notifications, and the access gate proper semantics', () => {
    const modal = read('src/components/Modal.tsx');
    expect(modal).toContain('role="dialog"');
    expect(modal).toContain('aria-modal="true"');
    expect(modal).toContain('aria-labelledby={title ? titleId : undefined}');
    expect(modal).toContain("aria-label={title ? undefined : 'Dialog'}");
    expect(modal).toMatch(/event\.key === 'Escape'/);
    expect(modal).toContain('previousFocus');

    const toaster = read('src/components/Toaster.tsx');
    expect(toaster).toContain('aria-live="polite"');
    expect(toaster).toContain('role="region"');
    expect(toaster).toContain('aria-label="Notifications"');

    const gate = read('src/components/AccessGate.tsx');
    expect(gate).toContain('htmlFor="gate-key"');
    expect(gate).toContain('aria-invalid={Boolean(error)}');
    expect(gate).toContain("aria-describedby={error ? 'gate-error' : 'gate-help'}");
    expect(gate).toContain('aria-busy={busy}');
    expect(gate).toContain('role="alert"');
  });

  it('labels public form, chat, and webhook tester controls and announces results', () => {
    const form = read('src/pages/PublicForm.tsx');
    expect(form).toContain('htmlFor={id}');
    expect(form).toContain("'aria-required'");
    expect(form).toContain('aria-invalid');
    expect(form).toContain('role="alert"');
    expect(form).toContain('doneHeadingRef');
    expect(form).toContain("aria-busy={submitting}");

    const chat = read('src/pages/PublicChat.tsx');
    expect(chat).toContain('role="log"');
    expect(chat).toContain('aria-live="polite"');
    expect(chat).toContain('aria-label="Messages"');
    expect(chat).toContain('aria-describedby="pub-chat-hint"');
    expect(chat).toContain('aria-busy={sending}');
    expect(chat).toContain('role="alert"');

    const tester = read('src/pages/WebhookTester.tsx');
    for (const id of ['wt-method', 'wt-body', 'wt-header-name', 'wt-header-token']) {
      expect(tester).toContain(`htmlFor="${id}"`);
      expect(tester).toContain(`id="${id}"`);
    }
    expect(tester).toContain('aria-live={result.ok ? \'polite\' : \'assertive\'}');
    expect(tester).toContain('aria-atomic="true"');
    expect(tester).toContain('aria-busy={sending}');
  });

  it('ships focus, motion, high-contrast, and skip-link styles', () => {
    const a11y = read('src/styles/a11y.css');
    expect(a11y).toContain('.skip-link');
    expect(a11y).toContain('.skip-link:focus');
    expect(a11y).toContain(':focus-visible');
    expect(a11y).toContain('forced-colors: active');
    expect(a11y).toContain('pointer: coarse');
    expect(a11y).toContain('#main-content:focus');

    const base = read('src/styles/base.css');
    expect(base).toContain('prefers-reduced-motion: reduce');
    expect(base).toContain('clip-path: inset(50%)');
    expect(base).toContain('scroll-behavior: auto !important');
  });

  it('does not use positive tabindex anywhere in the app source', () => {
    for (const file of walk('src')) {
      const source = read(file);
      expect(source, file).not.toMatch(/tabIndex=\{["']?[1-9]/);
      expect(source, file).not.toMatch(/tabindex=["']?[1-9]/i);
    }
  });

  it('gives images in pages alternative text', () => {
    for (const file of walk('src/pages')) {
      const source = read(file);
      for (const match of source.matchAll(/<img\b[^>]*>/g)) {
        expect(match[0], file).toMatch(/\balt=/);
      }
    }
  });

  it('meets AA contrast for main text, muted text on main surfaces, and primary buttons', () => {
    expect(contrast(token('ink'), token('paper'))).toBeGreaterThanOrEqual(7);
    expect(contrast(token('ink-soft'), token('paper'))).toBeGreaterThanOrEqual(7);
    expect(contrast(token('muted'), token('paper'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('muted'), token('surface'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('ink-soft'), token('paper-deep'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(token('lime-ink'), token('lime'))).toBeGreaterThanOrEqual(7);
  });
});

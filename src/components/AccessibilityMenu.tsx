import { useEffect, useRef, useState } from 'react';
import { Accessibility, Moon, Palette, Sun, Trash2 } from 'lucide-react';
import {
  APPEARANCE_STORAGE_KEY,
  type Appearance,
  type CustomTheme,
  addCustomTheme,
  applyAppearance,
  applyPresetTheme,
  createCustomTheme,
  deleteCustomTheme,
  getAccessibilityThemes,
  loadAppearance,
  saveAppearance,
} from '../lib/theme';
import '../styles/accessibility-menu.css';

const FONT_CHOICES = [
  'inherit',
  'Instrument Sans, ui-sans-serif, system-ui, sans-serif',
  'Instrument Serif, Georgia, serif',
  'JetBrains Mono, ui-monospace, monospace',
  'system-ui, -apple-system, sans-serif',
  'Georgia, Times New Roman, serif',
];

export function AccessibilityMenu() {
  const [open, setOpen] = useState(false);
  const [appearance, setAppearance] = useState<Appearance>(() => loadAppearance());
  const [draftName, setDraftName] = useState('Custom theme');
  const [draftFont, setDraftFont] = useState('inherit');
  const [draftTextColor, setDraftTextColor] = useState('#181914');
  const [draftBackgroundColor, setDraftBackgroundColor] = useState('#f4f0e7');
  const panelRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    applyAppearance(appearance);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const onMouseDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target)) return;
      if (buttonRef.current?.contains(target)) return;
      setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [open]);

  const refresh = () => setAppearance(loadAppearance());

  const handlePreset = (preset: 'light' | 'dark') => {
    const next = applyPresetTheme(preset);
    saveAppearance(next);
    setAppearance(next);
  };

  const handleApplyCustom = () => {
    const theme = createCustomTheme({
      name: draftName,
      font: draftFont,
      textColor: draftTextColor,
      backgroundColor: draftBackgroundColor,
    });
    applyAppearance({ preset: 'custom', activeCustomThemeId: theme.id, customThemes: [...appearance.customThemes, theme] });
  };

  const handleSaveCustom = () => {
    const theme = addCustomTheme({
      name: draftName,
      font: draftFont,
      textColor: draftTextColor,
      backgroundColor: draftBackgroundColor,
    });
    const next = loadAppearance();
    setAppearance(next);
  };

  const handleSelectCustom = (id: string) => {
    const next: Appearance = { ...appearance, preset: 'custom', activeCustomThemeId: id };
    saveAppearance(next);
    setAppearance(next);
    applyAppearance(next);
  };

  const handleDeleteCustom = (id: string) => {
    deleteCustomTheme(id);
    refresh();
  };

  const themes = getAccessibilityThemes();

  return (
    <div className="accessibility-menu theme-menu accessibility-panel theme-selector theme-switcher">
      <button
        ref={buttonRef}
        type="button"
        className="accessibility-menu-button"
        aria-label="Accessibility menu"
        aria-expanded={open}
        aria-controls="accessibility-menu-panel"
        onClick={() => setOpen((value) => !value)}
      >
        <Accessibility size={18} aria-hidden="true" />
        <span>Accessibility</span>
      </button>

      {open && (
        <div
          ref={panelRef}
          id="accessibility-menu-panel"
          className="accessibility-menu-panel"
          role="dialog"
          aria-label="Accessibility menu"
        >
          <div className="accessibility-menu-head">
            <Palette size={16} aria-hidden="true" />
            <strong>Themes and display</strong>
            <button
              type="button"
              className="accessibility-menu-close"
              aria-label="Close accessibility menu"
              onClick={() => setOpen(false)}
            >
              ×
            </button>
          </div>

          <section className="accessibility-menu-section">
            <h3>Preset themes</h3>
            <div className="accessibility-preset-list">
              <button type="button" className="accessibility-preset" onClick={() => handlePreset('light')}>
                <Sun size={15} aria-hidden="true" /> Light
              </button>
              <button type="button" className="accessibility-preset" onClick={() => handlePreset('dark')}>
                <Moon size={15} aria-hidden="true" /> Dark
              </button>
            </div>
          </section>

          <section className="accessibility-menu-section">
            <h3>Saved custom themes</h3>
            {appearance.customThemes.length === 0 ? (
              <p className="accessibility-empty">No custom themes saved yet.</p>
            ) : (
              <div className="accessibility-saved-themes">
                <select
                  aria-label="Saved custom themes"
                  value={appearance.activeCustomThemeId ?? ''}
                  onChange={(event) => handleSelectCustom(event.target.value)}
                >
                  {appearance.customThemes.map((theme: CustomTheme) => (
                    <option key={theme.id} value={theme.id}>
                      {theme.name}
                    </option>
                  ))}
                </select>
                <ul className="accessibility-theme-list">
                  {appearance.customThemes.map((theme: CustomTheme) => (
                    <li key={theme.id}>
                      <button type="button" onClick={() => handleSelectCustom(theme.id)}>
                        {theme.name}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${theme.name}`}
                        onClick={() => handleDeleteCustom(theme.id)}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <section className="accessibility-menu-section">
            <h3>Custom theme</h3>
            <label htmlFor="accessibility-theme-name">Theme name</label>
            <input
              id="accessibility-theme-name"
              type="text"
              value={draftName}
              onChange={(event) => setDraftName(event.target.value)}
            />

            <label htmlFor="accessibility-custom-font">Custom font</label>
            <select
              id="accessibility-custom-font-select"
              value={FONT_CHOICES.includes(draftFont) ? draftFont : 'inherit'}
              onChange={(event) => setDraftFont(event.target.value)}
            >
              {FONT_CHOICES.map((font) => (
                <option key={font} value={font}>
                  {font === 'inherit' ? 'Default font' : font.split(',')[0]}
                </option>
              ))}
            </select>
            <input
              id="accessibility-custom-font"
              type="text"
              placeholder="Or type a font family"
              value={draftFont}
              onChange={(event) => setDraftFont(event.target.value)}
            />

            <label htmlFor="accessibility-text-color">Text color</label>
            <input
              id="accessibility-text-color"
              type="color"
              value={draftTextColor}
              onChange={(event) => setDraftTextColor(event.target.value)}
            />

            <label htmlFor="accessibility-background-color">Background color</label>
            <input
              id="accessibility-background-color"
              type="color"
              value={draftBackgroundColor}
              onChange={(event) => setDraftBackgroundColor(event.target.value)}
            />

            <div className="accessibility-custom-actions">
              <button type="button" onClick={handleApplyCustom}>
                Apply custom theme
              </button>
              <button type="button" onClick={handleSaveCustom}>
                Save custom theme
              </button>
            </div>
          </section>

          <p className="accessibility-storage-note">
            Saved in this browser under {APPEARANCE_STORAGE_KEY}. Other people cannot see your themes.
          </p>
        </div>
      )}
    </div>
  );
}

export default AccessibilityMenu;

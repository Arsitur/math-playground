import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFS, parsePrefs, THEME_PRESETS } from '../../../src/lib/theme/prefs.svelte';

describe('preferences parsing and presets', () => {
  it('returns safe defaults on empty or corrupt JSON', () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('{broken')).toEqual(DEFAULT_PREFS);
  });

  it('preserves valid custom colors and strips invalid values', () => {
    const out = parsePrefs(
      JSON.stringify({
        themeMode: 'paper',
        canvasGrid: 'grid',
        defaultFont: 'hand',
        defaultNoteSize: 26,
        toolbarIdleMs: 2500,
        accent: '#12ab34',
        paper: 'not-a-color',
        palette: { blue: '#0055ff', red: 'bad' }
      })
    );
    expect(out.themeMode).toBe('paper');
    expect(out.canvasGrid).toBe('grid');
    expect(out.defaultFont).toBe('hand');
    expect(out.defaultNoteSize).toBe(26);
    expect(out.toolbarIdleMs).toBe(2500);
    expect(out.accent).toBe('#12ab34');
    expect(out.paper).toBeNull();
    expect(out.palette).toEqual({ blue: '#0055ff' });
  });

  it('ships valid hex presets', () => {
    expect(THEME_PRESETS.length).toBeGreaterThanOrEqual(4);
    for (const preset of THEME_PRESETS) {
      expect(preset.paper).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(preset.accent).toMatch(/^#[0-9a-fA-F]{6}$/);
    }
  });
});

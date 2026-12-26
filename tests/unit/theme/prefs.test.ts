import { describe, expect, it } from 'vitest';
import { COLORS } from '../../../src/lib/board/types';
import { DEFAULT_PREFS, parsePrefs, THEME_PRESETS } from '../../../src/lib/theme/prefs.svelte';

describe('preferences parsing and presets', () => {
  it('returns safe defaults on empty or corrupt JSON', () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('{broken')).toEqual(DEFAULT_PREFS);
    expect(DEFAULT_PREFS.toolbarColorCount).toBe(5);
    expect(DEFAULT_PREFS.showToolbarColors).toBe(true);
    expect(DEFAULT_PREFS.colorOrder.length).toBe(COLORS.length);
  });

  it('preserves valid custom colors, clamps counts, and normalizes color order', () => {
    const out = parsePrefs(
      JSON.stringify({
        themeMode: 'paper',
        canvasGrid: 'grid',
        defaultFont: 'hand',
        defaultNoteSize: 26,
        toolbarIdleMs: 2500,
        toolbarColorCount: 99,
        showToolbarColors: false,
        colorOrder: ['red', 'purple', 'red', 'invalid'],
        hiddenTools: ['tool.hand', 'tool.hand', 123],
        diskSyncDelayMs: 5000,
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
    expect(out.toolbarColorCount).toBe(10);
    expect(out.showToolbarColors).toBe(false);
    expect(out.colorOrder.slice(0, 2)).toEqual(['red', 'purple']);
    expect(out.colorOrder.length).toBe(COLORS.length);
    expect(out.hiddenTools).toEqual(['tool.hand']);
    expect(out.diskSyncDelayMs).toBe(5000);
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

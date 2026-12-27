import { describe, expect, it } from 'vitest';
import { COLORS } from '../../../src/lib/board/types';
import {
  DEFAULT_HOLD_SHAPES,
  DEFAULT_PREFS,
  parsePrefs,
  prefs,
  THEME_PRESETS
} from '../../../src/lib/theme/prefs.svelte';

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

  it('sanitizes hold-to-shape settings and custom shortcuts', () => {
    expect(DEFAULT_PREFS.holdToShape).toBe(true);
    expect(DEFAULT_PREFS.holdShapes).toEqual(DEFAULT_HOLD_SHAPES);
    expect(DEFAULT_PREFS.shortcuts).toEqual({});

    const parsed = parsePrefs(
      JSON.stringify({
        holdToShape: false,
        holdShapes: { wave: false, line: 'yes', bogus: false },
        shortcuts: { 'tool.pen': '  Shift+P ', '': 'x', bad: 42 }
      })
    );
    expect(parsed.holdToShape).toBe(false);
    expect(parsed.holdShapes.wave).toBe(false);
    expect(parsed.holdShapes.line).toBe(true);
    expect(parsed.holdShapes.circle).toBe(true);
    expect(parsed.shortcuts).toEqual({ 'tool.pen': 'shift+p' });
  });

  it('updates hold shapes and shortcut helpers', () => {
    prefs.resetAll();
    const initialWave = prefs.holdShapes.wave;
    prefs.toggleHoldShape('wave');
    expect(prefs.holdShapes.wave).toBe(!initialWave);
    prefs.setShortcut('tool.pen', '  Alt+P ');
    expect(prefs.shortcuts['tool.pen']).toBe('alt+p');
    prefs.setShortcut('tool.eraser', 'x');
    prefs.resetShortcut('tool.pen');
    expect(prefs.shortcuts['tool.pen']).toBeUndefined();
    expect(prefs.shortcuts['tool.eraser']).toBe('x');
    prefs.resetAllShortcuts();
    expect(prefs.shortcuts).toEqual({});
    prefs.resetAll();
  });
});

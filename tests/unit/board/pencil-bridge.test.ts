import { describe, expect, it, vi } from 'vitest';
import {
  handlePencilDoubleTap,
  initPencilBridge,
  resolveSqueezeSlots,
  selectSqueezeSlotByAngle
} from '../../../src/lib/board/pencil-bridge';
import { BoardStore } from '../../../src/lib/board/store.svelte';
import { prefs } from '../../../src/lib/theme/prefs.svelte';

describe('pencil-bridge', () => {
  it('toggles pen -> eraser -> pen on double-tap', () => {
    const store = new BoardStore();
    store.tool = 'pen';

    expect(handlePencilDoubleTap(store)).toBe('eraser');
    expect(store.tool).toBe('eraser');

    expect(handlePencilDoubleTap(store)).toBe('pen');
    expect(store.tool).toBe('pen');
  });

  it('toggles marker -> eraser -> marker on double-tap', () => {
    const store = new BoardStore();
    store.tool = 'marker';

    expect(handlePencilDoubleTap(store)).toBe('eraser');
    expect(store.tool).toBe('eraser');

    expect(handlePencilDoubleTap(store)).toBe('marker');
    expect(store.tool).toBe('marker');
  });

  it('switches non-drawing tools like select to pen on double-tap', () => {
    const store = new BoardStore();
    store.tool = 'select';

    expect(handlePencilDoubleTap(store)).toBe('pen');
    expect(store.tool).toBe('pen');
  });

  it('resolves default Squeeze color slots respecting colorOrder and minimum 5 slots', () => {
    const prevOrder = [...prefs.colorOrder];
    const prevCount = prefs.toolbarColorCount;
    try {
      prefs.colorOrder = ['blue', 'red', 'green', 'orange', 'purple', 'teal', 'ink', 'yellow', 'pink'];
      prefs.toolbarColorCount = 3;

      const slots = resolveSqueezeSlots('colors');
      expect(slots.map((s) => s.id)).toEqual(['blue', 'red', 'green', 'orange', 'purple']);
      expect(slots.every((s) => s.kind === 'color')).toBe(true);

      prefs.toolbarColorCount = 6;
      const expanded = resolveSqueezeSlots();
      expect(expanded.map((s) => s.id)).toEqual(['blue', 'red', 'green', 'orange', 'purple', 'teal']);
    } finally {
      prefs.colorOrder = prevOrder;
      prefs.toolbarColorCount = prevCount;
    }
  });

  it('resolves Squeeze tool slots', () => {
    const slots = resolveSqueezeSlots('tools');
    expect(slots.map((s) => s.id)).toEqual(['pen', 'marker', 'eraser', 'lasso', 'select']);
    expect(slots.every((s) => s.kind === 'tool')).toBe(true);
  });

  it('maps positive, negative, wrap-around, and degenerate angles to radial sectors', () => {
    expect(selectSqueezeSlotByAngle(0, 4)).toBe(0);
    expect(selectSqueezeSlotByAngle(Math.PI / 2, 4)).toBe(1);
    expect(selectSqueezeSlotByAngle(Math.PI, 4)).toBe(2);
    expect(selectSqueezeSlotByAngle((3 * Math.PI) / 2, 4)).toBe(3);

    // Negative angles wrap backward
    expect(selectSqueezeSlotByAngle(-0.01, 4)).toBe(3);
    expect(selectSqueezeSlotByAngle(-Math.PI / 2, 4)).toBe(3);

    // Multi-turn wrap-around
    expect(selectSqueezeSlotByAngle(Math.PI * 2 + Math.PI / 2, 4)).toBe(1);
    expect(selectSqueezeSlotByAngle(Math.PI * 4, 5)).toBe(0);

    // Edge cases
    expect(selectSqueezeSlotByAngle(Math.PI, 0)).toBe(0);
    expect(selectSqueezeSlotByAngle(Math.PI, -3)).toBe(0);
    expect(selectSqueezeSlotByAngle(Number.NaN, 5)).toBe(0);
  });

  it('is a safe no-op in non-Tauri environments', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const stop = initPencilBridge();
      expect(typeof stop).toBe('function');
      expect(() => stop()).not.toThrow();
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });
});

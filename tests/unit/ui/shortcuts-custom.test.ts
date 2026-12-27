import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { board } from '../../../src/lib/board/current.svelte';
import { DEFAULT_COLOR_ORDER, prefs } from '../../../src/lib/theme/prefs.svelte';
import '../../../src/lib/ui/actions';
import {
  commandFor,
  defaultKeysOf,
  effectiveKeysOf,
  findCommand,
  keyComboFromEvent,
  keysOf
} from '../../../src/lib/ui/commands';
import type { KeyPress } from '../../../src/lib/ui/keys';

const press = (overrides: Partial<KeyPress> & Pick<KeyPress, 'key' | 'code'>): KeyPress => ({
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...overrides
});

describe('custom shortcuts, pen Q default, and color hotkeys', () => {
  beforeEach(() => {
    prefs.resetAll();
    board.pen.color = 'ink';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    prefs.resetAll();
  });

  it('uses Q as the default primary key for Pen while keeping P as an alias', () => {
    expect(defaultKeysOf('tool.pen')).toBe('q');
    expect(keysOf('tool.pen')).toBe('q');
    expect(commandFor(press({ key: 'q', code: 'KeyQ' }))?.id).toBe('tool.pen');
    expect(commandFor(press({ key: 'p', code: 'KeyP' }))?.id).toBe('tool.pen');
  });

  it('maps color.1..color.10 to 1..9, 0 and follows prefs.colorOrder reordering', () => {
    vi.stubGlobal('document', { activeElement: null });
    for (let i = 1; i <= 10; i++) {
      const expectedKey = String(i % 10);
      const id = `color.${i}`;
      expect(keysOf(id)).toBe(expectedKey);
      const hit = commandFor(press({ key: expectedKey, code: `Digit${expectedKey}` }));
      expect(hit?.id).toBe(id);
    }

    // Running color.2 picks the 2nd slot of the default order.
    commandFor(press({ key: '2', code: 'Digit2' }))?.run();
    expect(board.pen.color).toBe(DEFAULT_COLOR_ORDER[1]);

    // Move the 5th color (index 4) to slot 1 (index 0) and confirm hotkey 1 follows it.
    const movedColor = prefs.colorOrder[4];
    prefs.moveColor(4, 0);
    commandFor(press({ key: '1', code: 'Digit1' }))?.run();
    expect(board.pen.color).toBe(movedColor);

    // Hotkey 0 always targets slot 10 (index 9).
    const tenthColor = prefs.colorOrder[9];
    commandFor(press({ key: '0', code: 'Digit0' }))?.run();
    expect(board.pen.color).toBe(tenthColor);
  });

  it('applies prefs.shortcuts overrides to keysOf/commandFor and restores defaults on reset', () => {
    prefs.setShortcut('tool.pen', 'b');
    expect(keysOf('tool.pen')).toBe('b');
    expect(defaultKeysOf('tool.pen')).toBe('q');
    expect(commandFor(press({ key: 'b', code: 'KeyB' }))?.id).toBe('tool.pen');
    expect(commandFor(press({ key: 'q', code: 'KeyQ' }))).toBeNull();
    expect(commandFor(press({ key: 'p', code: 'KeyP' }))).toBeNull();

    // Custom override takes precedence over another command's default key on conflict.
    prefs.setShortcut('tool.eraser', 'v');
    expect(commandFor(press({ key: 'v', code: 'KeyV' }))?.id).toBe('tool.eraser');
    expect(effectiveKeysOf(findCommand('tool.eraser')!)).toEqual(['v']);

    prefs.resetShortcut('tool.pen');
    expect(keysOf('tool.pen')).toBe('q');
    expect(commandFor(press({ key: 'q', code: 'KeyQ' }))?.id).toBe('tool.pen');
    expect(commandFor(press({ key: 'v', code: 'KeyV' }))?.id).toBe('tool.eraser');

    prefs.resetAllShortcuts();
    expect(keysOf('tool.eraser')).toBe('e');
    expect(commandFor(press({ key: 'v', code: 'KeyV' }))?.id).toBe('tool.select');
  });

  it('formats single, shifted, and mod+ combos and ignores bare modifiers', () => {
    expect(keyComboFromEvent(press({ key: 'Control', code: 'ControlLeft', ctrlKey: true }), false)).toBeNull();
    expect(keyComboFromEvent(press({ key: 'Shift', code: 'ShiftLeft', shiftKey: true }), false)).toBeNull();
    expect(keyComboFromEvent(press({ key: 'Alt', code: 'AltLeft', altKey: true }), false)).toBeNull();
    expect(keyComboFromEvent(press({ key: 'Meta', code: 'MetaLeft', metaKey: true }), true)).toBeNull();

    expect(keyComboFromEvent(press({ key: 'Q', code: 'KeyQ' }), false)).toBe('q');
    expect(keyComboFromEvent(press({ key: '0', code: 'Digit0' }), false)).toBe('0');
    expect(keyComboFromEvent(press({ key: '#', code: 'Digit3', shiftKey: true }), false)).toBe('shift+3');
    expect(keyComboFromEvent(press({ key: 'k', code: 'KeyK', ctrlKey: true }), false)).toBe('mod+k');
    expect(keyComboFromEvent(press({ key: 'k', code: 'KeyK', metaKey: true }), true)).toBe('mod+k');
    expect(keyComboFromEvent(press({ key: 'Z', code: 'KeyZ', metaKey: true, shiftKey: true }), true)).toBe(
      'mod+shift+z'
    );
    expect(keyComboFromEvent(press({ key: '?', code: 'Slash', shiftKey: true }), false)).toBe('?');
    expect(keyComboFromEvent(press({ key: 'k', code: 'KeyK', ctrlKey: true }), true)).toBeNull();
  });
});

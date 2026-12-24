import { describe, expect, it } from 'vitest';
import { ago } from '../../../src/lib/ui/ago';
import { excerpt, oneLine } from '../../../src/lib/ui/excerpt';
import { fuzzy } from '../../../src/lib/ui/fuzzy';
import { matches, shown, written, type KeyPress } from '../../../src/lib/ui/keys';
import { placeBeside } from '../../../src/lib/ui/place';

const press = (key: string, more: Partial<KeyPress> = {}): KeyPress => ({
  key,
  code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : '',
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...more
});

describe('shortcuts', () => {
  it('are met by the right keys and no others', () => {
    expect(matches('v', press('v'), false)).toBe(true);
    expect(matches('v', press('v', { ctrlKey: true }), false)).toBe(false);
    expect(matches('v', press('V', { shiftKey: true }), false)).toBe(false);
    expect(matches('mod+z', press('z', { ctrlKey: true }), false)).toBe(true);
    expect(matches('mod+z', press('Z', { ctrlKey: true, shiftKey: true }), false)).toBe(false);
    expect(matches('mod+shift+z', press('Z', { ctrlKey: true, shiftKey: true }), false)).toBe(true);
    // AltGr types characters: it must never be taken for ctrl
    expect(matches('mod+e', press('e', { ctrlKey: true, altKey: true }), false)).toBe(false);
  });

  it('use cmd on a Mac and leave the other key to the system', () => {
    expect(matches('mod+z', press('z', { metaKey: true }), true)).toBe(true);
    expect(matches('mod+z', press('z', { ctrlKey: true }), true)).toBe(false);
    expect(matches('mod+z', press('z', { metaKey: true }), false)).toBe(false);
  });

  it('find digits and letters by where they are when the keyboard types something else', () => {
    // French digits need shift, Cyrillic letters are not a-z
    expect(matches('mod+0', press('à', { code: 'Digit0', ctrlKey: true }), false)).toBe(true);
    expect(matches('shift+1', press('!', { code: 'Digit1', shiftKey: true }), false)).toBe(true);
    expect(matches('v', press('м', { code: 'KeyV' }), false)).toBe(true);
    // Dvorak: the letter that is printed counts, not the place
    expect(matches('k', press('k', { code: 'KeyV' }), false)).toBe(true);
    expect(matches('v', press('k', { code: 'KeyV' }), false)).toBe(false);
  });

  it('take punctuation however it is typed', () => {
    expect(matches('?', press('?', { shiftKey: true }), false)).toBe(true);
    expect(matches('mod+/', press('/', { ctrlKey: true, shiftKey: true }), false)).toBe(true);
    expect(matches('delete', press('Backspace'), false)).toBe(true);
    expect(matches('delete', press('Delete'), false)).toBe(true);
    expect(matches('shift+up', press('ArrowUp', { shiftKey: true }), false)).toBe(true);
  });

  it('are written the way they are printed', () => {
    expect(shown('mod+shift+z', false)).toEqual(['Ctrl', 'Shift', 'Z']);
    expect(shown('mod++', false)).toEqual(['Ctrl', '+']);
    expect(written('mod+d', true)).toBe('⌘D');
    expect(written('delete', false)).toBe('Del');
  });
});

describe('searching', () => {
  const names = ['New board', 'Rename board', 'Export board', 'Ink colour', 'Zoom to fit', 'Rectangle'];
  const best = (query: string) =>
    names
      .map((n) => [n, fuzzy(query, n)?.score ?? -Infinity] as const)
      .filter(([, s]) => s > -Infinity)
      .sort((a, b) => b[1] - a[1])
      .map(([n]) => n);

  it('puts what one means first', () => {
    expect(best('ren')[0]).toBe('Rename board');
    expect(best('rect')).toEqual(['Rectangle']);
    expect(best('zf')[0]).toBe('Zoom to fit');
    expect(best('board new')).toEqual(['New board']);
    expect(best('nothing')).toEqual([]);
    expect(best('')).toHaveLength(names.length);
  });

  it('does not mind accents, and says what matched', () => {
    expect(fuzzy('camp', 'Câmp vectorial')?.at).toEqual([0, 1, 2, 3]);
    expect(fuzzy('integrală', 'Integrala definita')).not.toBeNull();
    expect(fuzzy('zf', 'Zoom to fit')?.at).toEqual([0, 8]);
  });
});

describe('showing what was found', () => {
  const found = (query: string, text: string) => excerpt(text, fuzzy(query, text)!.at);

  it('marks the letters that matched', () => {
    expect(found('ring', 'Each ring is thin')).toEqual([
      { text: 'Each ', math: false, hit: false },
      { text: 'ring', math: false, hit: true },
      { text: ' is thin', math: false, hit: false }
    ]);
    expect(excerpt('Export board', [])).toEqual([{ text: 'Export board', math: false, hit: false }]);
  });

  it('gives formulas in one piece, to be drawn', () => {
    const line = 'volume $4\\pi r^2$ and $$\\int f$$ too';
    expect(found('pi', line)).toEqual([
      { text: 'volume ', math: false, hit: false },
      { text: '4\\pi r^2', math: true, hit: true },
      { text: ' and ', math: false, hit: false },
      { text: '\\int f', math: true, hit: false },
      { text: ' too', math: false, hit: false }
    ]);
  });

  it('starts shortly before the first match of a long text, never inside a formula', () => {
    const long = `${'so many words '.repeat(12)}and here is the limit of it all`;
    const text = found('limit', long).map((p) => p.text).join('');
    expect(text).toMatch(/^… /);
    expect(text).toContain('limit of it all');
    expect(text.length).toBeLessThan(60);

    const sum = `$${'a + '.repeat(20)}b$ = limit`;
    expect(found('limit', sum)[0]).toMatchObject({ math: true, text: `${'a + '.repeat(20)}b` });
  });

  it('puts several lines on one', () => {
    expect(oneLine('  Cut it\n  into   rings \n\n')).toBe('Cut it · into rings');
  });
});

describe('placing something beside something', () => {
  const screen = { w: 1000, h: 800 };
  const size = { w: 200, h: 100 };

  it('takes the wanted side when there is room, else the other one', () => {
    const button = { x: 400, y: 400, w: 40, h: 40 };
    expect(placeBeside(button, size, screen, 'top', 'center', 8)).toEqual({ x: 320, y: 292, side: 'top' });
    const high = { x: 400, y: 20, w: 40, h: 40 };
    expect(placeBeside(high, size, screen, 'top', 'start', 8)).toEqual({ x: 400, y: 68, side: 'bottom' });
  });

  it('stays on screen even when there is room on neither side', () => {
    for (const side of ['top', 'bottom', 'left', 'right'] as const) {
      const at = placeBeside({ x: 90, y: 40, w: 20, h: 20 }, size, { w: 220, h: 120 }, side, 'end', 8);
      expect(at.x).toBeGreaterThanOrEqual(8);
      expect(at.y).toBeGreaterThanOrEqual(8);
    }
  });
});

it('says how long ago something was', () => {
  const now = 1_700_000_000_000;
  const minutes = (n: number) => ago(now - n * 60_000, now);
  expect(minutes(0.2)).toBe('just now');
  expect(minutes(1)).toBe('1 minute ago');
  expect(minutes(59)).toBe('59 minutes ago');
  expect(minutes(24 * 60)).toBe('yesterday');
  expect(minutes(8 * 24 * 60)).toBe('last week');
  // a clock that was set back is not a reason for nonsense
  expect(ago(now + 5000, now)).toBe('just now');
});

/**
 * Shortcuts are written like `mod+shift+z`, `v`, `delete`, `shift+1`, `/`. `mod` is ctrl, or cmd
 * on a Mac and an iPad. Parts are lower case, the key itself comes last.
 */
export interface KeyPress {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

export const onApple = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || '') ||
    /Mac|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
};

/** Detects iPad (including modern iPadOS Safari which reports `MacIntel` with touch points). */
export const isIPad = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const platform = navigator.platform || '';
  return /iPad/i.test(ua) || (/Mac/i.test(platform || ua) && (navigator.maxTouchPoints ?? 0) > 1);
};

const NAMED: Readonly<Record<string, string>> = {
  arrowup: 'up',
  arrowdown: 'down',
  arrowleft: 'left',
  arrowright: 'right',
  escape: 'esc',
  backspace: 'delete',
  ' ': 'space'
};

/** Whether a key press is the given shortcut. */
export function matches(keys: string, e: KeyPress, apple = onApple()): boolean {
  const parts = keys.split('+');
  const key = parts.pop() || '+';
  const [mod, shift, alt] = ['mod', 'shift', 'alt'].map((part) => parts.includes(part));
  if ((apple ? e.metaKey : e.ctrlKey) !== mod || e.altKey !== alt) return false;
  // the other of the two belongs to the browser or the system
  if (apple ? e.ctrlKey : e.metaKey) return false;

  if (/^[0-9]$/.test(key)) {
    return e.shiftKey === shift && (e.code === `Digit${key}` || e.code === `Numpad${key}`);
  }
  const pressed = e.key.toLowerCase();
  if (/^[a-z]$/.test(key)) {
    // on a keyboard with another alphabet the key still sits in the same place
    const letter = /^[a-z]$/.test(pressed) ? pressed : e.code.replace(/^Key/, '').toLowerCase();
    return e.shiftKey === shift && letter === key;
  }
  if (key.length > 1) return e.shiftKey === shift && (NAMED[pressed] ?? pressed) === key;
  // punctuation: on some keyboards it takes shift, so only the character counts
  return pressed === key;
}

const SHOWN: Readonly<Record<string, string>> = {
  delete: 'Del',
  esc: 'Esc',
  enter: 'Enter',
  space: 'Space',
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
  tab: 'Tab'
};
const ON_APPLE: Readonly<Record<string, string>> = {
  mod: '⌘',
  shift: '⇧',
  alt: '⌥',
  delete: '⌫',
  enter: '↩'
};
const ELSEWHERE: Readonly<Record<string, string>> = { mod: 'Ctrl', shift: 'Shift', alt: 'Alt' };

/** The parts of a shortcut the way they are printed on the keyboard. */
export function shown(keys: string, apple = onApple()): string[] {
  const parts = keys.endsWith('++') ? [...keys.slice(0, -2).split('+'), '+'] : keys.split('+');
  return parts.map((part) => {
    if (apple && ON_APPLE[part]) return ON_APPLE[part];
    return ELSEWHERE[part] ?? SHOWN[part] ?? part.toUpperCase();
  });
}

/** The same as one string: "Ctrl+D", "⌘D". */
export function written(keys: string, apple = onApple()): string {
  return shown(keys, apple).join(apple ? '' : '+');
}

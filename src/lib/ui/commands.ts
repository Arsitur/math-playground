import type { Component } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import { prefs } from '../theme/prefs.svelte';
import { matches, onApple, type KeyPress } from './keys';

/**
 * Something the person can do. The palette, the shortcuts, the tooltips and the menus all come
 * from this one list.
 */
export interface Command {
  id: string;
  /** What it does, in a few plain words: "Delete board". */
  label: string;
  /** More words, shown next to it in the palette and found by its search. */
  hint?: string;
  /** Heading it is listed under: `Tools`, `Edit`, `View`, `Board`, or one of your own. */
  group?: string;
  /** Shortcuts, see `keys.ts`. The first one is shown. */
  keys?: string | readonly string[];
  icon?: Component<{ size?: number | string; strokeWidth?: number | string }>;
  run(): void;
  /** Whether it makes sense right now. Left out, it always does. */
  when?(): boolean;
  /** Also offered in the right-click menu: of a selection, or of the empty board. */
  menu?: 'selection' | 'board';
  /** Shown in red: something goes away. */
  danger?: boolean;
  /**
   * The browser reacts to this shortcut by itself (copy, cut, paste arrive as events of their
   * own), so it is only shown.
   */
  native?: boolean;
  /** Not in the palette: too small to look for, like nudging by one step. */
  quiet?: boolean;
}

const commands = new SvelteMap<string, Command>();

/** Adds commands, or replaces those with the same id. Returns how to take them away again. */
export function registerCommand(...added: Command[]): () => void {
  for (const command of added) commands.set(command.id, command);
  return () => {
    for (const command of added) {
      if (commands.get(command.id) === command) commands.delete(command.id);
    }
  };
}

/** All of them, in the order they were added. Reactive. */
export const allCommands = (): Command[] => [...commands.values()];

export const findCommand = (id: string): Command | undefined => commands.get(id);

export const possible = (command: Command): boolean => command.when?.() ?? true;

/** Runs a command if it makes sense right now. */
export function run(id: string): boolean {
  const command = commands.get(id);
  if (!command || !possible(command)) return false;
  command.run();
  return true;
}

const BARE_MODIFIERS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'OS', 'AltGraph']);
const NAMED_RECORD: Readonly<Record<string, string>> = {
  arrowup: 'up',
  arrowdown: 'down',
  arrowleft: 'left',
  arrowright: 'right',
  escape: 'esc',
  backspace: 'delete',
  delete: 'delete',
  ' ': 'space',
  enter: 'enter',
  tab: 'tab'
};

const asKeyList = (keys: string | readonly string[] | undefined): readonly string[] => {
  if (!keys) return [];
  return typeof keys === 'string' ? [keys] : keys;
};

/** The default (first) shortcut registered for a command, ignoring user overrides. */
export function defaultKeysOf(id: string): string | undefined {
  const keys = commands.get(id)?.keys;
  return typeof keys === 'string' ? keys : keys?.[0];
}

/** Active shortcuts for a command, respecting `prefs.shortcuts[id]` overrides. */
export function effectiveKeysOf(command: Command): readonly string[] {
  if (!command.native && Object.prototype.hasOwnProperty.call(prefs.shortcuts, command.id)) {
    const custom = prefs.shortcuts[command.id];
    if (custom) return [custom];
  }
  return asKeyList(command.keys);
}

/** The shortcut to show for a command. */
export function keysOf(id: string): string | undefined {
  const command = commands.get(id);
  return command ? effectiveKeysOf(command)[0] : undefined;
}

/** Formats a KeyboardEvent into our shortcut string format, or `null` for bare modifiers. */
export function keyComboFromEvent(
  e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>,
  apple = onApple()
): string | null {
  if (!e.key || BARE_MODIFIERS.has(e.key) || e.key === 'Dead' || e.key === 'Unidentified') {
    return null;
  }
  const mod = apple ? e.metaKey : e.ctrlKey;
  const otherMod = apple ? e.ctrlKey : e.metaKey;
  if (otherMod) return null;

  let key: string;
  let isPunctuation = false;
  const digit = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
  if (digit) {
    key = digit[1];
  } else if (/^[a-z]$/i.test(e.key)) {
    key = e.key.toLowerCase();
  } else if (/^Key([A-Z])$/.test(e.code)) {
    key = e.code.slice(3).toLowerCase();
  } else {
    const lower = e.key.toLowerCase();
    const named = NAMED_RECORD[lower];
    if (named) {
      key = named;
    } else if (lower.length === 1) {
      key = lower;
      isPunctuation = true;
    } else {
      key = lower;
    }
  }

  const parts: string[] = [];
  if (mod) parts.push('mod');
  if (e.shiftKey && (!isPunctuation || mod || e.altKey)) parts.push('shift');
  if (e.altKey) parts.push('alt');
  parts.push(key);
  return parts.join('+');
}

/** The command that a key press stands for right now (user overrides take priority). */
export function commandFor(press: KeyPress): Command | null {
  let fallback: Command | null = null;
  for (const command of commands.values()) {
    if (command.native) continue;
    const keys = effectiveKeysOf(command);
    if (keys.length === 0) continue;
    if (!keys.some((k) => matches(k, press)) || !possible(command)) continue;
    if (Object.prototype.hasOwnProperty.call(prefs.shortcuts, command.id)) return command;
    fallback ??= command;
  }
  return fallback;
}

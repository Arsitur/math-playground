import type { Component } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import { matches, type KeyPress } from './keys';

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

/** The shortcut to show for a command. */
export function keysOf(id: string): string | undefined {
  const keys = commands.get(id)?.keys;
  return typeof keys === 'string' ? keys : keys?.[0];
}

/** The command that a key press stands for right now. */
export function commandFor(press: KeyPress): Command | null {
  for (const command of commands.values()) {
    if (!command.keys || command.native) continue;
    const keys = typeof command.keys === 'string' ? [command.keys] : command.keys;
    if (keys.some((k) => matches(k, press)) && possible(command)) return command;
  }
  return null;
}

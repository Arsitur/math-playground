import type { Point } from '../board/types';

/** What is open on top of the board. */
class Shell {
  /** All boards, or all examples: a page that covers the board while it is shown. */
  page = $state<'boards' | 'examples' | null>(null);
  palette = $state(false);
  shortcuts = $state(false);
  settings = $state(false);
  printing = $state(false);
  settingsTab = $state<'general' | 'appearance' | 'canvas' | 'shortcuts' | 'connect' | 'plugins'>(
    'general'
  );
  syncConflicts = $state(false);
  /** The right-click menu: where it was asked for, on the screen. */
  menu = $state.raw<Point | null>(null);
  /** The name of the board is being changed. */
  naming = $state(false);
  /** The panel at the left, of which there is one at a time. */
  left = $state<'way' | 'ideas' | null>(null);
  /** The board that is about to be deleted, once that is confirmed. */
  deleting = $state.raw<{ id: string; name: string } | null>(null);
}

export const shell = new Shell();

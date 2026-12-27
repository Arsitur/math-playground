import type { Box, Point } from '../board/types';

export interface LassoSession {
  homeBoardId: string;
  bounds: Box;
  objectIds: string[];
  dataUrl: string;
  width: number;
  height: number;
  toBlob: () => Promise<Blob | null>;
}

/** What is open on top of the board. */
class Shell {
  /** All boards, or all examples: a page that covers the board while it is shown. */
  page = $state<'boards' | 'examples' | null>(null);
  palette = $state(false);
  shortcuts = $state(false);
  settings = $state(false);
  printing = $state(false);
  settingsTab = $state<
    'general' | 'appearance' | 'canvas' | 'shortcuts' | 'connect' | 'plugins' | 'ai'
  >('general');
  syncConflicts = $state(false);
  /** The right-click menu: where it was asked for, on the screen. */
  menu = $state.raw<Point | null>(null);
  /** The name of the board is being changed. */
  naming = $state(false);
  /** The panel at the left, of which there is one at a time. */
  left = $state<'way' | 'ideas' | null>(null);
  /** The board that is about to be deleted, once that is confirmed. */
  deleting = $state.raw<{ id: string; name: string } | null>(null);
  /** Active freehand lasso conversion session, if open. */
  lasso = $state.raw<LassoSession | null>(null);
}

export const shell = new Shell();

export function openLassoSession(session: LassoSession): void {
  shell.lasso = session;
}

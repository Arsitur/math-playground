/**
 * Everything that is open on top of the board (menus, popovers, dialogs), so that Escape closes
 * the top one and nothing else.
 */
const open: (() => void)[] = [];
/** What stands next to the board, which stays in use. */
const beside: (() => void)[] = [];

/** Call when something opens; call what it returns when it is gone. */
export const opened = (close: () => void): (() => void) => pushed(open, close);

/** The same for a panel beside the board: Escape closes it when there is nothing else to end. */
export const openedBeside = (close: () => void): (() => void) => pushed(beside, close);

function pushed(list: (() => void)[], close: () => void): () => void {
  list.push(close);
  return () => {
    const at = list.lastIndexOf(close);
    if (at >= 0) list.splice(at, 1);
  };
}

/** Closes the top one. False when nothing is open. */
export const closeTop = (): boolean => popped(open);

/** Closes the panel that was opened last. False when there is none. */
export const closeBeside = (): boolean => popped(beside);

function popped(list: readonly (() => void)[]): boolean {
  const close = list.at(-1);
  close?.();
  return close !== undefined;
}

/** True while a menu or a dialog has the keyboard. */
export const anythingOpen = (): boolean => open.length > 0;

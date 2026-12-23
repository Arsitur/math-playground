/**
 * Everything that is open on top of the board (menus, popovers, dialogs), so that Escape closes
 * the top one and nothing else.
 */
const open: (() => void)[] = [];

/** Call when something opens; call what it returns when it is gone. */
export function opened(close: () => void): () => void {
  open.push(close);
  return () => {
    const at = open.lastIndexOf(close);
    if (at >= 0) open.splice(at, 1);
  };
}

/** Closes the top one. False when nothing is open. */
export function closeTop(): boolean {
  const close = open[open.length - 1];
  close?.();
  return close !== undefined;
}

/** True while a menu or a dialog has the keyboard. */
export const anythingOpen = (): boolean => open.length > 0;

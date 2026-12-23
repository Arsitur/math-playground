import { board } from '../board/current.svelte';
import { isTyping } from '../board/typing';

/** Room to keep between what is being written and the keyboard on the screen. */
const ROOM = 28;

/** Where the caret is, or at least the field it is in. */
function caret(field: Element): DOMRect {
  const selection = getSelection();
  if (selection?.rangeCount && field.contains(selection.focusNode)) {
    const range = selection.getRangeAt(0).cloneRange();
    range.collapse(false);
    // an empty line has a caret but no rectangle
    const rect = range.getClientRects()[0];
    if (rect) return rect;
  }
  return field.getBoundingClientRect();
}

/**
 * A keyboard on the screen covers the lower half of the board. Moves the board, not the page, so
 * that the line being written stays in sight. Returns how to stop.
 */
export function listenToKeyboard(): () => void {
  const view = window.visualViewport;
  if (!view) return () => {};
  let before = view.height;

  const changed = () => {
    const smaller = view.height < before - 1;
    before = view.height;
    const field = document.activeElement;
    if (smaller && field?.closest('[data-object]') && isTyping(field)) {
      const { top, bottom } = caret(field);
      const over = bottom - (view.offsetTop + view.height - ROOM);
      if (over > 0) board.camera.panBy(0, -Math.min(over, top - view.offsetTop - ROOM));
    }
    // Safari pushes the whole page up for its keyboard and does not always put it back
    if (window.scrollY !== 0 || window.scrollX !== 0) window.scrollTo(0, 0);
  };
  view.addEventListener('resize', changed);
  return () => view.removeEventListener('resize', changed);
}

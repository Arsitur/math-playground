import { board } from '../board/current.svelte';
import { surface } from '../board/surface';
import { isTyping } from '../board/typing';
import { commandFor } from './commands';
import { shell } from './shell.svelte';
import { anythingOpen, closeBeside, closeTop } from './stack';

/**
 * One step back: from a stroke, from what has the board as its stage, from inside an object, from
 * a tool, from a selection, from a panel.
 */
function stepBack(): boolean {
  if (surface()?.cancel()) return true;
  if (board.looking && closeBeside()) return true;
  if (board.inside !== null) {
    board.leave();
    const field = document.activeElement;
    if (field instanceof HTMLElement && field !== document.body) field.blur();
    return true;
  }
  if (board.tool !== 'select') {
    board.tool = 'select';
    return true;
  }
  if (board.selection.length === 0) return closeBeside();
  board.select([]);
  return true;
}

/** What a slider does with these keys comes before what the board does with them. */
const forSlider = (e: KeyboardEvent): boolean =>
  /^(Arrow|Home|End|Page)/.test(e.key) && e.target instanceof Element && e.target.matches('[type=range]');

/** Connects the keyboard. Returns how to disconnect it. */
export function listenToKeys(): () => void {
  const stop = new AbortController();
  const { signal } = stop;

  // before anyone else: Escape closes what is on top, wherever the keyboard is
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      // small fields that have something of their own to take back say so
      if (e.target instanceof Element && e.target.closest('[data-escape]')) return;
      if (!closeTop()) return;
      e.preventDefault();
      e.stopPropagation();
    },
    { signal, capture: true }
  );

  window.addEventListener(
    'keydown',
    (e) => {
      if (e.defaultPrevented || e.isComposing || anythingOpen() || shell.boards) return;
      if (e.key === 'Escape') {
        // also while writing, unless the editor used it for something itself
        if (stepBack()) e.preventDefault();
        return;
      }
      if (isTyping(e.target) || forSlider(e)) return;
      // a stroke in progress is what one wants to be rid of first
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && surface()?.cancel()) {
        e.preventDefault();
        return;
      }
      const command = commandFor(e);
      if (!command) return;
      // enter and space on a focused button press that button
      const onButton = e.target instanceof Element && e.target.closest('button, a, [role=radio]');
      if (onButton && e.key === 'Enter') return;
      e.preventDefault();
      command.run();
    },
    { signal }
  );
  return () => stop.abort();
}

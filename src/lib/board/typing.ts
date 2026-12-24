const BUTTONS = ['checkbox', 'radio', 'button', 'submit', 'color', 'range', 'file'];

/** Elements that want the keyboard for themselves. In what can only be read nobody types. */
const WRITES =
  `input:not([readonly], ${BUTTONS.map((type) => `[type=${type}]`).join()}), textarea, select, math-field, ` +
  '[contenteditable]:not([contenteditable="false"])';

/** True while the person is typing somewhere: then keys are letters, not shortcuts. */
export function isTyping(target: EventTarget | null = document.activeElement): boolean {
  return target instanceof Element && target.closest(WRITES) !== null;
}

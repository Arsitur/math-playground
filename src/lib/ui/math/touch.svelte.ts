/**
 * Whether the screen itself was touched last, and not a mouse used. Fingers cannot hover, and
 * whoever uses them may have no other keys than those on the screen.
 */
class Touch {
  isLast = $state(false);
}

export const touch = new Touch();

/** The pen of a drawing tablet belongs to a desk with a keyboard. */
const isTouch = ({ pointerType }: PointerEvent): boolean =>
  pointerType === 'touch' || (pointerType === 'pen' && navigator.maxTouchPoints > 0);

// from the start, because the first touch is the one that makes the first field
globalThis.window?.addEventListener('pointerdown', (e) => (touch.isLast = isTouch(e)), {
  capture: true,
  passive: true
});

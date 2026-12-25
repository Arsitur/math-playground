/** Which pointer: every finger is one of its own, and there is one more that can hover. */
type Who = number | 'hovering';

const who = ({ pointerId, pointerType }: PointerEvent): Who =>
  pointerType === 'touch' ? pointerId : 'hovering';

/**
 * Browsers forget something: when what the pointer was on has just been taken out of the page, as
 * a formula is with every key that is typed in it, nothing around it ever hears `pointerleave`. It
 * stays lit, with its buttons in the way. This says it in their place, to whoever is still waiting.
 */
export function mendLeaving(signal?: AbortSignal): void {
  const entered = new Map<Who, Set<Element>>();
  const how = { capture: true, signal };

  /** Tells everything that a pointer has entered and that is not around `target` any more. */
  const tell = (e: PointerEvent, target: Node | null) => {
    const { pointerId, pointerType, isPrimary, clientX, clientY } = e;
    const all = entered.get(who(e)) ?? [];
    // from the inside out, as the browser would
    for (const element of [...all].reverse()) {
      if (target && element.contains(target)) continue;
      const init = { pointerId, pointerType, isPrimary, clientX, clientY };
      element.dispatchEvent(new PointerEvent('pointerleave', init));
    }
  };
  /** A finger is nowhere once it is lifted. The browser says so first, where it can. */
  const lifted = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    setTimeout(() => {
      tell(e, null);
      entered.delete(who(e));
    });
  };

  document.addEventListener(
    'pointerenter',
    (e) => {
      if (!(e.target instanceof Element)) return;
      const all = entered.get(who(e));
      if (all) all.add(e.target);
      else entered.set(who(e), new Set([e.target]));
    },
    how
  );
  document.addEventListener(
    'pointerleave',
    (e) => {
      entered.get(who(e))?.delete(e.target as Element);
    },
    how
  );
  document.addEventListener('pointerover', (e) => tell(e, e.target as Node), how);
  document.addEventListener('pointerup', lifted, how);
  document.addEventListener('pointercancel', lifted, how);
}

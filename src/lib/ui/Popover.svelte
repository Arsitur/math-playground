<!--
@component A small floating panel next to something. It is open as long as it exists:

    {#if open}
      <Popover anchor={button} label="Grid" onclose={() => (open = false)}>…</Popover>
    {/if}

- `anchor`: the element it belongs to, or a point on the screen
- `side`, `align`: where it would like to be; it moves when there is no room
- `label`: what it is, for screen readers
- `takes`: true when it needs the keyboard at once (menus). Otherwise a note that is being
  written keeps it
- `modal`: a click elsewhere only closes it and does nothing else
- `onclose`: called on Escape and on a click elsewhere
-->
<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import type { Point } from '../board/types';
  import { boxOf, placeBeside, type Align, type Side } from './place';
  import { opened } from './stack';

  interface Props {
    anchor: Element | Point;
    side?: Side;
    align?: Align;
    gap?: number;
    label: string;
    role?: 'dialog' | 'menu' | 'listbox';
    takes?: boolean;
    modal?: boolean;
    onclose: () => void;
    children: Snippet;
  }
  let {
    anchor,
    side = 'bottom',
    align = 'start',
    gap = 6,
    label,
    role = 'dialog',
    takes = false,
    modal = false,
    onclose,
    children
  }: Props = $props();

  let panel: HTMLElement;

  function place() {
    const at = placeBeside(
      boxOf(anchor),
      { w: panel.offsetWidth, h: panel.offsetHeight },
      { w: innerWidth, h: innerHeight },
      side,
      align,
      gap
    );
    panel.style.left = `${at.x}px`;
    panel.style.top = `${at.y}px`;
  }

  onMount(() => {
    // in the top layer nothing can cover or clip it; older browsers make do with z-index
    panel.showPopover?.();
    place();
    const before = document.activeElement;
    if (takes) panel.focus({ preventScroll: true });

    const observer = new ResizeObserver(place);
    observer.observe(panel);
    const away = (e: PointerEvent) => {
      const target = e.target as Node;
      if (panel.contains(target)) return;
      const own = anchor instanceof Element && anchor.contains(target);
      if (modal || own) {
        // the click that belongs to this press must not press anything either
        e.preventDefault();
        e.stopPropagation();
        const swallow = (c: MouseEvent) => {
          c.preventDefault();
          c.stopPropagation();
        };
        window.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', swallow, true), 500);
      }
      onclose();
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('resize', place);
    const gone = opened(() => onclose());

    return () => {
      observer.disconnect();
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('resize', place);
      gone();
      const lost = panel.contains(document.activeElement) || document.activeElement === document.body;
      if (takes && lost && before instanceof HTMLElement && before.isConnected) {
        before.focus({ preventScroll: true });
      }
    };
  });
</script>

<div
  class="panel floating"
  bind:this={panel}
  popover="manual"
  tabindex="-1"
  {role}
  aria-label={label}
>
  {@render children()}
</div>

<style>
  .panel {
    position: fixed;
    z-index: 60;
    max-width: calc(100vw - 16px);
    max-height: calc(100dvh - 16px);
    margin: 0;
    padding: 6px;
    overflow: auto;
    color: var(--ink);
    animation: appear var(--fast);
  }

  .panel:focus {
    outline: none;
  }

  @keyframes appear {
    from {
      opacity: 0;
      transform: scale(0.98);
    }
  }
</style>

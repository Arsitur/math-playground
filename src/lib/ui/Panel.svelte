<!--
@component A panel beside the board, which stays in use. On narrow screens it is a sheet from the
bottom.

- `label`: its heading
- `left`: at the left edge instead of the right one
- `aside`: out of the way for a moment, when it is a sheet
- `foot`: stays at the bottom while the rest scrolls
- `root`: the element, to be bound
-->
<script lang="ts" module>
  /** From the edge of the screen to the far side of a panel, in CSS pixels. */
  export const PANEL = 14 + 320 + 10;
  /** Screens up to this width show sheets. */
  export const SHEETS = 'max-width: 720px';
</script>

<script lang="ts">
  import X from '@lucide/svelte/icons/x';
  import type { Snippet } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import IconButton from './IconButton.svelte';

  interface Props {
    label: string;
    left?: boolean;
    aside?: boolean;
    keys?: string;
    onclose: () => void;
    children: Snippet;
    foot?: Snippet;
    root?: HTMLElement;
  }
  let {
    label,
    left = false,
    aside = false,
    keys,
    onclose,
    children,
    foot,
    root = $bindable()
  }: Props = $props();

  const narrow = new MediaQuery(SHEETS);
  const sheet = $derived(narrow.current);
</script>

<aside
  bind:this={root}
  class={['panel floating', { sheet, left: left && !sheet, aside: aside && sheet }]}
  aria-label={label}
>
  <header>
    <h2>{label}</h2>
    <IconButton icon={X} label="Close" {keys} small onclick={onclose} />
  </header>
  <div class="body">{@render children()}</div>
  {#if foot}<footer>{@render foot()}</footer>{/if}
</aside>

<style>
  .panel {
    position: fixed;
    top: calc(68px + env(safe-area-inset-top));
    right: calc(14px + env(safe-area-inset-right));
    z-index: 18;
    display: flex;
    flex-direction: column;
    width: 320px;
    max-height: calc(100dvh - 68px - 84px - env(safe-area-inset-top) - env(safe-area-inset-bottom));
    animation: slide var(--calm);
    --from: 12px;
  }

  .left {
    right: auto;
    left: calc(14px + env(safe-area-inset-left));
    --from: -12px;
  }

  header {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    padding: 8px 8px 0 16px;
  }

  h2 {
    margin: 0;
    font-size: 13.5px;
    font-weight: 600;
  }

  .body {
    flex: 0 1 auto;
    min-height: 0;
    padding: 8px 16px 16px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  footer {
    flex: none;
    border-top: 1px solid var(--line);
  }

  .sheet {
    top: auto;
    right: 0;
    bottom: 0;
    left: 0;
    z-index: 25;
    width: auto;
    max-height: 46dvh;
    padding-bottom: env(safe-area-inset-bottom);
    border-width: 1px 0 0;
    border-radius: var(--r-l) var(--r-l) 0 0;
    transition: translate var(--calm);
    animation-name: rise;
  }

  .aside {
    translate: 0 100%;
  }

  @keyframes slide {
    from {
      opacity: 0;
      transform: translateX(var(--from));
    }
  }

  @keyframes rise {
    from {
      transform: translateY(100%);
    }
  }
</style>

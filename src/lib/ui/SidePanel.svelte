<!--
@component Holds the panel of whatever is selected, when its kind has one: at the right, or at the
left when it would cover there what it is about. On narrow screens it is a sheet from the bottom.
-->
<script lang="ts">
  import X from '@lucide/svelte/icons/x';
  import { untrack } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import { board } from '../board/current.svelte';
  import { surface } from '../board/surface';
  import { findKind } from '../objects/registry';
  import IconButton from './IconButton.svelte';

  const narrow = new MediaQuery('max-width: 720px');

  /** Closed by hand for this object; it comes back when it is selected again. */
  let closed = $state<string | null>(null);

  const object = $derived(board.selection.length === 1 ? board.get(board.selection[0]) : undefined);
  const kind = $derived(object && findKind(object.type));
  const Panel = $derived(kind?.panel);
  const id = $derived(object?.id ?? null);

  $effect(() => {
    if (id !== closed) closed = null;
  });

  /** From the edge of the screen to the far side of the panel, in CSS pixels. */
  const ROOM = 14 + 320 + 10;
  let left = $state(false);
  const still = $derived(!board.camera.moving && surface()?.dragging !== true);

  // looked at when it opens and when everything has come to rest, so that it never moves about
  // while something else does
  $effect.pre(() => {
    if (id === null || !still) return;
    untrack(() => {
      const { x, w } = board.camera.boxToScreen(object!);
      const covers = { left: x < ROOM, right: x + w > board.camera.screen.w - ROOM };
      if (covers.left !== covers.right) left = covers.right;
      else if (!covers.left && id !== seen) left = false;
      seen = id;
    });
  });
  let seen: string | null = null;

  // the sheet would hide half of what is being dragged
  const aside = $derived(narrow.current && surface()?.dragging === true);
</script>

{#if object && kind && Panel && closed !== object.id && board.past === null}
  <aside
    class={['panel floating', { sheet: narrow.current, left: left && !narrow.current, aside }]}
    aria-label={kind.label}
  >
    <header>
      <h2>{kind.label}</h2>
      <IconButton icon={X} label="Close" small onclick={() => (closed = object.id)} />
    </header>
    <div class="body">
      {#key object.id}
        <svelte:boundary onerror={(error) => console.error(error)}>
          <Panel {object} />
          {#snippet failed()}<p>These settings cannot be shown.</p>{/snippet}
        </svelte:boundary>
      {/key}
    </div>
  </aside>
{/if}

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
    padding: 8px 16px 16px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }

  p {
    margin: 0;
    color: var(--muted);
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

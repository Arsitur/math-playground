<!--
@component Holds the panel of whatever is selected, when its kind has one: at the right, or at the
left when it would cover there what it is about.
-->
<script lang="ts">
  import { untrack } from 'svelte';
  import { board } from '../board/current.svelte';
  import { surface } from '../board/surface';
  import { findKind } from '../objects/registry';
  import Panel, { PANEL } from './Panel.svelte';
  import { shell } from './shell.svelte';

  /** Closed by hand for this object; it comes back when it is selected again. */
  let closed = $state<string | null>(null);

  const object = $derived(board.selection.length === 1 ? board.get(board.selection[0]) : undefined);
  const kind = $derived(object && findKind(object.type));
  const Settings = $derived(kind?.panel);
  const id = $derived(object?.id ?? null);

  $effect(() => {
    if (id !== closed) closed = null;
  });

  let left = $state(false);
  const still = $derived(!board.camera.moving && surface()?.dragging !== true);

  // looked at when it opens and when everything has come to rest, so that it never moves about
  // while something else does
  $effect.pre(() => {
    if (id === null || !still) return;
    untrack(() => {
      const { x, w } = board.camera.boxToScreen(object!);
      const covers = { left: x < PANEL, right: x + w > board.camera.screen.w - PANEL };
      if (covers.left !== covers.right) left = covers.right;
      else if (!covers.left && id !== seen) left = false;
      seen = id;
    });
  });
  let seen: string | null = null;
</script>

{#if object && kind && Settings && closed !== object.id && board.past === null}
  <!-- a sheet would hide half of what is being dragged -->
  <Panel
    label={kind.label}
    left={left && shell.left === null}
    aside={surface()?.dragging === true}
    onclose={() => (closed = object.id)}
  >
    {#key object.id}
      <svelte:boundary onerror={(error) => console.error(error)}>
        <Settings {object} />
        {#snippet failed()}<p>These settings cannot be shown.</p>{/snippet}
      </svelte:boundary>
    {/key}
  </Panel>
{/if}

<style>
  p {
    margin: 0;
    color: var(--muted);
  }
</style>

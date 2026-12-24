<!--
@component Holds the panel of whatever is selected, when its kind has one: at the right, or at the
left when it would cover there what it is about.
-->
<script lang="ts">
  import { untrack } from 'svelte';
  import { board } from '../board/current.svelte';
  import { surface } from '../board/surface';
  import { findKind } from '../objects/registry';
  import Panel, { PANEL, SHEETS } from './Panel.svelte';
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

  let root = $state<HTMLElement>();
  /** Between the edge of the screen and what one plays with, when there is little room. */
  const EDGE = 14;
  /** Above it, for its bar and for what is always at the top. */
  const ABOVE = 124;
  /** Nothing moves for so little of it, in CSS pixels. */
  const LITTLE = 24;

  // what one plays with should not be under its own panel, so the board makes room for both
  $effect(() => {
    if (!root || id === null || board.inside !== id) return;
    const isSheet = matchMedia(`(${SHEETS})`).matches;
    const below = isSheet ? root.offsetHeight + EDGE : 72 + EDGE;
    untrack(() => {
      const { camera } = board;
      const box = object!;
      const beside = (isLeft: boolean) => (!isSheet && isLeft === left ? PANEL : EDGE);
      const room = { top: ABOVE, right: beside(false), bottom: below, left: beside(true) };
      const { x, y, w, h } = camera.boxToScreen(box);
      const { screen } = camera;
      const hidden = Math.max(
        room.left - x,
        x + w - (screen.w - room.right),
        72 - y,
        y + h - (screen.h - room.bottom)
      );
      if (hidden <= LITTLE) return;
      const to = camera.framing(box, camera.z, room);
      // somebody who has come this close wants to see a part of it, not all of it
      if (to.z < camera.z * 0.55) return;
      if (to.z >= camera.z * 0.999) camera.reveal(box, room);
      else camera.fly(to, 260);
    });
  });
</script>

{#if object && kind && Settings && closed !== object.id && board.past === null}
  <!-- a sheet would hide half of what is being dragged -->
  <Panel
    bind:root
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

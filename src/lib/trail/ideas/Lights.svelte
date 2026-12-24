<!--
@component Lights up on the board what is being pointed at in the list of ideas. What is selected
stands out already.
-->
<script lang="ts" module>
  class Lit {
    ids = $state.raw<readonly string[]>([]);
  }
  export const lit = new Lit();
</script>

<script lang="ts">
  import { board } from '../../board/current.svelte';
  import { overlaps } from '../../board/geometry';
  import { boxOf } from '../view';

  /** Room around it, in CSS pixels. */
  const PAD = 7;

  const boxes = $derived(
    lit.ids.flatMap((id) => {
      const object = board.selection.includes(id) ? undefined : board.get(id);
      if (!object || !overlaps(object, board.camera.view)) return [];
      return [{ id, ...board.camera.boxToScreen(boxOf(object)) }];
    })
  );
</script>

{#each boxes as { id, x, y, w, h } (id)}
  <span
    style:translate="{x - PAD}px {y - PAD}px"
    style:width="{w + 2 * PAD}px"
    style:height="{h + 2 * PAD}px"
  ></span>
{/each}

<style>
  span {
    position: absolute;
    top: 0;
    left: 0;
    border: 2px solid var(--accent);
    border-radius: 12px;
    background: color-mix(in srgb, var(--accent) 7%, transparent);
    animation: light 140ms ease-out;
  }

  @keyframes light {
    from {
      opacity: 0;
    }
  }
</style>

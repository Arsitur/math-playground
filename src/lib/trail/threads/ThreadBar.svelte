<!--
@component Next to a thread that is selected: writing on it and taking it away, for hands that are
not on a keyboard.
-->
<script lang="ts">
  import Write from '@lucide/svelte/icons/pen-line';
  import Trash from '@lucide/svelte/icons/trash-2';
  import { board } from '../../board/current.svelte';
  import { surface } from '../../board/surface';
  import type { ThreadObject } from '../../board/types';
  import { removeSelection } from '../../ui/actions';
  import { keysOf, run } from '../../ui/commands';
  import IconButton from '../../ui/IconButton.svelte';
  import { curveOf } from './curves.svelte';
  import { pointOn } from './path';

  const thread = $derived.by((): ThreadObject | null => {
    const only = board.selection.length === 1 ? board.get(board.selection[0]) : undefined;
    return only?.type === 'thread' ? only : null;
  });
  const middle = $derived.by(() => {
    const curve = thread && curveOf(thread);
    return curve ? board.camera.toScreen(pointOn(curve, 0.5)) : null;
  });

  let width = $state(0);
  let height = $state(0);

  const place = $derived.by(() => {
    if (!middle) return { x: 0, y: 0 };
    const { w } = board.camera.screen;
    const x = Math.min(Math.max(middle.x - width / 2, 12), Math.max(w - width - 12, 12));
    const free = 14 + 12 * Math.max(1, board.camera.z);
    const above = middle.y - free - height;
    return { x: Math.round(x), y: Math.round(above >= 70 ? above : middle.y + free) };
  });
  const visible = $derived(
    middle !== null &&
      !board.camera.moving &&
      board.past === null &&
      board.tool === 'select' &&
      board.inside === null &&
      !surface()?.dragging
  );
</script>

{#if thread && visible}
  <div
    class="bar floating"
    bind:offsetWidth={width}
    bind:offsetHeight={height}
    role="toolbar"
    aria-label="Thread"
    style:translate="{place.x}px {place.y}px"
  >
    {#if thread.kind === 'link'}
      <IconButton icon={Write} label="Write on it" keys="enter" onclick={() => run('thread.write')} />
    {/if}
    <IconButton
      icon={Trash}
      label="Delete"
      keys={keysOf('delete')}
      danger
      onclick={removeSelection}
    />
  </div>
{/if}

<style>
  .bar {
    position: absolute;
    top: 0;
    left: 0;
    display: flex;
    padding: 4px;
    pointer-events: auto;
  }
</style>

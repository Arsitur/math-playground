<!--
  @component Words and math on the board. Draws itself quietly until somebody goes inside, and
  tells the board how large it turned out to be.
-->
<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { board } from '../../board/current.svelte';
  import type { NoteObject } from '../../board/types';
  import { cssColor } from '../../theme/theme.svelte';
  import type { Range } from '../../ui/math/numbers';
  import { withLineAbove, withMath } from './doc';
  import './note.css';
  import NoteEditor from './NoteEditor.svelte';
  import NoteView from './NoteView.svelte';

  let { object }: { object: NoteObject } = $props();

  const inside = $derived(board.inside === object.id);
  const active = $derived(board.selection.length === 1 && board.selection[0] === object.id);

  /** In letters, when somebody has set it. */
  const width = $derived(object.fixed ? object.w / object.size : undefined);

  let root: HTMLElement;
  let editor = $state<ReturnType<typeof NoteEditor>>();
  /** Follows `inside`, after the editor had its last word. */
  let open = $state(false);

  $effect.pre(() => {
    if (!inside) untrack(() => editor?.end());
    open = inside;
  });

  onMount(() => {
    const { id } = object;
    const watch = new ResizeObserver(([{ borderBoxSize }]) => {
      const [{ inlineSize: w, blockSize: h }] = borderBoxSize;
      const now = board.objects.get(id);
      // nothing to say about a note that is not on the page
      if (now?.type !== 'note' || w === 0) return;
      board.measured(id, now.fixed ? { h } : { w, h });
    });
    watch.observe(root);
    return () => watch.disconnect();
  });

  const change = (patch: Partial<NoteObject>, label: string) =>
    board.update<NoteObject>(object.id, patch, label);

  const DOUBLE = 350;
  let tapped = -Infinity;

  /** Numbers take presses for themselves, so a click on one is passed on from here. */
  function tap(e: PointerEvent) {
    const twice = e.timeStamp - tapped < DOUBLE;
    tapped = e.timeStamp;
    if (!twice) return board.select([object.id]);
    const box = root.getBoundingClientRect();
    const { z } = board.camera;
    board.enter(object.id, {
      x: object.x + (e.clientX - box.left) / z,
      y: object.y + (e.clientY - box.top) / z
    });
  }
</script>

<div
  class={['note', object.font, { fixed: object.fixed }]}
  bind:this={root}
  style:width={object.fixed ? `${object.w}px` : undefined}
  style:font-size="{object.size}px"
  style:color={cssColor(object.color)}
>
  {#if open}
    <NoteEditor bind:this={editor} {object} {width} />
  {:else}
    <NoteView
      doc={object.doc}
      {active}
      {width}
      onadd={(line, latex) => change({ doc: withLineAbove(object.doc, line, latex) }, 'Add a line')}
      onrange={(line, range: Range) =>
        change({ doc: withMath(object.doc, line, { range: [...range] }) }, 'Change range')}
      ontap={tap}
    />
  {/if}
</div>

<style>
  .note {
    width: max-content;
    min-width: 0.6em;
    font-family: var(--font-board);
    line-height: 1.45;
  }

  .sans {
    font-family: var(--font-ui);
  }

  .hand {
    font-family: var(--font-hand);
    line-height: 1.3;
  }
</style>

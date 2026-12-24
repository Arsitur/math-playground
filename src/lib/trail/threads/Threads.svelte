<!-- @component All threads that can be seen, under the things that they tie together. -->
<script lang="ts">
  import { untrack } from 'svelte';
  import { board } from '../../board/current.svelte';
  import { boundsOf, encloses, grow, overlaps } from '../../board/geometry';
  import type { Box, ThreadObject } from '../../board/types';
  import { threads } from './curves.svelte';
  import { pointed } from './pointed.svelte';
  import Thread from './Thread.svelte';

  /** A curve never swings out further than this around its two ends. */
  const SWING = 270;

  /** The screen and a good deal around it, so that moving about seldom changes what is here. */
  let region = $state.raw<Box>({ x: 0, y: 0, w: 0, h: 0 });
  $effect.pre(() => {
    const { view } = board.camera;
    const now = untrack(() => region);
    if (now.w > 0 && encloses(now, view) && view.w > now.w * 0.2) return;
    region = grow(view, Math.max(view.w, view.h) * 0.5);
  });

  const selected = $derived(new Set(board.selection));
  const near = ({ id, a, b }: ThreadObject): boolean =>
    pointed.id !== null && (pointed.id === id || pointed.id === a || pointed.id === b);

  const shown = $derived(
    threads.all.filter((t) => {
      // those that only say what shows what would be a cobweb if all of them were there
      const wanted =
        t.kind !== 'view' || selected.has(t.a) || selected.has(t.b) || selected.has(t.id) || near(t);
      if (!wanted) return false;
      const [a, b] = [board.get(t.a), board.get(t.b)];
      return !!a && !!b && overlaps(grow(boundsOf([a, b])!, SWING), region);
    })
  );
</script>

<div class="threads" {@attach (node) => pointed.follow(node)}>
  {#each shown as thread (thread.id)}
    <Thread {thread} near={near(thread)} lit={pointed.id === thread.id} />
  {/each}
</div>

<style>
  .threads {
    position: absolute;
    top: 0;
    left: 0;
  }
</style>

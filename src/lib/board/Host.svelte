<!--
@component One object on the board: puts its view in the right place, and keeps the others out of
trouble when it fails.
-->
<script lang="ts">
  import { findKind } from '../objects/registry';
  import Broken from './Broken.svelte';
  import { board } from './current.svelte';

  let { id, place }: { id: string; place: number } = $props();

  const object = $derived(board.get(id));
  const View = $derived(object && findKind(object.type)?.view);
  const inside = $derived(board.inside === id);
</script>

{#if object && View}
  <div
    class={['host', { inside, frame: object.type === 'idea' }]}
    data-object={id}
    data-type={object.type}
    style:transform="translate({object.x}px, {object.y}px)"
    style:width="{object.w}px"
    style:height="{object.h}px"
    style:z-index={place}
  >
    <svelte:boundary onerror={(error) => console.error(error)}>
      <View {object} />
      {#snippet failed(_, retry)}<Broken {object} {retry} />{/snippet}
    </svelte:boundary>
  </div>
{/if}

<style>
  /*
   * Placed with a transform and not with left and top: those are rounded to whole pixels of the
   * page, and at 1600% one of them is as wide as a finger.
   */
  .host {
    position: absolute;
    top: 0;
    left: 0;
    contain: layout style;
  }

  .host.inside {
    user-select: text;
    -webkit-user-select: text;
  }

  /* things inside an idea are reached through it; its title and border are found by themselves */
  .host.frame {
    pointer-events: none;
  }
</style>

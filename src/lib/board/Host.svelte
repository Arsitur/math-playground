<!--
@component One object on the board: puts its view in the right place, and keeps the others out of
trouble when it fails.
-->
<script lang="ts">
  import { findKind } from '../objects/registry';
  import Broken from './Broken.svelte';
  import { board } from './current.svelte';

  interface Props {
    id: string;
    /** Its place among the others, from back to front. */
    place: number;
    /** How much further up it goes while somebody is busy with it. */
    lift: number;
  }
  let { id, place, lift }: Props = $props();

  const object = $derived(board.get(id));
  const kind = $derived(object && findKind(object.type));
  const View = $derived(kind?.view);
  const inside = $derived(board.inside === id);
  let over = $state(false);
  const isOnTop = $derived(kind?.reaches && (inside || over || board.selection.includes(id)));
</script>

{#if object && View}
  <!-- the pointer only decides what is drawn on top; whatever it can do is inside -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class={['host', { inside, open: object.type === 'idea' || object.type === 'shape' }]}
    data-object={id}
    data-type={object.type}
    style:transform="translate({object.x}px, {object.y}px)"
    style:width="{object.w}px"
    style:height="{object.h}px"
    style:z-index={isOnTop ? place + lift : place}
    onpointerenter={() => (over = true)}
    onpointerleave={() => (over = false)}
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

  /* what is inside an idea or a circle is reached through it; its border is found by itself */
  .host.open {
    pointer-events: none;
  }
</style>

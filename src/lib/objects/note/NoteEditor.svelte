<!-- @component A note while somebody is writing in it. On the page only as long as they are. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { board } from '../../board/current.svelte';
  import type { Color, NoteObject, Point } from '../../board/types';
  import { Editing } from './editing';
  import { writing } from './writing.svelte';

  let { object, width }: { object: NoteObject; width: number | undefined } = $props();

  let host: HTMLElement;
  let editing: Editing | undefined;

  /** Where the note was clicked to get in, on the screen. */
  function entrance(): Point | null {
    const at = board.insideAt;
    if (!at) return null;
    const box = host.getBoundingClientRect();
    const { z } = board.camera;
    return { x: box.left + (at.x - object.x) * z, y: box.top + (at.y - object.y) * z };
  }

  onMount(() => {
    const made = new Editing(host, object, () => width);
    editing = made;
    writing.now = made;
    const at = entrance();
    // a formula can only become a field after this update, which is still before the next key
    queueMicrotask(() => {
      if (editing === made) made.start(at);
    });
    return () => {
      editing = undefined;
      if (writing.now === made) writing.now = null;
      made.destroy();
      // not in the middle of an update, which may be the one that takes this off the page
      if (made.empty) queueMicrotask(() => made.discard());
    };
  });

  $effect(() => {
    const { doc } = object;
    editing?.show(doc);
  });

  /** To be called before this is taken off the page: the last word still has to be read. */
  export function end(): void {
    editing?.end();
  }

  /** A colour was picked somewhere on the page while the words in here have the keyboard. */
  const paint = (node: HTMLElement) => {
    const pick = (e: Event) => {
      if (editing?.color((e as CustomEvent<Color>).detail)) e.preventDefault();
    };
    node.addEventListener('boardcolor', pick);
    return () => node.removeEventListener('boardcolor', pick);
  };
</script>

<div class="words" bind:this={host} {@attach paint}></div>

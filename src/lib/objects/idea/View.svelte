<!-- @component The frame of an idea, with its title above the top left corner. -->
<script lang="ts">
  import { untrack } from 'svelte';
  import { board } from '../../board/current.svelte';
  import type { Gesture } from '../../board/store.svelte';
  import type { IdeaObject } from '../../board/types';
  import { cssColor } from '../../theme/theme.svelte';
  import { MOODS } from './moods';

  let { object }: { object: IdeaObject } = $props();

  const editing = $derived(board.inside === object.id);
  const isHeader = $derived(object.style === 'header');
  const mood = $derived(MOODS.find((m) => m.value === object.mood));
  /** How wide it is on the screen. */
  const width = $derived(object.w * board.camera.rest);
  // from far away the title is what one looks for, so it never gets smaller than this on screen,
  // except where that would only cover the title of the idea around it
  const size = $derived(
    object.idea !== null && width < 120 ? 21 : Math.max(21, 14 / board.camera.rest)
  );
  const titleSize = $derived(isHeader ? Math.max(24, 16 / board.camera.rest) : size);
  // Generous room for titles before truncating cleanly with ellipsis.
  const longest = $derived(
    width < 48 ? object.w : Math.max(object.w, titleSize * (isHeader ? 24 : 20))
  );
  // the same for its frame: a hairline that is thinner than a pixel disappears
  const line = $derived(Math.max(1.5, 1 / board.camera.rest));

  let field = $state<HTMLInputElement>();
  /** Every letter goes to the board at once, but all of them are one step to undo. */
  let naming: Gesture | null = null;

  $effect(() => {
    if (!editing || !field) return;
    // the object is a new one after every letter, which is no reason to start over
    const { id, title, style } = untrack(() => object);
    const fontPx = untrack(() => titleSize);
    const gesture = untrack(() => board.gesture('Name idea'));
    naming = gesture;
    field.value = title;
    field.focus();
    field.select();
    return () => {
      const now = board.objects.get(id) as IdeaObject | undefined;
      const trimmed = now?.title.trim();
      const patch: Partial<IdeaObject> = {};
      if (trimmed !== undefined && trimmed !== now?.title) patch.title = trimmed;
      if (style === 'header' && now && trimmed) {
        const estimated = trimmed.length * fontPx * 0.58 + 18;
        const measured = (field?.scrollWidth ?? 0) + 18;
        const needed = Math.min(1200, Math.ceil(Math.max(estimated, measured)));
        if (needed > now.w) patch.w = needed;
      }
      if (gesture.open && Object.keys(patch).length > 0) gesture.update(id, patch);
      gesture.commit();
      naming = null;
    };
  });

  function key(e: KeyboardEvent) {
    if (e.isComposing) return;
    if (e.key === 'Escape') naming?.cancel();
    else if (e.key !== 'Enter') return;
    board.leave();
    e.preventDefault();
    e.stopPropagation();
  }
</script>

<div
  class={['outline', { header: isHeader }]}
  style:border-width={isHeader ? undefined : `${line}px`}
  style:border-bottom-width={isHeader ? `${line}px` : undefined}
  style:color={object.color === 'ink' ? undefined : cssColor(object.color)}
></div>
<div
  class={['title', { headerTitle: isHeader }]}
  data-idea-title={object.id}
  style:font-size="{titleSize}px"
  style:max-width={editing ? undefined : `${longest}px`}
>
  {#if mood}
    {const Icon = $derived(mood.icon)}
    <span class="mood" style:color={cssColor(mood.color)} title={mood.label}>
      <Icon size="0.86em" strokeWidth={2} />
    </span>
  {/if}
  {#if editing}
    <span class="grow" data-text={object.title || 'Name this idea'}>
      <input
        bind:this={field}
        oninput={(e) => naming?.update(object.id, { title: e.currentTarget.value })}
        onkeydown={key}
        onblur={() => editing && board.leave()}
        maxlength="200"
        size="1"
        placeholder="Name this idea"
        aria-label="Name of the idea"
        enterkeyhint="done"
        autocomplete="off"
        spellcheck="false"
      />
    </span>
  {:else}
    <span
      class={['name', { empty: !object.title }]}
      style:color={object.color === 'ink' ? undefined : cssColor(object.color)}
    >
      {object.title || 'Idea'}
    </span>
  {/if}
</div>

<style>
  .outline {
    position: absolute;
    inset: 0;
    border: 1.5px solid var(--line-strong);
    border-radius: 16px;
  }

  .outline[style*='color'] {
    border-color: color-mix(in srgb, currentColor 45%, var(--paper));
  }

  .outline.header {
    border: 0;
    border-bottom: 1.5px solid var(--line-strong);
    border-radius: 0;
  }

  .outline.header[style*='color'] {
    border-bottom-color: color-mix(in srgb, currentColor 55%, var(--paper));
  }

  .title {
    position: absolute;
    bottom: 100%;
    left: 0;
    box-sizing: border-box;
    display: flex;
    gap: 0.35em;
    align-items: center;
    padding: 0 0.3em 0.28em 0.35em;
    color: var(--ink);
    font-family: var(--font-board);
    font-weight: 500;
    line-height: 1.25;
    white-space: nowrap;
    pointer-events: auto;
  }

  .title.headerTitle {
    bottom: 6px;
    left: 0;
    padding: 0 0.25em 0.1em 0;
    font-weight: 600;
  }

  .mood {
    display: flex;
    flex: none;
  }

  .name {
    min-width: 0;
    flex: 0 1 auto;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .empty {
    color: var(--faint);
  }

  /* an input as wide as what is in it */
  .grow {
    display: inline-grid;
    min-width: 0;
  }

  .grow::after {
    grid-area: 1 / 1;
    height: 0;
    visibility: hidden;
    white-space: pre;
    content: attr(data-text) ' ';
  }

  input {
    grid-area: 1 / 1;
    width: 100%;
    min-width: 0;
    padding: 0;
    border: 0;
    outline: none;
    background: none;
    font: inherit;
    line-height: inherit;
  }

  input::placeholder {
    color: var(--faint);
    opacity: 1;
  }
</style>

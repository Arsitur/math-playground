<!-- @component Toggle between header rule and frame, and mark an idea's mood. -->
<script lang="ts">
  import Frame from '@lucide/svelte/icons/frame';
  import Heading from '@lucide/svelte/icons/heading';
  import { board } from '../../board/current.svelte';
  import type { IdeaObject } from '../../board/types';
  import IconButton from '../../ui/IconButton.svelte';
  import { MOODS } from './moods';

  let { object }: { object: IdeaObject } = $props();

  const isHeader = $derived(object.style === 'header');

  function toggleStyle() {
    if (isHeader) {
      board.update<IdeaObject>(
        object.id,
        { style: 'frame', h: Math.max(object.h, 240) },
        'Switch to frame'
      );
    } else {
      board.update<IdeaObject>(
        object.id,
        { style: 'header', h: 44 },
        'Switch to header'
      );
    }
  }
</script>

<IconButton
  icon={isHeader ? Frame : Heading}
  label={isHeader ? 'Switch to frame' : 'Switch to header'}
  pressed={isHeader}
  onclick={toggleStyle}
/>
{#each MOODS as { value, label, icon, color } (value)}
  <IconButton
    {icon}
    {label}
    tint={color}
    pressed={object.mood === value}
    onclick={() =>
      board.update<IdeaObject>(
        object.id,
        { mood: object.mood === value ? 'none' : value },
        'Mark idea'
      )}
  />
{/each}

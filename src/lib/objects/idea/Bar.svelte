<!-- @component Marks an idea as a question, an insight, true or false. -->
<script lang="ts">
  import { board } from '../../board/current.svelte';
  import type { IdeaObject } from '../../board/types';
  import IconButton from '../../ui/IconButton.svelte';
  import { MOODS } from './moods';

  let { object }: { object: IdeaObject } = $props();
</script>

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

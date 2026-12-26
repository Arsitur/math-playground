<!--
@component Buttons that later features add to the top right go here. Use `IconButton`, so that
they look like the ones next to them. What a feature adds to the board itself is imported here too,
so that it is known before the board shows.
-->
<script lang="ts">
  import Clock from '@lucide/svelte/icons/history';
  import List from '@lucide/svelte/icons/list-tree';
  import SettingsIcon from '@lucide/svelte/icons/settings';
  import { MediaQuery } from 'svelte/reactivity';
  import { board } from '../board/current.svelte';
  import '../trail';
  import { film } from '../trail/time/film.svelte';
  import { keysOf, run } from './commands';
  import IconButton from './IconButton.svelte';
  import { shell } from './shell.svelte';

  /** Here the past is in the menu of the board, or its name would have no room. */
  const slim = new MediaQuery('max-width: 480px');
</script>

<IconButton
  icon={List}
  label="All ideas"
  keys={keysOf('ideas')}
  pressed={shell.left === 'ideas'}
  disabled={board.past !== null}
  onclick={() => run('ideas')}
/>
{#if !slim.current}
  <IconButton
    icon={Clock}
    label="The board through time"
    keys={keysOf('time')}
    pressed={film.on}
    disabled={film.length === 0}
    onclick={() => run('time')}
  />
{/if}
<IconButton
  icon={SettingsIcon}
  label="Settings"
  keys={keysOf('settings')}
  pressed={shell.settings}
  onclick={() => run('settings')}
/>

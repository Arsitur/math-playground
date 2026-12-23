<!--
@component Shows what a control does, with its shortcut. There is one for the whole app, in
`App.svelte`; controls ask for it with `{@attach tip('Duplicate', 'mod+d')}` from `tip.svelte.ts`.
-->
<script lang="ts">
  import { shown } from './keys';
  import { boxOf, placeBeside } from './place';
  import { tips } from './tip.svelte';

  let element = $state<HTMLElement>();

  $effect(() => {
    const { now } = tips;
    if (!now || !element) return;
    // on top of dialogs too
    element.showPopover?.();
    const size = { w: element.offsetWidth, h: element.offsetHeight };
    const screen = { w: innerWidth, h: innerHeight };
    const at = placeBeside(boxOf(now.anchor), size, screen, 'top', 'center', 6);
    element.style.left = `${at.x}px`;
    element.style.top = `${at.y}px`;
    return () => element?.hidePopover?.();
  });
</script>

<div class={['tip', { on: tips.now }]} bind:this={element} popover="manual" role="tooltip">
  {#if tips.now}
    <span>{tips.now.text}</span>
    {#if tips.now.keys}
      <span class="keys">
        {#each shown(tips.now.keys) as key, i (i)}<kbd>{key}</kbd>{/each}
      </span>
    {/if}
  {/if}
</div>

<style>
  .tip {
    position: fixed;
    z-index: 100;
    display: none;
    gap: 8px;
    align-items: center;
    width: max-content;
    max-width: 280px;
    margin: 0;
    padding: 5px 9px;
    border: 1px solid var(--line);
    border-radius: var(--r-s);
    background: var(--raised);
    color: var(--ink);
    font-size: 12.5px;
    line-height: 18px;
    pointer-events: none;
  }

  .tip.on {
    display: flex;
  }

  .keys {
    display: flex;
    gap: 3px;
  }

  kbd {
    min-width: 16px;
    color: var(--muted);
    font: inherit;
    text-align: center;
  }
</style>

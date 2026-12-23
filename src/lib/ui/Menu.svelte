<!--
@component A list of things to do, next to a button or where the pointer is. Open as long as it
exists. Arrows, Home, End and first letters move around, Enter chooses, Escape closes.

`items` holds what can be chosen; a `'line'` separates groups. Lines at the ends or next to each
other are left out, so groups may be empty.
-->
<script lang="ts" module>
  import type { Component } from 'svelte';

  export interface MenuItem {
    label: string;
    icon?: Component<{ size?: number | string; strokeWidth?: number | string }>;
    keys?: string;
    /** A few more words, shown quietly on the right when there are no `keys`. */
    hint?: string;
    /** For choices: shows a check mark when true. */
    checked?: boolean;
    disabled?: boolean;
    danger?: boolean;
    run: () => void;
  }
</script>

<script lang="ts">
  import Check from '@lucide/svelte/icons/check';
  import { onMount } from 'svelte';
  import type { Point } from '../board/types';
  import { plain } from './fuzzy';
  import { written } from './keys';
  import type { Align, Side } from './place';
  import Popover from './Popover.svelte';

  interface Props {
    items: readonly (MenuItem | 'line')[];
    anchor: Element | Point;
    side?: Side;
    align?: Align;
    label: string;
    onclose: () => void;
  }
  let { items, anchor, side = 'bottom', align = 'start', label, onclose }: Props = $props();

  let list: HTMLElement;
  let typed = '';
  let timer: ReturnType<typeof setTimeout> | undefined;

  const tidy = $derived(
    items.filter((item, i) => {
      if (item !== 'line') return true;
      const next = items.slice(i + 1).find((other) => other !== 'line');
      return next !== undefined && items[i - 1] !== 'line' && i > 0;
    })
  );
  const choices = $derived(items.some((item) => item !== 'line' && item.checked !== undefined));

  const buttons = () => [...list.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];

  function choose(item: MenuItem) {
    onclose();
    item.run();
  }

  function key(e: KeyboardEvent) {
    const all = buttons();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const go = (i: number) => {
      all[(i + all.length) % all.length]?.focus();
      e.preventDefault();
    };
    if (e.key === 'ArrowDown') go(at + 1);
    else if (e.key === 'ArrowUp') go(at < 0 ? all.length - 1 : at - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(all.length - 1);
    else if (e.key === 'Tab') {
      e.preventDefault();
      onclose();
    } else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey) {
      typed += plain(e.key);
      clearTimeout(timer);
      timer = setTimeout(() => (typed = ''), 600);
      const found = all.findIndex((b) => plain(b.textContent!.trim()).startsWith(typed));
      if (found >= 0) go(found);
    }
    e.stopPropagation();
  }

  onMount(() => () => clearTimeout(timer));
</script>

<Popover {anchor} {side} {align} {label} role="menu" takes modal {onclose}>
  <!-- the panel around it has the focus until an item gets it -->
  <div class="menu" bind:this={list} role="presentation">
    {#each tidy as item, i (i)}
      {#if item === 'line'}
        <hr />
      {:else}
        {const Icon = $derived(item.icon)}
        <button
          type="button"
          role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
          aria-checked={item.checked}
          class={{ danger: item.danger }}
          disabled={item.disabled}
          tabindex="-1"
          onclick={() => choose(item)}
          onpointermove={(e) => e.pointerType === 'mouse' && e.currentTarget.focus()}
        >
          {#if choices}
            <span class="icon">{#if item.checked}<Check size={16} strokeWidth={2} />{/if}</span>
          {:else if Icon}
            <span class="icon"><Icon size={16} strokeWidth={1.75} /></span>
          {/if}
          <span class="label">{item.label}</span>
          {#if item.keys}
            <span class="hint keys">{written(item.keys)}</span>
          {:else if item.hint}
            <span class="hint">{item.hint}</span>
          {/if}
        </button>
      {/if}
    {/each}
  </div>
</Popover>

<svelte:window onkeydowncapture={(e) => e.key !== 'Escape' && key(e)} />

<style>
  .menu {
    display: grid;
    min-width: 200px;
  }

  button {
    display: flex;
    gap: 10px;
    align-items: center;
    min-height: 32px;
    padding: 0 10px;
    border: 0;
    border-radius: 8px;
    outline: none;
    background: none;
    font-size: 13.5px;
    text-align: left;
  }

  button:focus {
    background: var(--raised);
  }

  .icon {
    display: grid;
    flex: none;
    width: 16px;
    color: var(--muted);
    place-items: center;
  }

  .label {
    flex: 1;
    white-space: nowrap;
  }

  .hint {
    padding-left: 20px;
    color: var(--faint);
    font-size: 12.5px;
  }

  .danger,
  .danger .icon {
    color: var(--c-red);
  }

  button:disabled {
    color: var(--faint);
    cursor: default;
  }

  hr {
    width: calc(100% - 12px);
    height: 1px;
    margin: 5px 6px;
    border: 0;
    background: var(--line);
  }

  @media (pointer: coarse) {
    button {
      min-height: 44px;
      font-size: 15px;
    }

    /* nobody has a keyboard at hand while using a finger */
    .keys {
      display: none;
    }
  }
</style>

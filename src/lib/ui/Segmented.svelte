<!--
@component One of a few choices, side by side. Works like a group of radio buttons.

- `options`: `value`, `label`, and maybe an `icon` that is shown instead of the label
- `label`: what is being chosen
-->
<script lang="ts" generics="T extends string | number">
  import type { Component } from 'svelte';
  import { tip } from './tip.svelte';

  interface Props {
    options: readonly {
      value: T;
      label: string;
      icon?: Component<{ size?: number | string; strokeWidth?: number | string }>;
    }[];
    value: T | null;
    label: string;
    onchange: (value: T) => void;
  }
  let { options, value, label, onchange }: Props = $props();

  let row: HTMLElement;

  function key(e: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const all = [...row.querySelectorAll('button')];
    const next = (all.indexOf(e.target as HTMLButtonElement) + step + all.length) % all.length;
    all[next].focus();
    onchange(options[next].value);
  }
</script>

<div
  class="row"
  bind:this={row}
  role="radiogroup"
  aria-label={label}
  tabindex="-1"
  onkeydown={key}
>
  {#each options as option, i (option.value)}
    {const Icon = $derived(option.icon)}
    <button
      type="button"
      role="radio"
      aria-checked={value === option.value}
      aria-label={option.label}
      tabindex={value === option.value || (value === null && i === 0) ? 0 : -1}
      onclick={() => onchange(option.value)}
      onmousedown={(e) => e.preventDefault()}
      {@attach Icon ? tip(option.label) : undefined}
    >
      {#if Icon}<Icon size={16} strokeWidth={1.75} />{:else}{option.label}{/if}
    </button>
  {/each}
</div>

<style>
  .row {
    display: flex;
    gap: 2px;
    padding: 2px;
    border-radius: var(--r-m);
    background: var(--raised);
  }

  button {
    display: grid;
    flex: 1 1 auto;
    min-width: 32px;
    min-height: 28px;
    padding: 0 9px;
    place-items: center;
    border: 0;
    border-radius: 8px;
    background: none;
    color: var(--muted);
    font-size: 13px;
    white-space: nowrap;
    transition:
      background-color var(--fast),
      color var(--fast);
  }

  button[aria-checked='true'] {
    background: var(--surface);
    color: var(--ink);
    box-shadow: 0 0 0 1px var(--line);
  }

  /* on dark paper, what lies on top is lighter */
  :global([data-theme='night']) button[aria-checked='true'] {
    background: color-mix(in srgb, var(--ink) 13%, var(--surface));
    box-shadow: none;
  }

  @media (hover: hover) {
    button:hover {
      color: var(--ink);
    }
  }

  @media (pointer: coarse) {
    button {
      min-width: 44px;
      min-height: 40px;
      font-size: 14.5px;
    }
  }
</style>

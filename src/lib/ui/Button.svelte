<!--
@component A button with words on it.

- `tone`: `plain` (default), `strong` for the one main action, `danger` for what cannot be undone
- `icon`: shown before the words
- `keys`: its shortcut, shown when hovering
-->
<script lang="ts">
  import type { Component, Snippet } from 'svelte';
  import { tip } from './tip.svelte';

  interface Props {
    tone?: 'plain' | 'strong' | 'danger' | 'quiet';
    icon?: Component<{ size?: number | string; strokeWidth?: number | string }>;
    keys?: string;
    disabled?: boolean;
    type?: 'button' | 'submit';
    /** Fills the row it is in. */
    wide?: boolean;
    onclick?: (e: MouseEvent & { currentTarget: HTMLButtonElement }) => void;
    children: Snippet;
  }
  let {
    tone = 'plain',
    icon: Icon,
    keys,
    disabled = false,
    type = 'button',
    wide = false,
    onclick,
    children
  }: Props = $props();
</script>

<button
  {type}
  class={[tone, { wide }]}
  {disabled}
  {onclick}
  onmousedown={(e) => e.preventDefault()}
  {@attach keys ? tip('Shortcut', keys) : undefined}
>
  {#if Icon}<Icon size={16} strokeWidth={1.75} />{/if}
  <span>{@render children()}</span>
</button>

<style>
  button {
    display: inline-flex;
    flex: none;
    gap: 7px;
    align-items: center;
    justify-content: center;
    min-height: 32px;
    padding: 0 12px;
    border: 1px solid var(--line);
    border-radius: var(--r-m);
    background: var(--surface);
    color: var(--ink);
    font-size: 13.5px;
    font-weight: 500;
    white-space: nowrap;
    transition:
      background-color var(--fast),
      border-color var(--fast);
  }

  .wide {
    width: 100%;
  }

  .quiet {
    border-color: transparent;
    background: none;
    color: var(--muted);
  }

  .strong {
    border-color: var(--ink);
    background: var(--ink);
    color: var(--paper);
  }

  .danger {
    border-color: color-mix(in srgb, var(--c-red) 55%, var(--surface));
    color: var(--c-red);
  }

  @media (hover: hover) {
    button:hover {
      background: var(--raised);
    }

    .quiet:hover {
      color: var(--ink);
    }

    .strong:hover {
      background: color-mix(in srgb, var(--ink) 88%, var(--paper));
    }
  }

  button:disabled {
    opacity: 0.45;
    cursor: default;
  }

  @media (pointer: coarse) {
    button {
      min-height: 44px;
      padding: 0 16px;
    }
  }
</style>

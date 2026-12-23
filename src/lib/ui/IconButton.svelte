<!--
@component A square button with only an icon.

- `icon`: a Lucide icon, or any component that takes `size` and `strokeWidth`
- `label`: what it does; read out loud and shown when hovering
- `keys`: its shortcut, shown with the label
- `pressed`: for buttons that are on or off; leave it out for all others
- `tint`: a palette colour for the icon while it is pressed, when that colour means something
- `small`: 28 px instead of 32 (fingers always get 44)
-->
<script lang="ts">
  import type { Component } from 'svelte';
  import type { Color } from '../board/types';
  import { tip } from './tip.svelte';

  interface Props {
    icon: Component<{ size?: number | string; strokeWidth?: number | string }>;
    label: string;
    keys?: string;
    pressed?: boolean;
    disabled?: boolean;
    danger?: boolean;
    tint?: Color;
    small?: boolean;
    /** For buttons that open a menu. */
    expanded?: boolean;
    onclick: (e: MouseEvent & { currentTarget: HTMLButtonElement }) => void;
  }
  let {
    icon: Icon,
    label,
    keys,
    pressed,
    disabled = false,
    danger = false,
    tint,
    small = false,
    expanded,
    onclick
  }: Props = $props();
</script>

<button
  type="button"
  class={{ danger, small, open: expanded }}
  aria-label={label}
  aria-pressed={pressed}
  aria-haspopup={expanded === undefined ? undefined : 'menu'}
  aria-expanded={expanded}
  {disabled}
  style:--on={tint ? `var(--c-${tint})` : undefined}
  {onclick}
  onmousedown={(e) => e.preventDefault()}
  {@attach tip(label, keys)}
>
  <Icon size={18} strokeWidth={1.75} />
</button>

<style>
  button {
    display: grid;
    flex: none;
    width: 32px;
    height: 32px;
    padding: 0;
    place-items: center;
    border: 0;
    border-radius: var(--r-m);
    background: none;
    color: var(--muted);
    transition:
      background-color var(--fast),
      color var(--fast);
  }

  .small {
    width: 28px;
    height: 28px;
    border-radius: 8px;
  }

  @media (hover: hover) {
    button:hover {
      background: var(--raised);
      color: var(--ink);
    }
  }

  button:active,
  .open,
  button[aria-pressed='true'] {
    background: var(--raised);
    color: var(--on, var(--ink));
  }

  .danger:active,
  .danger:hover {
    color: var(--c-red);
  }

  button:disabled {
    background: none;
    color: var(--faint);
    opacity: 0.5;
    cursor: default;
  }

  :focus-visible {
    outline-offset: -2px;
  }

  @media (pointer: coarse) {
    button,
    .small {
      width: 44px;
      height: 44px;
      border-radius: var(--r-m);
    }
  }
</style>

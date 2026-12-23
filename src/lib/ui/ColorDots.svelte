<!--
@component The palette as a row of dots.

- `value`: the current colour, or null when there is none or several
- `label`: what the colour is for, for screen readers
- `colors`: which ones to offer; all of them unless told otherwise
- `wrap`: in two rows
- `onpick`: called with the colour that was chosen
-->
<script lang="ts">
  import { COLORS, type Color } from '../board/types';
  import { tip } from './tip.svelte';

  interface Props {
    value: Color | null;
    label?: string;
    colors?: readonly Color[];
    wrap?: boolean;
    onpick: (color: Color) => void;
  }
  let { value, label = 'Colour', colors = COLORS, wrap = false, onpick }: Props = $props();

  let row: HTMLElement;
  const name = (c: Color) => (c === 'ink' ? 'Ink' : c[0].toUpperCase() + c.slice(1));

  function key(e: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const dots = [...row.querySelectorAll('button')];
    const at = dots.indexOf(e.target as HTMLButtonElement);
    const next = (at + step + dots.length) % dots.length;
    dots[next].focus();
    onpick(colors[next]);
  }
</script>

<div
  class={['dots', { wrap }]}
  bind:this={row}
  role="radiogroup"
  aria-label={label}
  tabindex="-1"
  onkeydown={key}
  style:--columns={Math.ceil(colors.length / 2)}
>
  {#each colors as color, i (color)}
    <button
      type="button"
      role="radio"
      aria-checked={value === color}
      aria-label={name(color)}
      tabindex={value === color || (value === null && i === 0) ? 0 : -1}
      style:--dot="var(--c-{color})"
      onclick={() => onpick(color)}
      onmousedown={(e) => e.preventDefault()}
      {@attach tip(name(color))}
    ></button>
  {/each}
</div>

<style>
  .dots {
    display: flex;
    align-items: center;
  }

  .wrap {
    display: grid;
    grid-template-columns: repeat(var(--columns), 1fr);
    justify-items: center;
    width: 100%;
  }

  button {
    position: relative;
    flex: none;
    width: 26px;
    height: 32px;
    padding: 0;
    border: 0;
    border-radius: 8px;
    background: none;
  }

  /* the dot itself, and a ring around the current one */
  button::before,
  button::after {
    position: absolute;
    top: 50%;
    left: 50%;
    border-radius: 50%;
    content: '';
    translate: -50% -50%;
  }

  button::before {
    width: 14px;
    height: 14px;
    background: var(--dot);
    transition: scale var(--fast);
  }

  button::after {
    width: 22px;
    height: 22px;
    border: 1.5px solid var(--dot);
    opacity: 0;
    scale: 0.7;
    transition:
      opacity var(--fast),
      scale var(--fast);
  }

  button[aria-checked='true']::after {
    opacity: 1;
    scale: 1;
  }

  @media (hover: hover) {
    button:hover::before {
      scale: 1.16;
    }
  }

  :focus-visible {
    outline-offset: -2px;
  }

  @media (pointer: coarse) {
    button {
      width: 36px;
      height: 44px;
    }

    button::before {
      width: 18px;
      height: 18px;
    }

    button::after {
      width: 28px;
      height: 28px;
    }
  }
</style>

<!--
@component Widths of a pen as dots that grow. `sizes` from thin to wide, `onpick` with the one
that was chosen. The current one does not have to be among them.
-->
<script lang="ts">
  import { tip } from './tip.svelte';

  interface Props {
    sizes: readonly number[];
    value: number | null;
    label?: string;
    onpick: (size: number) => void;
  }
  let { sizes, value, label = 'Width', onpick }: Props = $props();

  const NAMES = ['Thin', 'Medium', 'Thick', 'Very thick'];
  let row: HTMLElement;

  function key(e: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const all = [...row.querySelectorAll('button')];
    const next = (all.indexOf(e.target as HTMLButtonElement) + step + all.length) % all.length;
    all[next].focus();
    onpick(sizes[next]);
  }
</script>

<div
  class="sizes"
  bind:this={row}
  role="radiogroup"
  aria-label={label}
  tabindex="-1"
  onkeydown={key}
>
  {#each sizes as size, i (size)}
    <button
      type="button"
      role="radio"
      aria-checked={value === size}
      aria-label={NAMES[i] ?? String(size)}
      tabindex={value === size || (!sizes.includes(value ?? -1) && i === 0) ? 0 : -1}
      onclick={() => onpick(size)}
      onmousedown={(e) => e.preventDefault()}
      {@attach tip(NAMES[i] ?? String(size))}
    >
      <span style:--size="{4 + (i * 11) / Math.max(sizes.length - 1, 1)}px"></span>
    </button>
  {/each}
</div>

<style>
  .sizes {
    display: flex;
    align-items: center;
  }

  button {
    display: grid;
    flex: none;
    width: 26px;
    height: 32px;
    padding: 0;
    place-items: center;
    border: 0;
    border-radius: 8px;
    background: none;
    color: var(--faint);
    transition: color var(--fast);
  }

  span {
    width: var(--size);
    height: var(--size);
    border-radius: 50%;
    background: currentColor;
  }

  button[aria-checked='true'] {
    background: var(--raised);
    color: var(--ink);
  }

  @media (hover: hover) {
    button:hover {
      color: var(--ink);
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
  }
</style>

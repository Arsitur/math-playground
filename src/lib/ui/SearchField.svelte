<!--
@component Where one types what one is looking for.

- `label`: what is searched, for screen readers
- `focused`: has the keyboard at once, except where that would cover half of the screen with one
-->
<script lang="ts">
  import Search from '@lucide/svelte/icons/search';
  import { onMount } from 'svelte';

  interface Props {
    value: string;
    label: string;
    focused?: boolean;
    onkeydown?: (e: KeyboardEvent) => void;
  }
  let { value = $bindable(), label, focused = false, onkeydown }: Props = $props();

  let field: HTMLInputElement;

  onMount(() => {
    if (focused && matchMedia('(pointer: fine)').matches) field.focus({ preventScroll: true });
  });
</script>

<label>
  <Search size={16} strokeWidth={1.75} />
  <input
    bind:this={field}
    type="search"
    bind:value
    placeholder="Search"
    aria-label={label}
    autocomplete="off"
    spellcheck="false"
    {onkeydown}
  />
</label>

<style>
  label {
    display: flex;
    flex: 1;
    gap: 8px;
    align-items: center;
    min-width: 0;
    height: 34px;
    padding: 0 10px;
    border: 1px solid var(--line);
    border-radius: var(--r-m);
    color: var(--faint);
  }

  label:focus-within {
    border-color: var(--accent);
  }

  input {
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0;
    border: 0;
    outline: none;
    background: none;
    color: var(--ink);
    appearance: none;
  }

  input::placeholder {
    color: var(--faint);
    opacity: 1;
  }

  input::-webkit-search-cancel-button {
    appearance: none;
  }

  @media (max-width: 640px), (pointer: coarse) {
    label {
      height: 44px;
    }
  }

  /* smaller, and a phone zooms in on it */
  @media (pointer: coarse) {
    input {
      font-size: 16px;
    }
  }
</style>

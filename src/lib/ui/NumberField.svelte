<!--
@component A small field for one number: `0.5`, `1/3`, `2pi`. What cannot be read as a number is put
back to what it was.

- `value`, `onchange(x)`: called when the person is done, never while typing
- `label`: what it is, for those who cannot see it
- `digits`: how many are shown while nobody is writing in it
-->
<script lang="ts">
  import { numberText, readNumber } from './math/numbers';

  interface Props {
    value: number;
    onchange: (x: number) => void;
    label: string;
    digits?: number;
  }
  let { value, onchange, label, digits = 4 }: Props = $props();

  const shown = $derived(numberText(value, digits));

  function done(e: Event & { currentTarget: HTMLInputElement }) {
    const field = e.currentTarget;
    const x = readNumber(field.value);
    // looking at a rounded number and leaving is not a change
    if (Number.isFinite(x) && field.value !== shown) onchange(x);
    field.value = shown;
  }
</script>

<input
  value={shown}
  inputmode="text"
  autocomplete="off"
  spellcheck="false"
  aria-label={label}
  onfocus={(e) => e.currentTarget.select()}
  onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
  onchange={done}
/>

<style>
  input {
    flex: 1;
    width: 0;
    min-width: 0;
    height: 28px;
    padding: 0 4px;
    border: 1px solid transparent;
    border-radius: var(--r-s);
    background: var(--raised);
    font-variant-numeric: tabular-nums;
    text-align: center;
  }

  input:hover {
    border-color: var(--line-strong);
  }

  @media (pointer: coarse) {
    input {
      height: 40px;
    }
  }
</style>

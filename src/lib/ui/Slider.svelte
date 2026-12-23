<!--
@component A number that is dragged.

- `label`: what it is, shown on the left
- `value`, `min`, `max`, `step`
- `show`: how to write the value on the right; the plain number unless told otherwise
- `onchange(value, done)`: called on every move, and once more with `done` when it is let go, so
  that a whole drag can become a single step of undo
-->
<script lang="ts">
  interface Props {
    label: string;
    value: number;
    min: number;
    max: number;
    step?: number;
    show?: (value: number) => string;
    onchange: (value: number, done: boolean) => void;
  }
  let { label, value, min, max, step = 1, show = String, onchange }: Props = $props();

  let input: HTMLInputElement;

  const part = $derived(((value - min) / (max - min || 1)) * 100);

  // the value comes last: a browser forces it between the limits it knows at that moment
  $effect(() => {
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(value);
  });
</script>

<label>
  <span class="name">{label}</span>
  <input
    type="range"
    bind:this={input}
    style:--part="{Math.min(100, Math.max(0, part))}%"
    oninput={(e) => onchange(e.currentTarget.valueAsNumber, false)}
    onchange={(e) => onchange(e.currentTarget.valueAsNumber, true)}
  />
  <output>{show(value)}</output>
</label>

<style>
  label {
    display: flex;
    gap: 10px;
    align-items: center;
    min-height: 32px;
    font-size: 13px;
  }

  .name {
    flex: none;
    color: var(--muted);
  }

  output {
    flex: none;
    min-width: 2.6em;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }

  input {
    flex: 1;
    min-width: 60px;
    height: 24px;
    margin: 0;
    appearance: none;
    background: none;
    cursor: pointer;
  }

  input::-webkit-slider-runnable-track {
    height: 3px;
    border-radius: 2px;
    background: linear-gradient(
      to right,
      var(--muted) var(--part),
      var(--line-strong) var(--part)
    );
  }

  input::-moz-range-track {
    height: 3px;
    border-radius: 2px;
    background: var(--line-strong);
  }

  input::-moz-range-progress {
    height: 3px;
    border-radius: 2px;
    background: var(--muted);
  }

  input::-webkit-slider-thumb {
    width: 16px;
    height: 16px;
    margin-top: -6.5px;
    appearance: none;
    border: 1px solid var(--line-strong);
    border-radius: 50%;
    background: var(--ink);
  }

  input::-moz-range-thumb {
    width: 14px;
    height: 14px;
    border: 1px solid var(--line-strong);
    border-radius: 50%;
    background: var(--ink);
  }

  @media (pointer: coarse) {
    input {
      height: 44px;
    }

    input::-webkit-slider-thumb {
      width: 26px;
      height: 26px;
      margin-top: -11.5px;
    }
  }
</style>

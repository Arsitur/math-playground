<!-- @component Something that is on or off, with its name on the left. -->
<script lang="ts">
  interface Props {
    label: string;
    on: boolean;
    onchange: (on: boolean) => void;
  }
  let { label, on, onchange }: Props = $props();
</script>

<button type="button" role="switch" aria-checked={on} onclick={() => onchange(!on)}>
  {label}
  <span class={['track', { on }]}><span class="knob"></span></span>
</button>

<style>
  button {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 28px;
    padding: 0;
    border: 0;
    background: none;
    text-align: left;
  }

  .track {
    width: 30px;
    height: 18px;
    padding: 3px;
    border-radius: 9px;
    background: var(--line-strong);
    transition: background var(--fast);
  }

  .on {
    background: var(--accent);
  }

  .knob {
    display: block;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--surface);
    transition: translate var(--fast);
  }

  .on .knob {
    translate: 12px 0;
    background: var(--on-accent);
  }

  @media (pointer: coarse) {
    button {
      min-height: 40px;
    }
  }
</style>

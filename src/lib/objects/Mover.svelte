<!--
@component Plays how a map moves everything, one step after the other, or shows it halfway. Only
for looking: nothing on the board changes. Belongs into the lower left corner of an object.

- `progress`, `onprogress(p)`: how far it has moved, from 0 to 1
- `steps`: for a product, how many maps there are
-->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import PlayButton from '../ui/math/PlayButton.svelte';

  interface Props {
    progress: number;
    onprogress: (progress: number) => void;
    steps?: number;
  }
  let { progress, onprogress, steps = 1 }: Props = $props();

  /** One step of a product, and the pause after it (ms). */
  const STEP = 1500;
  const PAUSE = 450;

  let frame = $state(0);

  function play() {
    if (frame) return stop();
    let since = 0;
    // from the start again, or on from where it was left
    const first = progress >= 1 ? 0 : progress * steps;
    const step = (now: number) => {
      since ||= now;
      const at = first + (now - since) / (STEP + PAUSE);
      const done = Math.floor(at);
      const part = Math.min(1, ((at - done) * (STEP + PAUSE)) / STEP);
      const eased = part * part * part * (part * (part * 6 - 15) + 10);
      const next = Math.min(1, (done + eased) / steps);
      onprogress(next);
      frame = next < 1 ? requestAnimationFrame(step) : 0;
    };
    frame = requestAnimationFrame(step);
  }

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  onDestroy(stop);
</script>

<div class="mover" data-grab>
  <PlayButton playing={frame !== 0} onclick={play} />
  <input
    type="range"
    min="0"
    max="1"
    step="0.005"
    aria-label="How far it has moved"
    value={progress}
    oninput={(e) => {
      stop();
      onprogress(Number(e.currentTarget.value));
    }}
    style:--part="{progress * 100}%"
  />
</div>

<style>
  .mover {
    position: absolute;
    bottom: 8px;
    left: 8px;
    display: flex;
    align-items: center;
    padding: 1px 12px 1px 2px;
    border: 1px solid var(--line);
    border-radius: var(--r-m);
    background: var(--surface);
    font-size: 12px;
    cursor: default;
  }

  input {
    width: 96px;
    height: 24px;
    margin: 0;
    appearance: none;
    background: none;
    cursor: pointer;
  }

  input::-webkit-slider-runnable-track {
    height: 2px;
    border-radius: 1px;
    background: linear-gradient(
      to right,
      var(--ink) var(--part),
      var(--line-strong) var(--part)
    );
  }

  input::-moz-range-track {
    height: 2px;
    border-radius: 1px;
    background: linear-gradient(
      to right,
      var(--ink) var(--part),
      var(--line-strong) var(--part)
    );
  }

  input::-webkit-slider-thumb {
    width: 12px;
    height: 12px;
    margin-top: -5px;
    border: 0;
    border-radius: 50%;
    appearance: none;
    background: var(--ink);
  }

  input::-moz-range-thumb {
    width: 12px;
    height: 12px;
    border: 0;
    border-radius: 50%;
    background: var(--ink);
  }

  @media (pointer: coarse) {
    input {
      width: 130px;
      height: 40px;
    }

    input::-webkit-slider-thumb {
      width: 20px;
      height: 20px;
      margin-top: -9px;
    }
  }
</style>

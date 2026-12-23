<!--
@component Plays how a map moves the plane, one step after the other, or shows it halfway. Only for
looking: nothing on the board changes.
-->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import PlayButton from '../../ui/math/PlayButton.svelte';
  import type { Scene } from './scene.svelte';

  let { scene }: { scene: Scene } = $props();

  /** One step of a product, and the pause after it (ms). */
  const STEP = 1500;
  const PAUSE = 450;

  const steps = $derived(
    Math.max(...scene.drawn.map(({ view }) => (view.k === 'map' ? (view.steps?.length ?? 1) : 1)))
  );

  let frame = $state(0);

  function play() {
    if (frame) return stop();
    let since = 0;
    // from the start again, or on from where it was left
    const first = scene.progress >= 1 ? 0 : scene.progress * steps;
    const step = (now: number) => {
      since ||= now;
      const at = first + (now - since) / (STEP + PAUSE);
      const done = Math.floor(at);
      const part = Math.min(1, ((at - done) * (STEP + PAUSE)) / STEP);
      const eased = part * part * part * (part * (part * 6 - 15) + 10);
      scene.progress = Math.min(1, (done + eased) / steps);
      frame = scene.progress < 1 ? requestAnimationFrame(step) : 0;
    };
    frame = requestAnimationFrame(step);
  }

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  onDestroy(() => {
    stop();
  });
</script>

<div class="mover" data-grab>
  <PlayButton playing={frame !== 0} onclick={play} />
  <input
    type="range"
    min="0"
    max="1"
    step="0.005"
    aria-label="How far it has moved"
    value={scene.progress}
    oninput={(e) => {
      stop();
      scene.progress = Number(e.currentTarget.value);
    }}
    style:--part="{scene.progress * 100}%"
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

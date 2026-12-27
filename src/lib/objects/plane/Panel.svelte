<!-- @component What is on a plane, and how its axes look. -->
<script lang="ts">
  import Plain from '@lucide/svelte/icons/hash';
  import None from '@lucide/svelte/icons/minus';
  import Pi from '@lucide/svelte/icons/pi';
  import Fit from '@lucide/svelte/icons/scan';
  import { onDestroy, onMount } from 'svelte';
  import { fourierAudio, samplePeriodicWave } from '../../audio/fourier-audio';
  import { board, live } from '../../board/current.svelte';
  import type { MathRow, PlaneObject } from '../../board/types';
  import type { Window } from '../../draw/frame';
  import { looksOf } from '../../draw/plane';
  import Button from '../../ui/Button.svelte';
  import NumberField from '../../ui/NumberField.svelte';
  import Segmented from '../../ui/Segmented.svelte';
  import Switch from '../../ui/Switch.svelte';
  import Rows from '../rows/Rows.svelte';
  import { fitPlane, fitted } from './fit';
  import { lookAt } from './explorer';
  import { unseenOn } from './unseen';
  import { windowOf } from './window';

  let { object }: { object: PlaneObject } = $props();

  let rows: ReturnType<typeof Rows>;

  const update = (patch: Partial<PlaneObject>, label: string) =>
    board.update<PlaneObject>(object.id, patch, label);

  onMount(() => {
    // a plane that was just made is there to be written on
    if (object.rows.length === 0 && matchMedia('(pointer: fine)').matches) rows.focus();
  });

  const looks = (row: MathRow) => looksOf(live.view(row.id, object.names));

  const window = $derived(windowOf(object));

  let playingId = $state<string | null>(fourierAudio.activeId);
  const audioId = (rowId: string) => `${object.id}:${rowId}`;
  const activeRowId = $derived(
    playingId && playingId.startsWith(`${object.id}:`)
      ? playingId.slice(object.id.length + 1)
      : null
  );

  $effect(() =>
    fourierAudio.subscribe((id) => {
      playingId = id;
    })
  );

  function curveViewOf(rowId: string) {
    return live
      .view(rowId, object.names)
      .find((v): v is Extract<typeof v, { k: 'curve' }> => v.k === 'curve' && v.along === 'x');
  }

  function sampleCurve(f: (u: number) => number, win: Window) {
    const periodic = samplePeriodicWave(f, { from: 0, to: 2 * Math.PI });
    return periodic.silent ? samplePeriodicWave(f, { from: win.x0, to: win.x1 }) : periodic;
  }

  $effect(() => {
    const rowId = activeRowId;
    if (!rowId) return;
    const id = audioId(rowId);
    const row = object.rows.find((r) => r.id === rowId);
    const curve = row && !row.hidden ? curveViewOf(rowId) : undefined;
    if (!curve) {
      fourierAudio.stop(id);
      return;
    }
    fourierAudio.update(id, sampleCurve(curve.f, window));
  });

  onDestroy(() => {
    const prefix = `${object.id}:`;
    if (fourierAudio.activeId?.startsWith(prefix)) fourierAudio.stop(fourierAudio.activeId);
  });

  function audioFor(row: MathRow): { playing: boolean; toggle: () => void } | null {
    const curve = curveViewOf(row.id);
    if (!curve) return null;
    const id = audioId(row.id);
    return {
      playing: activeRowId === row.id,
      toggle() {
        if (fourierAudio.activeId === id) fourierAudio.stop(id);
        else fourierAudio.play(id, sampleCurve(curve.f, window));
      }
    };
  }

  function setRange(key: keyof Window, x: number) {
    const next = { ...window, [key]: x };
    if (next.x1 <= next.x0 || next.y1 <= next.y0) return;
    const gesture = board.gesture('Change the range');
    // a range that was typed is meant exactly, even when units get different lengths
    lookAt(object, next, gesture, key.startsWith('y') ? false : object.even);
    gesture.commit();
  }

  const setName = (k: 0 | 1, text: string) => {
    const name = text.trim();
    if (!name || name === object.names[k]) return;
    update({ names: k ? [object.names[0], name] : [name, object.names[1]] }, 'Rename an axis');
  };

  const GRIDS = [
    { value: 'lines', label: 'Lines' },
    { value: 'dots', label: 'Dots' },
    { value: 'none', label: 'None' }
  ] as const;
  const TICKS = [
    { value: 'plain', label: 'Numbers', icon: Plain },
    { value: 'pi', label: 'Multiples of π', icon: Pi },
    { value: 'none', label: 'No numbers', icon: None }
  ] as const;

  function toggleEven() {
    // the window stays what it looks like now
    const gesture = board.gesture('Equal units');
    lookAt(object, fitted(window, object, !object.even), gesture, !object.even);
    gesture.commit();
  }
</script>

{#snippet range(k: 0 | 1)}
  {const from = $derived<keyof Window>(k ? 'y0' : 'x0')}
  {const to = $derived<keyof Window>(k ? 'y1' : 'x1')}
  <div class="range">
    <input
      class="name"
      value={object.names[k]}
      aria-label={k ? 'Name of the upright axis' : 'Name of the axis across'}
      onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      spellcheck="false"
      autocapitalize="off"
      onchange={(e) => setName(k, e.currentTarget.value)}
    />
    {#each [from, to] as key (key)}
      {#if key === to}<span class="to">to</span>{/if}
      <NumberField
        value={window[key]}
        label="{object.names[k]} {key === from ? 'from' : 'to'}"
        onchange={(x) => setRange(key, x)}
      />
    {/each}
    <Segmented
      label="Numbers along {object.names[k]}"
      options={TICKS}
      value={object.ticks[k]}
      onchange={(kind) =>
        update({ ticks: k ? [object.ticks[0], kind] : [kind, object.ticks[1]] }, 'Change the numbers')}
    />
  </div>
{/snippet}

<Rows
  bind:this={rows}
  rows={object.rows}
  onchange={(rows, label) => update({ rows }, label)}
  {looks}
  unseen={(line) => unseenOn(object, line)}
  audio={audioFor}
  hint="y=x^2"
/>

<section>
  {@render range(0)}
  {@render range(1)}
  <div class="line">
    <Segmented
      label="Grid"
      options={GRIDS}
      value={object.grid}
      onchange={(grid) => update({ grid }, 'Change the grid')}
    />
    <Button icon={Fit} onclick={() => fitPlane(object)}>Fit</Button>
  </div>
  <Switch label="Axes" on={object.axes} onchange={(axes) => update({ axes }, 'Axes')} />
  <Switch label="Equal units" on={object.even} onchange={toggleEven} />
  <Switch
    label="Names of the curves"
    on={!object.bare}
    onchange={(on) => update({ bare: on ? undefined : true }, 'Names of the curves')}
  />
</section>

<style>
  section {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px solid var(--line);
  }

  .range,
  .line {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .line {
    justify-content: space-between;
  }

  .to {
    color: var(--muted);
  }

  .name {
    width: 28px;
    height: 28px;
    padding: 0 4px;
    border: 1px solid transparent;
    border-radius: var(--r-s);
    background: none;
    font: italic 17px/1 var(--font-board);
    text-align: center;
  }

  .name:hover {
    border-color: var(--line-strong);
  }

  @media (pointer: coarse) {
    .name {
      height: 40px;
    }
  }
</style>

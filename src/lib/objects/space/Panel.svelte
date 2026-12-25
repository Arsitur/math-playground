<!-- @component What is in a space, how far its axes go, and from where it is seen. -->
<script lang="ts">
  import Fit from '@lucide/svelte/icons/scan';
  import { onMount } from 'svelte';
  import { board, live } from '../../board/current.svelte';
  import type { MathRow, SpaceObject } from '../../board/types';
  import Button from '../../ui/Button.svelte';
  import NumberField from '../../ui/NumberField.svelte';
  import Switch from '../../ui/Switch.svelte';
  import Rows from '../rows/Rows.svelte';
  import { seenIn } from '../rows/views';
  import { lookFrom } from './explorer';
  import { fitSpace } from './fit';
  import { groundOf, looksOf, shownOf } from './looks';
  import { USUAL_EYE } from './range';
  import { unseenIn } from './unseen';

  let { object }: { object: SpaceObject } = $props();

  let rows: ReturnType<typeof Rows>;

  const update = (patch: Partial<SpaceObject>, label: string) =>
    board.update<SpaceObject>(object.id, patch, label);

  onMount(() => {
    // a space that was just made is there to be written in
    if (object.rows.length === 0 && matchMedia('(pointer: fine)').matches) rows.focus();
  });

  const seen = $derived(seenIn(object.rows, object.names, shownOf));
  const hasGround = $derived(groundOf(seen.flatMap(({ views }) => views)) !== null);
  /** Whether something can lie on the ground has to be asked, and what is from before must not be. */
  const looks = ({ id }: MathRow) =>
    looksOf(live.view(id, object.names), hasGround && !live.isOld(id, object.names));

  const AXES = ['x', 'y', 'z'] as const;
  const WHERE = ['across', 'away', 'up'] as const;

  function setRange(k: 0 | 1 | 2, end: 0 | 1, x: number) {
    const span: [number, number] = [...object.range[AXES[k]]];
    span[end] = x;
    if (span[1] <= span[0]) return;
    update({ range: { ...object.range, [AXES[k]]: span } }, 'Change the range');
  }

  function setName(k: 0 | 1 | 2, text: string) {
    const name = text.trim();
    if (!name || name === object.names[k]) return;
    const names: SpaceObject['names'] = [...object.names];
    names[k] = name;
    update({ names }, 'Rename an axis');
  }

  const HALF = Math.PI / 2;
  /** One axis to the right and one up, as on a plane, or all three from a corner. */
  const PLACES = [
    { label: 'Above', theta: -HALF, phi: 0 },
    { label: 'Front', theta: -HALF, phi: HALF },
    { label: 'Side', theta: 0, phi: HALF },
    { label: 'Corner', theta: USUAL_EYE.theta, phi: USUAL_EYE.phi }
  ];
</script>

<Rows
  bind:this={rows}
  rows={object.rows}
  onchange={(rows, label) => update({ rows }, label)}
  {looks}
  unseen={(line) => unseenIn(object, line)}
  hint="z=x^2-y^2"
/>

<section>
  {#each [0, 1, 2] as const as k (k)}
    <div class="range">
      <input
        class="name"
        value={object.names[k]}
        aria-label="Name of the axis {WHERE[k]}"
        spellcheck="false"
        autocapitalize="off"
        onchange={(e) => setName(k, e.currentTarget.value)}
        onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      {#each [0, 1] as const as end (end)}
        {#if end}<span class="to">to</span>{/if}
        <NumberField
          value={object.range[AXES[k]][end]}
          label="{object.names[k]} {end ? 'to' : 'from'}"
          onchange={(x) => setRange(k, end, x)}
        />
      {/each}
      {#if k === 0}
        <span class="fit"><Button icon={Fit} onclick={() => fitSpace(object)}>Fit</Button></span>
      {/if}
    </div>
  {/each}
  <div class="places" role="group" aria-label="Seen from">
    <span class="what">From</span>
    {#each PLACES as { label, theta, phi } (label)}
      <button type="button" onclick={() => lookFrom(object, { theta, phi, zoom: object.eye.zoom })}>
        {label}
      </button>
    {/each}
  </div>
  <Switch label="Grid on the floor" on={object.grid} onchange={(grid) => update({ grid }, 'Grid on the floor')} />
  <Switch label="Equal units" on={object.even} onchange={(even) => update({ even }, 'Equal units')} />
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
  .places {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .fit {
    margin-left: auto;
  }

  .to,
  .what {
    color: var(--muted);
  }

  .places {
    gap: 0;
    /* the last word ends where everything else does */
    margin-right: -8px;
  }

  .what {
    margin-right: auto;
  }

  .places button {
    height: 28px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--r-s);
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  .places button:hover {
    background: var(--raised);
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
    .name,
    .places button {
      height: 40px;
    }
  }
</style>

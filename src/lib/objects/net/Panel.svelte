<!-- @component What a network is made of, what it learns, and how. -->
<script lang="ts">
  import Dice from '@lucide/svelte/icons/dices';
  import { untrack } from 'svelte';
  import { board, live } from '../../board/current.svelte';
  import type { Gesture } from '../../board/store.svelte';
  import type { NetData, NetObject } from '../../board/types';
  import IconButton from '../../ui/IconButton.svelte';
  import NumberField from '../../ui/NumberField.svelte';
  import { numberText } from '../../ui/math/numbers';
  import { markup } from '../../ui/math/render';
  import Segmented from '../../ui/Segmented.svelte';
  import Slider from '../../ui/Slider.svelte';
  import { tip } from '../../ui/tip.svelte';
  import { namesNear } from '../naming';
  import { written } from '../show';
  import { functionsNear, learnFunction, learnPoints, setLayers } from './change';
  import Layers from './Layers.svelte';
  import { spanOf } from './lesson';
  import { problemWith } from './naming';
  import Points from './Points.svelte';

  let { object }: { object: NetObject } = $props();

  const update = (patch: Partial<NetObject>, label: string) =>
    board.update<NetObject>(object.id, patch, label);

  // ——— its name ———

  let problem = $state<string | null>(null);

  function rename(e: Event & { currentTarget: HTMLInputElement }) {
    const field = e.currentTarget;
    const name = field.value.trim().replace(/[{}]/g, '');
    problem = name === object.name ? null : problemWith(name, namesNear(object, object.id));
    if (problem === null && name !== object.name) update({ name }, 'Rename');
    // what cannot be stays there to be corrected
    else if (problem === null) field.value = object.name;
  }

  // ——— what it learns ———

  const GIVEN = [
    { kind: 'circle', label: 'Circle' },
    { kind: 'xor', label: 'Corners' },
    { kind: 'moons', label: 'Moons' },
    { kind: 'spiral', label: 'Spiral' },
    { kind: 'line', label: 'Line' },
    { kind: 'curve', label: 'Curve' }
  ] as const;

  const data = $derived(object.data);
  const span = $derived(spanOf(data));
  // found once: the panel is new whenever the network is selected
  const functions = untrack(() => functionsNear(object));

  function sourceOf(line: string): string {
    // follows the line while its numbers are dragged
    live.read(line);
    return written(line)?.line.src ?? '';
  }

  const setData = (patch: Partial<NetData>, label: string) =>
    update({ data: { ...data, ...patch } }, label);

  function setRange(k: 0 | 1, x: number) {
    const range: [number, number] = k ? [span[0], x] : [x, span[1]];
    if (range[0] < range[1]) setData({ range }, 'Change the range');
  }

  // ——— how it learns ———

  const ACTIVATIONS = [
    { value: 'tanh', label: 'tanh' },
    { value: 'relu', label: 'ReLU' },
    { value: 'sigmoid', label: 'sigmoid' },
    { value: 'linear', label: 'none' }
  ] as const;
  const BENDS: Readonly<Record<NetObject['activation'], string>> = {
    tanh: 'Every neuron bends its sum softly, to between −1 and 1.',
    relu: 'Every neuron passes on what is above zero, and nothing else.',
    sigmoid: 'Every neuron bends its sum softly, to between 0 and 1.',
    linear: 'Nothing is bent. However many neurons there are, together they only make a flat slope.'
  };
  const WAYS = [
    { value: 'plain', label: 'Downhill' },
    { value: 'adam', label: 'Adam' }
  ] as const;

  /** The slider goes by factors: from a ten thousandth to ten. */
  const RATES = { min: -4, max: 1, step: 0.1 };
  const rateAt = (place: number) => Number((10 ** place).toPrecision(2));

  /** A drag of a slider is one step of undo. */
  let gesture: Gesture | null = null;
  function slide(patch: Partial<NetObject>, done: boolean, label: string) {
    if (!gesture?.open) gesture = board.gesture(label);
    gesture.update(object.id, patch);
    if (!done) return;
    gesture.commit();
    gesture = null;
  }
  $effect(() => () => gesture?.commit());
</script>

{#snippet title(text: string, hint: string)}
  <h3 {@attach tip(hint)}>{text}</h3>
  <p class="hint">{hint}</p>
{/snippet}

<label class="line">
  <span class="label">Name</span>
  <input
    class="name"
    value={object.name}
    aria-invalid={problem !== null}
    spellcheck="false"
    autocapitalize="off"
    autocomplete="off"
    onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    onchange={rename}
  />
</label>
{#if problem}<p class="problem" role="alert">{problem}</p>{/if}

<section>
  {@render title('What it learns', 'Points with the answer that belongs to each.')}
  <div class="kinds" role="radiogroup" aria-label="What it learns">
    {#each GIVEN as { kind, label } (kind)}
      <button
        type="button"
        class="kind"
        role="radio"
        aria-checked={data.kind === kind}
        aria-label={label}
        onclick={() => learnPoints(object, kind)}
        {@attach tip(label)}
      >
        <Points {kind} size={38} />
      </button>
    {/each}
    {#each functions as line (line)}
      <button
        type="button"
        class="function"
        role="radio"
        aria-checked={data.row?.ref === line}
        onclick={() => learnFunction(object, line)}
      >
        {@html markup(sourceOf(line), false)}
      </button>
    {/each}
  </div>
  {#if data.kind === 'board'}
    <div class="line">
      <span class="label">From</span>
      <NumberField value={span[0]} label="From" onchange={(x) => setRange(0, x)} />
      <span class="label">to</span>
      <NumberField value={span[1]} label="To" onchange={(x) => setRange(1, x)} />
    </div>
  {/if}
  <div class="line">
    <div class="wide">
      <Slider
        label="Noise"
        value={data.noise}
        min={0}
        max={0.6}
        step={0.02}
        show={(noise) => numberText(noise, 2)}
        onchange={(noise, done) => slide({ data: { ...data, noise } }, done, 'Change the noise')}
      />
    </div>
    <IconButton
      icon={Dice}
      label="Other points of the same kind"
      onclick={() => setData({ seed: data.seed + 1 }, 'Other points')}
    />
  </div>
</section>

<section>
  {@render title('Layers', 'More neurons can make more complicated shapes, and take longer to learn.')}
  <Layers layers={object.layers} onchange={(layers) => setLayers(object, layers)} />
  {@render title('Activation', BENDS[object.activation])}
  <Segmented
    label="Activation"
    options={ACTIVATIONS}
    value={object.activation}
    onchange={(activation) => update({ activation }, 'Change the activation')}
  />
</section>

<section>
  <div {@attach tip('Learning rate: how far each step goes.')}>
    <Slider
      label="Learning rate"
      value={Math.log10(object.rate || 1e-4)}
      {...RATES}
      show={(place) => numberText(rateAt(place), 2)}
      onchange={(place, done) => slide({ rate: rateAt(place) }, done, 'Change the learning rate')}
    />
  </div>
  <p class="hint">How far each step goes.</p>
  {@render title(
    'Steps',
    object.adam
      ? 'Every weight finds a pace of its own. That is much quicker for hard shapes.'
      : 'Every step goes straight downhill, by the slope of the loss times the learning rate.'
  )}
  <Segmented
    label="Steps"
    options={WAYS}
    value={object.adam ? 'adam' : 'plain'}
    onchange={(way) => update({ adam: way === 'adam' || undefined }, 'Change the steps')}
  />
</section>

<style>
  section {
    display: grid;
    gap: 8px;
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px solid var(--line);
  }

  h3 {
    margin: 0;
    color: var(--muted);
    font-size: 13px;
    font-weight: 400;
    justify-self: start;
  }

  h3:not(:first-child) {
    margin-top: 4px;
  }

  p {
    margin: 0;
    font-size: 13px;
  }

  .hint {
    display: none;
    margin-top: -4px;
    color: var(--faint);
  }

  /* where nothing can be hovered, the hints are always there */
  @media (hover: none) {
    .hint {
      display: block;
    }
  }

  .problem {
    margin-top: 4px;
    color: var(--c-red);
  }

  .line {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .label {
    color: var(--muted);
    font-size: 13px;
  }

  .wide {
    flex: 1;
  }

  .name {
    width: 96px;
    height: 28px;
    margin-left: auto;
    padding: 0 6px;
    border: 1px solid transparent;
    border-radius: var(--r-s);
    background: var(--raised);
    font: italic 17px/1 var(--font-board);
    text-align: center;
  }

  .name:hover {
    border-color: var(--line-strong);
  }

  .kinds {
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    gap: 4px;
  }

  .kind,
  .function {
    padding: 0;
    border: 1px solid var(--line);
    border-radius: var(--r-s);
    background: var(--paper);
  }

  .kind {
    display: grid;
    height: 44px;
    place-items: center;
  }

  .function {
    grid-column: 1 / -1;
    min-height: 36px;
    padding: 4px 10px;
    overflow: hidden;
    font: 16px/1.3 var(--font-board);
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  @media (hover: hover) {
    .kind:hover,
    .function:hover {
      border-color: var(--line-strong);
    }
  }

  [aria-checked='true'] {
    border-color: var(--accent);
    box-shadow: inset 0 0 0 1px var(--accent);
  }

  @media (pointer: coarse) {
    .name {
      height: 40px;
    }

    .function {
      min-height: 44px;
    }
  }
</style>

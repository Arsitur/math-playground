<!--
@component The board through time: everything that ever happened on it, from left to right. Drag
along it to see the board as it was, play it, and take something from there back to today.
-->
<script lang="ts">
  import Back from '@lucide/svelte/icons/undo-2';
  import Bring from '@lucide/svelte/icons/archive-restore';
  import Continue from '@lucide/svelte/icons/git-branch-plus';
  import More from '@lucide/svelte/icons/ellipsis';
  import Pause from '@lucide/svelte/icons/pause';
  import Play from '@lucide/svelte/icons/play';
  import { MediaQuery } from 'svelte/reactivity';
  import { board } from '../../board/current.svelte';
  import { findKind } from '../../objects/registry';
  import { theme } from '../../theme/theme.svelte';
  import { attempt } from '../../ui/actions';
  import { ago } from '../../ui/ago';
  import Button from '../../ui/Button.svelte';
  import IconButton from '../../ui/IconButton.svelte';
  import Menu, { type MenuItem } from '../../ui/Menu.svelte';
  import { openedBeside } from '../../ui/stack';
  import { toast } from '../../ui/toasts.svelte';
  import { film } from './film.svelte';
  import { daysThatFit, marksOf, moment } from './marks';

  /** Room at both ends of the line, so that the handle never sticks out. In CSS pixels. */
  const END = 9;
  const LINE = 15;
  const HIGH = 42;

  const narrow = new MediaQuery('max-width: 760px');

  $effect(() => openedBeside(() => film.close()));
  // another board was opened, or something else went back to today
  $effect(() => {
    if (board.past === null) film.close();
  });

  const { steps } = $derived(board.log);
  const { n } = $derived(film);
  const step = $derived(steps[n - 1]);
  const now = Date.now();
  const marks = $derived(marksOf(steps, now));

  const chosen = $derived(board.selection.length === 1 ? board.get(board.selection[0]) : undefined);
  const nameOfChosen = $derived((chosen && findKind(chosen.type)?.label.toLowerCase()) ?? 'it');

  // ——— the line ———

  let track = $state<HTMLElement>();
  let canvas = $state<HTMLCanvasElement>();
  let wide = $state(0);
  /** Where the pointer rests, in steps. */
  let hovered = $state<number | null>(null);
  let dragging = $state(false);
  let looks: ReturnType<typeof setTimeout> | undefined;

  const xOf = (n: number): number => END + (n / Math.max(steps.length, 1)) * (wide - 2 * END);
  const nAt = (e: PointerEvent): number => {
    const { left } = track!.getBoundingClientRect();
    const part = (e.clientX - left - END) / Math.max(wide - 2 * END, 1);
    return Math.round(Math.max(0, Math.min(1, part)) * steps.length);
  };

  function press(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    track!.focus({ preventScroll: true });
    track!.setPointerCapture(e.pointerId);
    film.pause();
    dragging = true;
    film.go(nAt(e));
  }

  function move(e: PointerEvent) {
    hovered = e.pointerType === 'touch' ? null : nAt(e);
    if (!dragging) return;
    film.go(nAt(e));
    // once it stops for a moment, the camera goes and has a look
    clearTimeout(looks);
    looks = setTimeout(() => dragging && film.look(), 350);
  }

  function lift() {
    if (!dragging) return;
    dragging = false;
    clearTimeout(looks);
    film.look();
  }

  $effect(() => () => clearTimeout(looks));

  // everything that stays the same while time runs is painted once
  $effect(() => {
    if (!canvas || wide === 0) return;
    const { colors } = theme;
    const dpr = Math.min(devicePixelRatio || 1, 3);
    canvas.width = Math.round(wide * dpr);
    canvas.height = Math.round(HIGH * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, wide, HIGH);

    // where a day began
    ctx.font = `500 11.5px ${getComputedStyle(canvas).fontFamily}`;
    ctx.fillStyle = colors.line;
    for (const { n } of marks.days) if (n > 0) ctx.fillRect(xOf(n) - 0.5, LINE - 9, 1, 18);
    ctx.fillStyle = colors.muted;
    ctx.textBaseline = 'alphabetic';
    const days = daysThatFit(marks.days, xOf, (label) => ctx.measureText(label).width, wide - END);
    for (const { label, x } of days) ctx.fillText(label, x, HIGH - 3);

    // where something new was put down: at most one mark for every few pixels
    const dots = (all: readonly number[], color: string, size: number, apart: number) => {
      ctx.fillStyle = color;
      ctx.strokeStyle = colors.surface;
      ctx.lineWidth = 1.5;
      let last = -Infinity;
      for (const n of all) {
        const x = xOf(n);
        if (x - last < apart) continue;
        last = x;
        ctx.beginPath();
        ctx.arc(x, LINE, size, 0, 2 * Math.PI);
        ctx.stroke();
        ctx.fill();
      }
    };
    dots(marks.notes, colors.muted, 2.5, 7);
    dots(marks.ideas, colors.yellow, 3.5, 9);
  });

  // ——— what it says ———

  const pointedAt = $derived(hovered !== null && !dragging ? steps[hovered - 1] : null);

  let menu = $state<HTMLElement>();
  let open = $state(false);
  const items = $derived<MenuItem[]>([
    ...(narrow.current
      ? [{ label: 'Continue from here', hint: 'on a new board', icon: Continue, run: goOn }]
      : []),
    {
      label: 'Go back to this',
      hint: 'undo brings today back',
      icon: Back,
      disabled: n === steps.length,
      run: () => film.restore()
    }
  ]);

  function goOn() {
    void attempt(async () => {
      const name = await film.continue();
      toast(`This is a new board, "${name}". The other one has stayed as it was.`);
    });
  }
</script>

<section class="strip floating" aria-label="The board through time">
  <div class="row">
    <IconButton
      icon={film.playing ? Pause : Play}
      label={film.playing ? 'Pause' : 'Play how it came about'}
      keys="space"
      onclick={() => (film.playing ? film.pause() : film.play())}
    />
    <p class="said">
      {#if n === steps.length && !film.playing}
        <strong>Now</strong>
        {#if !narrow.current}<span>Drag along the line to see how it came about</span>{/if}
      {:else if step}
        <strong>{step.label}</strong><span title={moment(step.at)}>{ago(step.at, now)}</span>
      {:else}
        <strong>Nothing yet</strong><span>this is where it began</span>
      {/if}
    </p>
    <div class="ways">
      {#if n < steps.length && !film.playing}
        {#if chosen}
          <Button icon={Bring} onclick={() => film.bring()}>Bring {nameOfChosen} back</Button>
        {:else if !narrow.current}
          <span class="hint">Only to look at. Click a thing to bring it back.</span>
        {/if}
        {#if !narrow.current}
          <Button icon={Continue} onclick={goOn}>Continue from here</Button>
        {/if}
      {/if}
      <span bind:this={menu}>
        <IconButton icon={More} label="More" expanded={open} onclick={() => (open = !open)} />
      </span>
      <Button tone="strong" keys="esc" onclick={() => film.close()}>Back to now</Button>
    </div>
  </div>
  <!-- the arrow keys, Home and End work everywhere while this is open -->
  <div
    class="track"
    bind:this={track}
    bind:clientWidth={wide}
    role="slider"
    tabindex="0"
    aria-label="Time"
    aria-valuemin="0"
    aria-valuemax={steps.length}
    aria-valuenow={n}
    aria-valuetext={step ? `${step.label}, ${moment(step.at)}` : 'The beginning'}
    onpointerdown={press}
    onpointermove={move}
    onpointerup={lift}
    onpointercancel={lift}
    onpointerleave={() => (hovered = null)}
  >
    <span class="line" style:left="{END}px" style:right="{END}px"></span>
    <span class="line done" style:left="{END}px" style:width="{Math.max(0, xOf(n) - END)}px"></span>
    <canvas bind:this={canvas} style:height="{HIGH}px" aria-hidden="true"></canvas>
    <span class={['handle', { dragging }]} style:left="{xOf(n)}px"></span>
    {#if pointedAt}
      <span class="tip floating" style:left="{Math.max(90, Math.min(wide - 90, xOf(hovered!)))}px">
        {pointedAt.label}<span>{moment(pointedAt.at)}</span>
      </span>
    {/if}
  </div>
</section>

{#if open && menu}
  <Menu {items} anchor={menu} side="top" align="end" label="More" onclose={() => (open = false)} />
{/if}

<style>
  .strip {
    position: fixed;
    right: 0;
    bottom: calc(14px + env(safe-area-inset-bottom));
    left: 0;
    z-index: 21;
    display: grid;
    gap: 6px;
    width: min(980px, calc(100vw - 28px));
    margin: 0 auto;
    padding: 8px 10px 8px;
    animation: rise var(--calm);
    user-select: none;
    -webkit-user-select: none;
  }

  .row {
    display: flex;
    gap: 8px;
    align-items: center;
    min-width: 0;
  }

  .said {
    display: flex;
    flex: 1;
    gap: 0 10px;
    align-items: baseline;
    min-width: 0;
    margin: 0;
    overflow: hidden;
    color: var(--muted);
    font-size: 13px;
    white-space: nowrap;
  }

  .said strong {
    overflow: hidden;
    color: var(--ink);
    font-size: 13.5px;
    font-weight: 600;
    text-overflow: ellipsis;
  }

  .ways {
    display: flex;
    flex: none;
    gap: 6px;
    align-items: center;
  }

  .hint {
    padding-right: 6px;
    color: var(--faint);
    font-size: 12.5px;
  }

  .track {
    position: relative;
    height: 42px;
    border-radius: 8px;
    cursor: pointer;
    touch-action: none;
  }

  .track:focus-visible {
    outline: none;
  }

  .track:focus-visible .handle {
    box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent) 30%, transparent);
  }

  .line {
    position: absolute;
    top: 14px;
    height: 2px;
    border-radius: 1px;
    background: var(--line-strong);
  }

  .done {
    background: var(--accent);
  }

  canvas {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    pointer-events: none;
  }

  .handle {
    position: absolute;
    top: 7px;
    width: 16px;
    height: 16px;
    margin-left: -8px;
    border: 2px solid var(--accent);
    border-radius: 50%;
    background: var(--surface);
    transition: background-color var(--fast);
    pointer-events: none;
  }

  .dragging {
    background: var(--accent);
  }

  .tip {
    position: absolute;
    bottom: calc(100% + 2px);
    display: grid;
    padding: 5px 10px;
    border-radius: 8px;
    font-size: 12.5px;
    text-align: center;
    white-space: nowrap;
    translate: -50% 0;
    pointer-events: none;
  }

  .tip span {
    color: var(--muted);
  }

  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(12px);
    }
  }

  @media (max-width: 760px) {
    .row {
      flex-wrap: wrap;
      gap: 2px 8px;
    }

    .ways {
      margin-left: auto;
    }
  }
</style>

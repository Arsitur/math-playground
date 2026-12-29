<!--
@component The pill at the bottom: tools, colours and pen sizes. When the screen is narrow the
less used parts move into the colour button and into the plus menu, so that it always fits.
-->
<script lang="ts">
  import Plus from '@lucide/svelte/icons/plus';
  import SelectBox from '@lucide/svelte/icons/square-dashed-mouse-pointer';
  import { MediaQuery } from 'svelte/reactivity';
  import { board } from '../board/current.svelte';
  import type { ToolName } from '../board/store.svelte';
  import { allKinds } from '../objects/registry';
  import { prefs } from '../theme/prefs.svelte';
  import { currentColor, MORE, pickColor, SIZES } from './actions';
  import ColorDots from './ColorDots.svelte';
  import { allCommands, findCommand, keysOf, possible, run, type Command } from './commands';
  import { isIPad } from './keys';
  import Menu, { type MenuItem } from './Menu.svelte';
  import Popover from './Popover.svelte';
  import SizeDots from './SizeDots.svelte';
  import { tip } from './tip.svelte';

  /** The tool each command stands for. Several stand for one button when they share it. */
  const TOOL: Readonly<Record<string, ToolName>> = {
    'tool.select': 'select',
    'tool.hand': 'hand',
    'tool.pen': 'pen',
    'tool.marker': 'marker',
    'tool.eraser': 'eraser',
    'tool.lasso': 'lasso',
    'tool.text': 'place:note/text',
    'tool.math': 'place:note/math',
    'tool.line': 'line',
    'tool.arrow': 'arrow',
    'tool.rect': 'rect',
    'tool.ellipse': 'ellipse',
    idea: 'place:idea'
  };
  const toolOf = (id: string): ToolName => TOOL[id] ?? `place:${id.slice('tool.'.length)}`;

  const GROUPS: readonly (readonly string[])[] = [
    ['tool.select', 'tool.hand'],
    ['tool.pen', 'tool.marker', 'tool.eraser', 'tool.lasso'],
    ['tool.text', 'tool.math'],
    ['tool.plane']
  ];
  /** What goes into the plus menu first when there is no room. */
  const LEAST = ['tool.hand', 'tool.plane', 'tool.marker', 'tool.lasso', 'tool.text'];

  const coarse = new MediaQuery('pointer: coarse');
  const ipad = isIPad();
  let screen = $state(innerWidth);

  const known = $derived(new Set(allCommands().map((c) => c.id)));
  const activeColors = $derived(prefs.colorOrder.slice(0, prefs.toolbarColorCount));
  const showColors = $derived(prefs.showToolbarColors && activeColors.length > 0);
  const hiddenToolSet = $derived(new Set(prefs.hiddenTools));
  const pen = $derived(
    board.tool === 'pen'
      ? 'pen'
      : board.tool === 'marker'
        ? 'marker'
        : board.tool === 'eraser'
          ? 'eraser'
          : null
  );
  const sizes = $derived(pen ? SIZES[pen] : []);

  const layout = $derived.by(() => {
    // widths of the parts, the same as in the styles
    const button = coarse.current ? 44 : 36;
    const dot = coarse.current ? 36 : 26;
    const line = 13;
    const room = screen - 24;
    const groups = GROUPS.map((g) =>
      g.filter((id) => known.has(id) && !hiddenToolSet.has(id) && !(ipad && id === 'tool.hand'))
    ).filter((g) => g.length > 0);
    const count = groups.reduce((n, g) => n + g.length, 0) + 1;
    const tools = 14 + count * button + groups.length * line;
    // decided as if a pen were in use: nothing may fold away the moment one is picked up
    const most = line + 4 * dot;
    const grown = sizes.length > 0 ? line + sizes.length * dot : 0;
    /** The sizes grow out of the right end, so that the tools stay under the pointer. */
    const wide = (colors: boolean) => {
      const colorWidth = showColors ? (colors ? activeColors.length * dot : button) : 0;
      const width = tools + colorWidth;
      if (width + most > room) return null;
      const shift = Math.min(grown, room - width - grown) / 2;
      return { groups, colors: showColors && colors, sizes: true, tight: false, shift };
    };
    const whole = wide(true) ?? wide(false);
    if (whole) return whole;

    let over = 14 + (count + (showColors ? 1 : 0)) * button - room;
    const hidden = new Set<string>();
    for (const id of LEAST) {
      if (over <= 0) break;
      if (!groups.some((g) => g.includes(id))) continue;
      hidden.add(id);
      over -= button;
    }
    const left = groups.map((g) => g.filter((id) => !hidden.has(id))).filter((g) => g.length > 0);
    return { groups: left, colors: false, sizes: false, tight: true, shift: 0 };
  });

  const inPill = $derived(new Set(layout.groups.flat()));
  /** Everything that can be put on the board and has no button of its own. */
  const more = $derived.by(() => {
    const fromKinds = allKinds()
      .filter((k) => k.create)
      .map((k) => `tool.${k.type}`);
    const folded = GROUPS.flat().filter((id) => !inPill.has(id));
    return [...new Set([...folded, ...fromKinds, ...MORE])]
      .filter((id) => !inPill.has(id))
      .map(findCommand)
      .filter((c): c is Command => c !== undefined && possible(c));
  });
  /** While a tool from the plus menu is active, the plus shows which one. */
  const active = $derived(more.find((c) => toolOf(c.id) === board.tool));

  let plus = $state<HTMLElement>();
  let dot = $state<HTMLElement>();
  let moreOpen = $state(false);
  let colorsOpen = $state(false);

  const items = $derived.by((): (MenuItem | 'line')[] => {
    const item = (c: Command): MenuItem => ({
      label: c.label,
      icon: c.icon,
      keys: keysOf(c.id),
      run: () => run(c.id)
    });
    const shapes = more.filter((c) => MORE.includes(c.id));
    const kinds = more.filter((c) => !MORE.includes(c.id));
    return [...kinds.map(item), 'line', ...shapes.map(item)];
  });

  const color = $derived(currentColor());
</script>

<svelte:window onresize={() => (screen = innerWidth)} />

<nav class="bar floating" aria-label="Tools" style:--shift="{layout.shift}px">
  {#each layout.groups as group, i (group[0])}
    <div class="group">
      {#each group as id (id)}
        {const command = $derived(findCommand(id)!)}
        {const Icon = $derived(ipad && id === 'tool.select' ? SelectBox : command.icon!)}
        <button
          type="button"
          class={['tool', { on: board.tool === toolOf(id) }]}
          aria-label={command.label}
          aria-pressed={board.tool === toolOf(id)}
          onclick={() => run(id)}
          onmousedown={(e) => e.preventDefault()}
          {@attach tip(command.label, keysOf(id))}
        >
          <Icon size={19} strokeWidth={1.75} />
          {#if id === 'tool.pen' || id === 'tool.marker'}
            <span
              class="ink"
              style:background="var(--c-{board.inks[id === 'tool.pen' ? 'pen' : 'marker'].color})"
            ></span>
          {/if}
        </button>
      {/each}
      {#if i === layout.groups.length - 1}{@render plusButton()}{/if}
    </div>
    {#if !layout.tight && (showColors || i < layout.groups.length - 1)}<span class="line"></span>{/if}
  {/each}

  {#if showColors && layout.colors}
    <ColorDots colors={activeColors} value={color} onpick={pickColor} />
  {:else if showColors}
    <button
      type="button"
      class="tool"
      bind:this={dot}
      aria-label={sizes.length > 0 && !layout.sizes ? 'Colour and size' : 'Colour'}
      aria-haspopup="dialog"
      aria-expanded={colorsOpen}
      onclick={() => (colorsOpen = !colorsOpen)}
      onmousedown={(e) => e.preventDefault()}
      {@attach tip('Colour')}
    >
      <span class="dot" style:background="var(--c-{color ?? 'ink'})"></span>
    </button>
  {/if}
  {#if sizes.length > 0 && layout.sizes}
    <div class="sizes">
      <span class="line"></span>
      <SizeDots
        {sizes}
        label={board.tool === 'eraser' ? 'Eraser width' : 'Width'}
        value={board.pen.size}
        onpick={(size) => (board.pen.size = size)}
      />
    </div>
  {/if}
</nav>

{#snippet plusButton()}
  {const Active = $derived(active?.icon ?? Plus)}
  <button
    type="button"
    class={['tool', { on: active !== undefined, open: moreOpen }]}
    bind:this={plus}
    aria-label={active ? active.label : 'More'}
    aria-haspopup="menu"
    aria-expanded={moreOpen}
    onclick={() => (moreOpen = !moreOpen)}
    onmousedown={(e) => e.preventDefault()}
    {@attach tip('More')}
  >
    <Active size={19} strokeWidth={1.75} />
  </button>
{/snippet}

{#if moreOpen && plus}
  <Menu
    {items}
    anchor={plus}
    side="top"
    align="center"
    label="More to add"
    onclose={() => (moreOpen = false)}
  />
{/if}

{#if colorsOpen && dot && showColors}
  <Popover anchor={dot} side="top" align="center" label="Colour" onclose={() => (colorsOpen = false)}>
    <div class="choices">
      <ColorDots
        wrap
        colors={activeColors}
        value={color}
        onpick={(c) => {
          pickColor(c);
          if (sizes.length === 0) colorsOpen = false;
        }}
      />
      {#if sizes.length > 0}
        <SizeDots
        {sizes}
        label={board.tool === 'eraser' ? 'Eraser width' : 'Width'}
        value={board.pen.size}
        onpick={(size) => (board.pen.size = size)}
      />
      {/if}
    </div>
  </Popover>
{/if}

<style>
  .bar {
    position: fixed;
    bottom: calc(14px + env(safe-area-inset-bottom));
    left: 50%;
    z-index: 20;
    display: flex;
    align-items: center;
    padding: 5px 6px;
    translate: calc(-50% + var(--shift)) 0;
    user-select: none;
    -webkit-user-select: none;
  }

  .group,
  .sizes {
    display: flex;
    align-items: center;
  }

  .line {
    flex: none;
    width: 1px;
    height: 20px;
    margin: 0 6px;
    background: var(--line);
  }

  .tool {
    position: relative;
    display: grid;
    flex: none;
    width: 36px;
    height: 36px;
    padding: 0;
    place-items: center;
    border: 0;
    border-radius: var(--r-m);
    background: none;
    color: var(--muted);
    transition:
      background-color var(--fast),
      color var(--fast);
  }

  @media (hover: hover) {
    .tool:hover {
      color: var(--ink);
    }
  }

  .open {
    color: var(--ink);
  }

  .on {
    background: var(--ink);
    color: var(--paper);
  }

  @media (hover: hover) {
    .on:hover {
      color: var(--paper);
    }
  }

  /* what the pen is dipped in */
  .ink {
    position: absolute;
    bottom: 4px;
    left: 50%;
    width: 14px;
    height: 2.5px;
    border-radius: 2px;
    opacity: 0;
    translate: -50% 0;
  }

  .on .ink {
    opacity: 1;
  }

  .dot {
    width: 20px;
    height: 20px;
    border-radius: 50%;
    box-shadow: inset 0 0 0 1px rgb(128 128 128 / 0.25);
  }

  .choices {
    display: grid;
    gap: 4px;
    justify-items: center;
    padding: 2px 4px;
  }

  :focus-visible {
    outline-offset: -2px;
  }

  @media (pointer: coarse) {
    .tool {
      width: 44px;
      height: 44px;
    }
  }
</style>

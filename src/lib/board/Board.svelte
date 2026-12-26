<!-- @component The infinite board: paper, objects, ink, selection. Fills its parent. -->
<script lang="ts">
  import { prefs } from '../theme/prefs.svelte';
  import { theme } from '../theme/theme.svelte';
  import { board } from './current.svelte';
  import Host from './Host.svelte';
  import { layersAt } from './layers';
  import { Mounter } from './mounter';
  import { setSurface, Surface, surface as onScreen } from './surface';
  import type { Point } from './types';

  let {
    onmenu
  }: {
    /** Right click or long press, after what is there has been selected. */
    onmenu: (at: Point) => void;
  } = $props();

  let root: HTMLElement;
  let paper: HTMLCanvasElement;
  let world: HTMLElement;
  let marker: HTMLCanvasElement;
  let ink: HTMLCanvasElement;
  let over: HTMLCanvasElement;

  const mounter = new Mounter(board);
  let surface: Surface | undefined;

  const under = layersAt('under');
  const above = layersAt('over');
  const screen = layersAt('screen');

  /** Whether the objects can be touched. */
  const reach = $derived(board.tool === 'select' && !board.still && !onScreen()?.input.pans);

  /** Ideas lie at the bottom, then threads, then everything else in its order. */
  const places = $derived.by(() => {
    const map = new Map<string, number>();
    const { order } = board;
    order.forEach((id, i) => {
      const idea = board.objects.get(id)?.type === 'idea';
      map.set(id, idea ? i : i + order.length + 1);
    });
    return map;
  });

  $effect(() => {
    surface = new Surface(board, { root, paper, world, marker, ink, over }, mounter, {
      menu: (at) => onmenu(at)
    });
    setSurface(surface);
    return () => {
      setSurface(null);
      surface?.destroy();
      surface = undefined;
    };
  });

  // anything that changes what is on screen without being a change to the board
  $effect(() => {
    void [
      board.camera.now,
      board.camera.screen,
      board.camera.moving,
      board.selection,
      board.inside,
      board.tool,
      board.past,
      board.looking,
      board.pen.color,
      board.pen.size,
      theme.colors,
      prefs.canvasGrid
    ];
    if (board.inside) mounter.include(board.inside);
    surface?.ask();
  });
</script>

<div
  class={['board', { reach }]}
  bind:this={root}
  role="application"
  aria-label="Board"
>
  <canvas bind:this={paper} aria-hidden="true"></canvas>
  <div class="world" bind:this={world}>
    <div class="ground"></div>
    <div class="threads" style:z-index={board.order.length}>
      {#each under as Layer (Layer)}<Layer />{/each}
    </div>
    {#each mounter.shelves as shelf (shelf)}
      <div class="shelf">
        {#each shelf.ids as id (id)}
          <Host {id} place={places.get(id) ?? 0} lift={board.order.length} />
        {/each}
      </div>
    {/each}
    <div class="threads" style:z-index={board.order.length * 3 + 2}>
      {#each above as Layer (Layer)}<Layer />{/each}
    </div>
  </div>
  <canvas class="marker" bind:this={marker} aria-hidden="true"></canvas>
  <canvas bind:this={ink} aria-hidden="true"></canvas>
  <canvas bind:this={over} aria-hidden="true"></canvas>
  <div class="screen">
    {#each screen as Layer (Layer)}<Layer />{/each}
  </div>
</div>

<style>
  .board {
    position: absolute;
    inset: 0;
    overflow: hidden;
    isolation: isolate;
    background: var(--paper);
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    -webkit-tap-highlight-color: transparent;
    outline: none;
  }

  canvas {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }

  .marker {
    mix-blend-mode: var(--marker-blend);
  }

  .world {
    position: absolute;
    top: 0;
    left: 0;
    width: 0;
    height: 0;
    transform-origin: 0 0;
    isolation: isolate;
    pointer-events: none;
  }

  /*
   * Nobody sees it, but it has to be painted. Browsers put things that lie far apart on layers of
   * their own, hundreds of them on a full board. With something this large at the bottom there is
   * room for all of them on one.
   */
  .ground {
    position: absolute;
    top: -1000000px;
    left: -1000000px;
    width: 2000000px;
    height: 2000000px;
    background: rgb(0 0 0 / 0.0001);
  }

  /* only the select tool may touch the objects themselves */
  .reach .world :global(.host:not(.open)) {
    pointer-events: auto;
  }

  .shelf,
  .threads {
    position: absolute;
    top: 0;
    left: 0;
    width: 0;
    height: 0;
    pointer-events: none;
  }

  .screen {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
</style>

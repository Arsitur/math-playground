<!--
@component Things in three dimensions: a box with its axes, and everything that is in it.
-->
<script lang="ts">
  import { onDestroy } from 'svelte';
  import Canvas from '../../board/Canvas.svelte';
  import type { SpaceObject } from '../../board/types';
  import { Scene } from './scene.svelte';
  import { stage } from './stage.svelte';

  let { object }: { object: SpaceObject } = $props();

  const scene = new Scene(() => object);
  void stage.load();
  onDestroy(() => scene.free());
</script>

<div class="space">
  <Canvas box={object} paint={scene.paint} />
</div>

<style>
  .space {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    touch-action: none;
  }
</style>

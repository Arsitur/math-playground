<!--
@component A small picture of the points of one kind.

- `kind`: which ones
- `size`: in CSS pixels
-->
<script lang="ts">
  import { inputsOf, REACH, samplesOf, type SampleKind } from '../../math/net';
  import { theme } from '../../theme/theme.svelte';
  import { colorAt } from './seen';

  let { kind, size }: { kind: SampleKind; size: number } = $props();

  const SCALE = { low: -1, high: 1, signed: true };

  const paint = (canvas: HTMLCanvasElement) => {
    const { colors } = theme;
    const fine = Math.max(2, devicePixelRatio);
    canvas.width = canvas.height = size * fine;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(fine, 0, 0, fine, 0, 0);
    const { count, inputs, targets } = samplesOf(kind, 0.03, 1);
    const isMap = inputsOf(kind) === 2;
    const at = (v: number) => size / 2 + (v / (REACH * 1.12)) * (size / 2);
    for (let k = 0; k < count; k++) {
      // half of them: enough to see the shape, and few enough to see the points
      if (isMap && k % 8 >= 4) continue;
      ctx.fillStyle = isMap ? colorAt(colors, SCALE, targets[k]) : colors.blue;
      ctx.beginPath();
      ctx.arc(at(inputs[k]), size - at(isMap ? inputs[count + k] : targets[k] * 1.3), 1.4, 0, 7);
      ctx.fill();
    }
  };
</script>

<canvas style:width="{size}px" style:height="{size}px" aria-hidden="true" {@attach paint}></canvas>

<style>
  canvas {
    display: block;
  }
</style>

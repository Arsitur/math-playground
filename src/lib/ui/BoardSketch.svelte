<!-- @component A small drawing of what is on a board, from the sketch that is saved with it. -->
<script lang="ts">
  import { dotsAt } from '../board/paper';
  import { SKETCH, type Sketch } from '../board/sketch';
  import { theme } from '../theme/theme.svelte';

  let { sketch }: { sketch: Sketch } = $props();

  let canvas = $state<HTMLCanvasElement>();
  let w = $state(0);
  let h = $state(0);

  /** Writing as words of different lengths: at this size nobody could read it anyway. */
  function write(ctx: CanvasRenderingContext2D, at: number[], line: number) {
    const [x, y, width, height] = at;
    const lines = Math.max(1, Math.round(height / line));
    const step = height / lines;
    const thick = Math.max(1, Math.min(line, step) * 0.3);
    const gap = line * 0.24;
    let seed = Math.round(x + y * 7 + width * 3) + 11;
    for (let i = 0; i < lines; i++) {
      const long = i === lines - 1 && lines > 1 ? width * 0.62 : width;
      const top = y + (i + 0.5) * step - thick / 2;
      let from = 0;
      while (from < long - 0.5) {
        seed = (seed * 137 + 59) % 1009;
        const word = line * (0.5 + (seed % 7) * 0.26);
        // no crumbs at the end of a line
        const to = long - from - word < line * 0.7 ? long : from + word;
        ctx.fillRect(x + from, top, to - from, thick);
        from = to + gap;
      }
    }
  }

  $effect(() => {
    const { colors } = theme;
    if (!canvas || w === 0 || h === 0) return;
    const dpr = Math.min(devicePixelRatio || 1, 3);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.scale(dpr, dpr);

    ctx.fillStyle = colors.dot;
    const { gap } = dotsAt(0.6);
    for (let y = gap / 2; y < h; y += gap) {
      for (let x = gap / 2; x < w; x += gap) ctx.fillRect(x, y, 1, 1);
    }

    const pad = 18;
    const k = Math.min((w - 2 * pad) / SKETCH, (h - 2 * pad) / Math.max(sketch.h, 1));
    ctx.translate((w - sketch.w * k) / 2, (h - sketch.h * k) / 2);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const { t, c, p, s = 1, o } of sketch.marks) {
      const [x, y, width, height] = p.map((v) => v * k);
      ctx.strokeStyle = colors[c] ?? colors.muted;
      ctx.fillStyle = ctx.strokeStyle;
      ctx.globalAlpha = 1;
      ctx.beginPath();
      if (t === 'ink') {
        ctx.lineWidth = Math.max(s * k, 0.8);
        if (s * k > 6) ctx.globalAlpha = 0.4;
        ctx.moveTo(x, y);
        if (p.length === 2) ctx.lineTo(x + 0.1, y);
        for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i] * k, p[i + 1] * k);
        ctx.stroke();
      } else if (t === 'note') {
        ctx.globalAlpha = 0.75;
        write(ctx, [x, y, width, height], Math.max(s * k, 3));
      } else {
        ctx.lineWidth = 1;
        if (t === 'idea') ctx.strokeStyle = colors.faint;
        if (o) {
          ctx.ellipse(x + width / 2, y + height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
        } else ctx.roundRect(x, y, width, height, Math.min(t === 'idea' ? 5 : 1.5, width / 2, height / 2));
        if (t === 'image') {
          ctx.globalAlpha = 0.35;
          ctx.fill();
        } else ctx.stroke();
      }
    }
  });
</script>

<div bind:clientWidth={w} bind:clientHeight={h}>
  <canvas bind:this={canvas} aria-hidden="true"></canvas>
</div>

<style>
  div {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: var(--paper);
  }

  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
</style>

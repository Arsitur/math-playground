import type { Box } from '../../board/types';
import { paintAxes, paintGrid, paintNumbers, type AxesLook } from '../../draw/axes';
import type { Scale } from '../../draw/colors';
import type { Frame } from '../../draw/frame';
import type { Ctx } from '../../draw/picture';
import { paintText } from '../../draw/shapes';
import { ticksFor } from '../../draw/ticks';
import { placesOf, type Plan, type Samples } from '../../math/net';
import type { Colors } from '../../theme/theme.svelte';
import type { Focus, Layout } from './layout';
import type { Lesson } from './lesson';
import { colorAt, saidBy, scaleOfNeuron, type Seen, type Tiles } from './seen';

/** The network as it is painted. */
export interface Scenery {
  colors: Colors;
  layout: Layout;
  plan: Plan;
  params: ArrayLike<number>;
  seen: Seen | null;
  tiles: Tiles | null;
  /** The colours of what the network says. */
  scale: Scale;
  /** What every neuron says to the input that is pointed at. */
  glow: readonly Float64Array[] | null;
  focus: Focus | null;
  /** The neuron whose picture is the large one. */
  shown: { l: number; j: number };
}

/** More lines than this could not be told apart, and would take too long. */
const MOST = 2500;
/** Circles smaller than this have no room for a picture. */
export const ROOMY = 6;

const strong = (x: number, usual: number): number => Math.tanh(Math.abs(x) / usual);

/** The weights: warm where they pass on what comes in, cold where they turn it around. */
export function paintWires(ctx: Ctx, scenery: Scenery): void {
  const { colors, layout, plan, params, glow, focus, shown } = scenery;
  const { spots, r } = layout;
  const least = weakest(plan, params);
  const isPicked = shown.l < plan.layers.length - 1;
  ctx.lineCap = 'butt';
  placesOf(plan.layers).forEach(({ from, to, weights }, at) => {
    const l = at + 1;
    for (let j = 0; j < to; j++) {
      for (let i = 0; i < from; i++) {
        const w = params[weights + j * from + i];
        if (Math.abs(w) < least) continue;
        const much = strong(w, 3);
        const isHeld = focus?.k === 'weight' && focus.l === l && focus.j === j && focus.i === i;
        let alpha = 0.14 + 0.72 * much;
        if (glow) alpha *= 0.12 + 0.88 * Math.min(1, Math.abs(glow[l - 1][i]));
        else if (focus?.k === 'weight') alpha *= 0.4;
        // what a neuron hears is what makes it see what it sees
        else if (isPicked && !(shown.l === l && shown.j === j)) alpha *= 0.3;
        const [a, b] = [spots[l - 1][i], spots[l][j]];
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        const width = 0.6 + 0.36 * r * much;
        if (isHeld) {
          ctx.globalAlpha = 1;
          ctx.strokeStyle = colors.ink;
          ctx.lineWidth = width + 3;
          ctx.stroke();
        }
        ctx.globalAlpha = isHeld ? 1 : alpha;
        ctx.strokeStyle = w < 0 ? colors.blue : colors.yellow;
        ctx.lineWidth = width;
        ctx.stroke();
      }
    }
  });
  ctx.globalAlpha = 1;
}

/** Weights below this are left out, when there are too many to draw. */
function weakest({ layers }: Plan, params: ArrayLike<number>): number {
  const places = placesOf(layers);
  const count = places.reduce((sum, { from, to }) => sum + from * to, 0);
  if (count <= MOST) return 0;
  const sizes = places.flatMap(({ from, to, weights }) =>
    Array.from({ length: from * to }, (_, k) => Math.abs(params[weights + k]))
  );
  return Float64Array.from(sizes).sort()[count - MOST];
}

/** The way from the last neuron to the picture of what it says. */
export function paintWay(ctx: Ctx, { colors, layout: { spots, r, picture } }: Scenery): void {
  const from = spots[spots.length - 1][0];
  if (picture.x <= from.x + r) return;
  ctx.strokeStyle = colors.muted;
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(from.x + r, from.y);
  ctx.lineTo(picture.x, from.y);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** The neurons: what each of them sees, or how much each has to say about one input. */
export function paintNeurons(ctx: Ctx, scenery: Scenery): void {
  const { colors, layout, plan, params, seen, tiles, scale, glow, focus, shown } = scenery;
  const { spots, r } = layout;
  const places = placesOf(plan.layers);
  const last = plan.layers.length - 1;
  spots.forEach((layer, l) =>
    layer.forEach(({ x, y }, j) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 2 * Math.PI);
      ctx.fillStyle = colors.paper;
      ctx.fill();
      if (glow && seen) {
        const mine = l === last ? scale : scaleOfNeuron(saidBy(seen, l, j), plan, l);
        ctx.fillStyle = colorAt(colors, mine, glow[l][j]);
        ctx.fill();
      } else if (tiles?.has(l, j)) {
        ctx.save();
        ctx.clip();
        tiles.paint(ctx, l, j, x - r, y - r, 2 * r);
        ctx.restore();
      } else if (seen && plan.layers[0] === 1 && r >= ROOMY) paintBend(ctx, scenery, l, j);

      const isShown = shown.l === l && shown.j === j && l < last;
      const isHeld = focus?.k === 'neuron' && focus.l === l && focus.j === j;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 2 * Math.PI);
      ctx.strokeStyle = colors.ink;
      ctx.globalAlpha = isShown || isHeld ? 1 : 0.75;
      ctx.lineWidth = isShown || isHeld ? 2.5 : Math.min(1.25, 0.12 * r + 0.3);
      ctx.stroke();
      ctx.globalAlpha = 1;
      if (l > 0 && r >= 4) paintBias(ctx, x, y + r, r, params[places[l - 1].biases + j], colors);
    })
  );
}

/** What a neuron adds by itself, whatever comes in: a mark in the colour of its sign. */
function paintBias(ctx: Ctx, x: number, y: number, r: number, bias: number, colors: Colors): void {
  ctx.beginPath();
  ctx.arc(x, y, 0.09 * r + 0.2 * r * strong(bias, 2), 0, 2 * Math.PI);
  ctx.fillStyle = bias < 0 ? colors.blue : colors.yellow;
  ctx.strokeStyle = colors.paper;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fill();
}

/** With one input, what a neuron says is a small curve. */
function paintBend(ctx: Ctx, { colors, layout: { spots, r }, plan, seen }: Scenery, l: number, j: number) {
  const said = saidBy(seen!, l, j);
  const { high } = scaleOfNeuron(said, plan, l);
  const { x, y } = spots[l][j];
  ctx.save();
  ctx.clip();
  ctx.beginPath();
  for (let k = 0; k < said.length; k++) {
    ctx.lineTo(x + r * ((2 * k) / (said.length - 1) - 1), y - (0.62 * r * said[k]) / high);
  }
  ctx.strokeStyle = l === plan.layers.length - 1 ? colors.yellow : colors.ink;
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

/** The square with the colours of what the network says, or of what one neuron sees. */
export function paintMap(
  ctx: Ctx,
  { colors, layout: { picture }, tiles, shown }: Scenery,
  span: readonly [number, number]
): void {
  const { x, y, w, h } = picture;
  ctx.globalAlpha = 0.8;
  tiles?.paint(ctx, shown.l, shown.j, x, y, w);
  ctx.globalAlpha = 1;
  const [from, to] = span;
  const k = w / (to - from);
  const muted = { colors, color: colors.muted };
  const ink = { colors, color: colors.ink };
  const { major, write } = ticksFor(from, to, 44 / k);
  for (const u of major) {
    const off = (u - from) * k;
    // the ends belong to the names
    if (off > 8 && off < w - 18) paintText(ctx, write(u), x + off, y + h + 12, muted, { size: 13 });
    if (off > 8 && off < h - 18) {
      paintText(ctx, write(u), x + w + 5, y + h - off, muted, { size: 13, align: 'left' });
    }
  }
  paintText(ctx, 'x', x + w - 6, y + h + 11, ink, { size: 17, italic: true });
  paintText(ctx, 'y', x + w + 6, y + 6, ink, { size: 17, italic: true, align: 'left' });
}

/** The points it learns from, each in the colour that the square should have there. */
export function paintPoints(
  ctx: Ctx,
  { x, y, w, h }: Box,
  [from, to]: readonly [number, number],
  { count, inputs, targets }: Samples,
  scale: Scale,
  colors: Colors
): void {
  const r = Math.min(3.6, 0.0135 * w + 0.6);
  ctx.strokeStyle = colors.paper;
  ctx.lineWidth = 1.5;
  for (let k = 0; k < count; k++) {
    ctx.beginPath();
    const px = x + ((inputs[k] - from) / (to - from)) * w;
    const py = y + h - ((inputs[count + k] - from) / (to - from)) * h;
    ctx.arc(px, py, r, 0, 2 * Math.PI);
    ctx.fillStyle = colorAt(colors, scale, targets[k]);
    ctx.stroke();
    ctx.fill();
  }
}

const AXES: AxesLook = { names: ['x', ''], grid: 'lines', axes: true, ticks: ['plain', 'plain'] };

/** With one input: the points, and the curve that tries to follow them. */
export function paintGraph(
  ctx: Ctx,
  { colors, layout: { picture }, seen, plan, shown }: Scenery,
  frame: Frame,
  { samples, isOld }: Pick<Lesson, 'samples' | 'isOld'>,
  dots: string
): void {
  const isOwn = shown.l === plan.layers.length - 1;
  ctx.save();
  ctx.translate(picture.x, picture.y);
  ctx.beginPath();
  ctx.rect(0, 0, picture.w, picture.h);
  ctx.clip();
  paintGrid(ctx, frame, AXES, colors);
  paintAxes(ctx, frame, AXES, colors);
  paintNumbers(ctx, frame, AXES, colors);
  if (samples) {
    ctx.fillStyle = dots;
    ctx.globalAlpha = isOwn && !isOld ? 0.9 : 0.35;
    for (let k = 0; k < samples.count; k++) {
      ctx.beginPath();
      ctx.arc(frame.x(samples.inputs[k]), frame.y(samples.targets[k]), 2.6, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  if (seen) {
    const said = saidBy(seen, shown.l, shown.j);
    ctx.beginPath();
    for (let k = 0; k < said.length; k++) {
      ctx.lineTo((k / (said.length - 1)) * picture.w, frame.y(said[k]));
    }
    ctx.strokeStyle = isOwn ? colors.yellow : colors.ink;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  ctx.restore();
}

/** The loss from the first step to the last one, down to zero. */
export function paintLoss(ctx: Ctx, history: readonly number[], { x, y, w, h }: Box, colors: Colors): void {
  ctx.lineWidth = 1;
  ctx.strokeStyle = colors.line;
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x + w, y + h);
  ctx.stroke();
  if (history.length < 2) return;
  const high = Math.max(...history) || 1;
  const at = (k: number): [number, number] => [
    x + (k / (history.length - 1)) * w,
    y + h - (Math.max(0, history[k]) / high) * h
  ];
  ctx.beginPath();
  history.forEach((_, k) => ctx.lineTo(...at(k)));
  ctx.strokeStyle = colors.muted;
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  ctx.stroke();
}

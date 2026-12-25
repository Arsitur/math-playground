import { bytesOf, cellRamp, heatOf, isDark, type Ramp, type Scale } from '../../draw/colors';
import type { Ctx } from '../../draw/picture';
import { fontOf } from '../../draw/shapes';
import { nameOf } from '../../math/format';
import type { Colors } from '../../theme/theme.svelte';
import { numberText } from '../../ui/math/numbers';
import type { Grid } from './grids';
import { HEAD, type Heads } from './heads';
import type { Spot } from './layout';
import type { Stripe } from './products';
import type { Texts } from './texts';
import type { Tone } from './tones';

/** Cells smaller than this (units of the layout) run into one another: they are painted as pixels. */
const APART = 10;
/** Names of what runs along a side stand a little away from the last number. */
const NAME = 15;

/** Where a cell is, and the little space around it. */
function boxOf({ x, y, cell: { w, h } }: Spot, r: number, c: number, rows = 1, cols = 1) {
  const air = w >= APART && h >= APART ? Math.min(1, Math.min(w, h) * 0.04) : 0;
  return { x: x + c * w + air, y: y + r * h + air, w: cols * w - 2 * air, h: rows * h - 2 * air };
}

const rounding = ({ cell: { w, h } }: Spot): number => Math.min(4, Math.min(w, h) * 0.12);

/** Pictures of grids that are too fine to be painted cell by cell. They live as long as the grid. */
const pictures = new WeakMap<Grid, { key: string; canvas: HTMLCanvasElement }>();
/** Pixels that such a picture may have. */
const MOST = 4e6;

/**
 * A picture of a grid with `k` pixels for every cell. A few more than the screen has are needed: when
 * they are brought together all cells look equally wide, and their edges stay sharp.
 */
function pictureOf(grid: Grid, tone: Scale, ramp: Ramp, k: number): HTMLCanvasElement {
  const key = [tone.low, tone.high, ramp[0], ramp[128], k].join();
  const known = pictures.get(grid);
  if (known?.key === key) return known.canvas;
  const { rows, cols } = grid;
  const small = document.createElement('canvas');
  small.width = cols;
  small.height = rows;
  fillIn(small.getContext('2d')!, grid, tone, ramp);
  let canvas = small;
  if (k > 1) {
    canvas = known?.canvas ?? document.createElement('canvas');
    canvas.width = cols * k;
    canvas.height = rows * k;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small, 0, 0, cols * k, rows * k);
  }
  pictures.set(grid, { key, canvas });
  return canvas;
}

/** One pixel for every cell. */
function fillIn(ctx: Ctx, { rows, cols, d }: Grid, tone: Scale, ramp: Ramp): void {
  const image = ctx.createImageData(cols, rows);
  const bytes = bytesOf(ramp);
  for (let k = 0; k < d.length; k++) {
    if (Number.isNaN(d[k])) continue;
    const from = 3 * heatOf(d[k], tone);
    image.data[4 * k] = bytes[from];
    image.data[4 * k + 1] = bytes[from + 1];
    image.data[4 * k + 2] = bytes[from + 2];
    image.data[4 * k + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
}

export interface Look {
  colors: Colors;
  tone: Scale;
  texts: Texts | null;
}

export function paintGrid(ctx: Ctx, grid: Grid, spot: Spot, { colors, tone, texts }: Look): void {
  const { rows, cols, d } = grid;
  const ramp = cellRamp(colors, tone.signed);
  const isFine = spot.cell.w < APART || spot.cell.h < APART;
  if (isFine) {
    const wanted = Math.ceil(Math.max(spot.cell.w, spot.cell.h) * ctx.getTransform().a);
    const k = Math.max(1, Math.min(wanted, Math.floor(Math.sqrt(MOST / (rows * cols)))));
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(pictureOf(grid, tone, ramp, k), spot.x, spot.y, spot.w, spot.h);
    ctx.strokeStyle = colors.line;
    ctx.lineWidth = 1;
    ctx.strokeRect(spot.x, spot.y, spot.w, spot.h);
    return;
  }
  const round = rounding(spot);
  const [dark, light] = isDark(colors.paper) ? [colors.paper, colors.ink] : [colors.ink, colors.paper];
  if (texts) {
    ctx.font = fontOf(texts.size);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // the thin lines of these letters, and above all a minus, get lost on a colour
    ctx.lineWidth = texts.size * 0.028;
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const k = r * cols + c;
      const { x, y, w, h } = boxOf(spot, r, c);
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, round);
      if (Number.isNaN(d[k])) {
        // nothing is there, not even a zero
        ctx.fillStyle = colors.line;
        ctx.globalAlpha = 0.35;
        ctx.fill();
        ctx.globalAlpha = 1;
        continue;
      }
      const color = ramp[heatOf(d[k], tone)];
      ctx.fillStyle = color;
      ctx.fill();
      if (!texts) continue;
      ctx.fillStyle = ctx.strokeStyle = isDark(color) ? light : dark;
      // digits have nothing below the line, so their middle is a little higher than that of a letter
      const [cx, cy] = [x + w / 2, y + h / 2 + texts.size * 0.06];
      ctx.fillText(texts.of[k], cx, cy);
      ctx.strokeText(texts.of[k], cx, cy);
    }
  }
}

/** These numbers are from before something has changed: the new ones take longer. */
export function paintBefore(ctx: Ctx, { x, y, w, h }: Spot, colors: Colors): void {
  ctx.globalAlpha = 0.6;
  ctx.fillStyle = colors.paper;
  ctx.fillRect(x, y, w, h);
  ctx.globalAlpha = 1;
}

/** Lets everything step back but some rows and columns, with a line around each of them. */
export function paintLight(
  ctx: Ctx,
  spot: Spot,
  { rows, cols }: Pick<Grid, 'rows' | 'cols'>,
  lit: readonly Stripe[],
  colors: Colors
): void {
  const { cell } = spot;
  ctx.fillStyle = colors.paper;
  ctx.globalAlpha = 0.62;
  for (const [top, bottom] of between(rows, lit.map(({ row }) => row))) {
    for (const [left, right] of between(cols, lit.map(({ col }) => col))) {
      ctx.fillRect(spot.x + left * cell.w, spot.y + top * cell.h, (right - left) * cell.w, (bottom - top) * cell.h);
    }
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = colors.ink;
  ctx.lineWidth = 1.5;
  for (const { row, col } of lit) {
    const { x, y, w, h } = row !== undefined ? boxOf(spot, row, 0, 1, cols) : boxOf(spot, 0, col!, rows, 1);
    ctx.beginPath();
    ctx.roundRect(x - 1, y - 1, w + 2, h + 2, rounding(spot) + 1);
    ctx.stroke();
  }
}

/** What is left of so many when some are taken out: from, up to. */
function between(n: number, out: readonly (number | undefined)[]): [number, number][] {
  const taken = out.filter((k) => k !== undefined).sort((a, b) => a - b);
  const all: [number, number][] = [];
  let from = 0;
  for (const k of [...taken, n]) {
    if (k > from) all.push([from, k]);
    from = k + 1;
  }
  return all;
}

/** A line around one cell, whatever its colour is. */
export function paintFocus(ctx: Ctx, spot: Spot, r: number, c: number, colors: Colors): void {
  const { x, y, w, h } = boxOf(spot, r, c);
  const round = rounding(spot) + 1;
  // a cell of one pixel gets a frame that can be seen
  const out = Math.max(1, (7 - Math.min(w, h)) / 2);
  for (const [style, width] of [[colors.paper, 4], [colors.ink, 2]] as const) {
    ctx.beginPath();
    ctx.roundRect(x - out, y - out, w + 2 * out, h + 2 * out, round + out / 2);
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

/** What is written along the sides. The row and the column that somebody looks at are brighter. */
export function paintHeads(
  ctx: Ctx,
  spot: Spot,
  { down, across }: { down: Heads | null; across: Heads | null },
  focus: { r: number; c: number } | null,
  colors: Colors
): void {
  ctx.font = fontOf(HEAD);
  ctx.textBaseline = 'middle';
  if (down) {
    ctx.textAlign = 'right';
    for (const { at, text } of down.marks) {
      ctx.fillStyle = focus && at === focus.r + 0.5 ? colors.ink : colors.muted;
      ctx.fillText(text, spot.x - 7, spot.y + at * spot.cell.h + 1);
    }
    if (down.name) paintName(ctx, down.name, spot.x - 12, spot.y + spot.h + 10, colors);
  }
  if (!across) return;
  ctx.font = fontOf(HEAD);
  for (const { at, text } of across.marks) {
    const x = spot.x + at * spot.cell.w;
    ctx.fillStyle = focus && at === focus.c + 0.5 ? colors.ink : colors.muted;
    if (across.tilted) {
      ctx.save();
      ctx.translate(x, spot.y - 6);
      ctx.rotate(-Math.PI / 4);
      ctx.textAlign = 'left';
      ctx.fillText(text, 2, 0);
      ctx.restore();
    } else {
      ctx.textAlign = 'center';
      ctx.fillText(text, x, spot.y - 9);
    }
  }
  if (across.name) paintName(ctx, across.name, spot.x + spot.w + 11, spot.y - 9, colors);
}

function paintName(ctx: Ctx, name: string, x: number, y: number, colors: Colors): void {
  ctx.font = fontOf(NAME, true);
  ctx.textAlign = 'center';
  ctx.fillStyle = colors.muted;
  ctx.fillText(nameOf(name).text, x, y);
}

/** What the colours mean: the two ends, and everything in between. */
export function paintLegend(ctx: Ctx, spot: Spot, tone: Tone, colors: Colors): void {
  const ramp = cellRamp(colors, tone.signed);
  const w = 64;
  const [x, y] = [spot.x + spot.w / 2 - w / 2, spot.y + spot.h + 14];
  const bar = ctx.createLinearGradient(x, 0, x + w, 0);
  for (let k = 0; k <= 16; k++) {
    const value = tone.from + ((tone.to - tone.from) * k) / 16;
    bar.addColorStop(k / 16, ramp[heatOf(value, tone)]);
  }
  ctx.beginPath();
  ctx.roundRect(x, y - 3, w, 6, 3);
  ctx.fillStyle = bar;
  ctx.fill();
  ctx.font = fontOf(HEAD);
  ctx.textBaseline = 'middle';
  ctx.fillStyle = colors.muted;
  ctx.textAlign = 'right';
  ctx.fillText(numberText(tone.from, 2), x - 6, y + 1);
  ctx.textAlign = 'left';
  ctx.fillText(numberText(tone.to, 2), x + w + 6, y + 1);
}

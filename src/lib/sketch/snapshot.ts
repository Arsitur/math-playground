import { endOf } from '../board/resize';
import type { Box, Color, Point, ShapeObject } from '../board/types';
import { paintInk } from '../objects/ink/stroke';
import type { LassoTarget } from './lasso-geometry';

export const MAX_CROP_EDGE = 2048;
export const DEFAULT_CROP_PADDING = 24;
export const DEFAULT_CROP_SCALE = 2;

/** High-contrast light-paper palette matching `src/lib/theme/tokens.css`. */
export const PAPER_INK_COLORS: Readonly<Record<Color, string>> = {
  ink: '#17181b',
  blue: '#1b7a99',
  teal: '#17826b',
  green: '#47832a',
  yellow: '#8f6b00',
  orange: '#b05a12',
  red: '#cf3627',
  pink: '#ad3687',
  purple: '#7244a6',
  gray: '#6a6e76'
};

export interface CropOptions {
  padding?: number;
  scale?: number;
  maxEdge?: number;
}

export interface CropGeometry {
  origin: Point;
  worldW: number;
  worldH: number;
  width: number;
  height: number;
  scale: number;
}

export interface SketchSnapshot {
  dataUrl: string;
  width: number;
  height: number;
  bounds: Box;
  toBlob: () => Promise<Blob | null>;
}

/** Computes padded crop dimensions clamped to `maxEdge` while preserving aspect ratio. */
export function computeCropGeometry(bounds: Box, opts: CropOptions = {}): CropGeometry {
  const padding = opts.padding ?? DEFAULT_CROP_PADDING;
  const requestedScale = opts.scale ?? DEFAULT_CROP_SCALE;
  const maxEdge = Math.max(1, opts.maxEdge ?? MAX_CROP_EDGE);

  const worldW = Math.max(1, bounds.w + padding * 2);
  const worldH = Math.max(1, bounds.h + padding * 2);
  const maxWorld = Math.max(worldW, worldH);
  const scale = maxWorld * requestedScale > maxEdge ? maxEdge / maxWorld : requestedScale;
  const width = Math.max(1, Math.min(maxEdge, Math.round(worldW * scale)));
  const height = Math.max(1, Math.min(maxEdge, Math.round(worldH * scale)));

  return {
    origin: { x: bounds.x - padding, y: bounds.y - padding },
    worldW,
    worldH,
    width,
    height,
    scale
  };
}

function paintShape(
  ctx: CanvasRenderingContext2D,
  shape: ShapeObject,
  scale: number,
  origin: Point
): void {
  const color = PAPER_INK_COLORS[shape.color];
  ctx.setTransform(scale, 0, 0, scale, -origin.x * scale, -origin.y * scale);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = shape.size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash(shape.dash ? [shape.size * 3.5, shape.size * 3] : []);

  if (shape.kind === 'line' || shape.kind === 'arrow') {
    const a = endOf(shape, 'a');
    const b = endOf(shape, 'b');
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();

    if (shape.kind === 'arrow') {
      const long = Math.hypot(b.x - a.x, b.y - a.y);
      if (long > 0) {
        const size = Math.min(7 + shape.size * 2.6, long * 0.6);
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(b.x - Math.cos(angle + 0.5) * size, b.y - Math.sin(angle + 0.5) * size);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(b.x - Math.cos(angle - 0.5) * size, b.y - Math.sin(angle - 0.5) * size);
        ctx.stroke();
      }
    }
    return;
  }

  ctx.beginPath();
  if (shape.kind === 'rect') {
    ctx.rect(shape.x, shape.y, shape.w, shape.h);
  } else {
    ctx.ellipse(
      shape.x + shape.w / 2,
      shape.y + shape.h / 2,
      Math.max(0, shape.w / 2),
      Math.max(0, shape.h / 2),
      0,
      0,
      Math.PI * 2
    );
  }
  if (shape.fill) {
    ctx.globalAlpha = 0.16;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.stroke();
}

/** Renders z-ordered ink and shapes onto a light-paper PNG crop for vision recognition. */
export function renderSketchSnapshot(
  objects: readonly LassoTarget[],
  bounds: Box,
  opts: CropOptions = {}
): SketchSnapshot {
  const geom = computeCropGeometry(bounds, opts);
  const canvas = document.createElement('canvas');
  canvas.width = geom.width;
  canvas.height = geom.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not acquire 2D canvas context for sketch snapshot.');

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, geom.width, geom.height);

  for (const obj of objects) {
    if (obj.type === 'ink') {
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      paintInk(ctx, obj, PAPER_INK_COLORS[obj.color], geom.scale, geom.origin);
    } else {
      paintShape(ctx, obj, geom.scale, geom.origin);
    }
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: geom.width,
    height: geom.height,
    bounds: { x: bounds.x, y: bounds.y, w: bounds.w, h: bounds.h },
    toBlob: () => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  };
}

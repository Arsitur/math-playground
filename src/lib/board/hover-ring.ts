import type { Point } from './types';

export interface PencilHoverOptions {
  kind: 'pen' | 'marker' | 'eraser' | 'lasso' | 'shape';
  color: string;
  paper: string;
  radius: number;
}

/**
 * Draws a subtle dual-contrast hover preview ring on the overlay canvas for a hovering
 * stylus (`pointerType === 'pen'`). Saves and restores the canvas context state.
 */
export function paintPencilHoverRing(
  ctx: CanvasRenderingContext2D,
  at: Point,
  opts: PencilHoverOptions
): void {
  const r = Math.max(2, opts.radius);
  ctx.save();

  if (opts.kind === 'marker') {
    const halfH = Math.max(r, 4);
    ctx.beginPath();
    ctx.roundRect(at.x - 3.5, at.y - halfH - 1, 7, halfH * 2 + 2, 2.5);
    ctx.strokeStyle = opts.paper;
    ctx.globalAlpha = 0.72;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.roundRect(at.x - 2.5, at.y - halfH, 5, halfH * 2, 1.5);
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = opts.color;
    ctx.fill();
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = opts.color;
    ctx.lineWidth = 1.25;
    ctx.stroke();
  } else {
    // outer paper halo keeps the preview crisp on both light and dark surfaces
    ctx.beginPath();
    ctx.arc(at.x, at.y, r + 1, 0, Math.PI * 2);
    ctx.strokeStyle = opts.paper;
    ctx.globalAlpha = 0.72;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(at.x, at.y, r, 0, Math.PI * 2);
    if (opts.kind === 'lasso' || opts.kind === 'shape') {
      ctx.setLineDash([3, 3]);
    }
    ctx.globalAlpha = opts.kind === 'eraser' ? 0.75 : 0.9;
    ctx.strokeStyle = opts.color;
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.setLineDash([]);

    if (opts.kind === 'pen') {
      ctx.beginPath();
      ctx.arc(at.x, at.y, Math.min(2.25, Math.max(1.25, r * 0.35)), 0, Math.PI * 2);
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = opts.color;
      ctx.fill();
    } else if (opts.kind === 'shape') {
      const arm = Math.max(3, Math.min(5, r * 0.55));
      ctx.beginPath();
      ctx.moveTo(at.x - arm, at.y);
      ctx.lineTo(at.x + arm, at.y);
      ctx.moveTo(at.x, at.y - arm);
      ctx.lineTo(at.x, at.y + arm);
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
  }

  ctx.restore();
}

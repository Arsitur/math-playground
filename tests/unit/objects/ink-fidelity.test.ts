import { describe, expect, it } from 'vitest';
import { penOutline, spinePath } from '../../../src/lib/objects/ink/stroke';

describe('ink stroke fidelity', () => {
  it('keeps small brush outlines non-empty and smooth even at light pressure', () => {
    const pts: number[] = [];
    for (let i = 0; i < 30; i++) pts.push(i * 2, Math.sin(i * 0.4) * 3, 0.25);
    const outline = penOutline(pts, 1.75);
    expect(outline.length).toBeGreaterThan(10);
  });

  it('produces valid spine paths for dense chaotic scribbles', () => {
    const pts: number[] = [];
    for (let i = 0; i < 200; i++) pts.push(Math.cos(i * 0.9) * 20, Math.sin(i * 1.3) * 20, 0.5);
    const originalPath2D = globalThis.Path2D;
    const ops: string[] = [];
    globalThis.Path2D = class {
      moveTo() { ops.push('M'); }
      lineTo() { ops.push('L'); }
      quadraticCurveTo() { ops.push('Q'); }
      closePath() { ops.push('Z'); }
    } as unknown as typeof Path2D;
    try {
      spinePath(pts, 1);
      expect(ops.filter((o) => o === 'Q').length).toBe(199);
    } finally {
      globalThis.Path2D = originalPath2D;
    }
  });
});

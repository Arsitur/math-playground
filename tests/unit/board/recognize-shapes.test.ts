import { describe, expect, it } from 'vitest';
import { recognize, type Clean } from '../../../src/lib/board/recognize';
import type { Point } from '../../../src/lib/board/types';

function sineWave(
  cycles: number,
  amp = 45,
  span = 320,
  angle = 0,
  phase = 0,
  jitter = 0
): Point[] {
  const count = Math.max(48, Math.round(cycles * 40));
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return Array.from({ length: count }, (_, i) => {
    const u = (i / (count - 1)) * span;
    const wobble = jitter ? Math.sin(i * 1.7) * jitter : 0;
    const v = Math.sin((u / span) * cycles * Math.PI * 2 + phase) * amp + wobble;
    return { x: u * cos - v * sin, y: u * sin + v * cos };
  });
}

const circle = (r = 80): Point[] =>
  Array.from({ length: 65 }, (_, i) => {
    const t = (i / 64) * Math.PI * 2;
    return { x: 200 + Math.cos(t) * r, y: 200 + Math.sin(t) * r };
  });

const line = (len = 220): Point[] =>
  Array.from({ length: 30 }, (_, i) => ({ x: (i / 29) * len, y: 0 }));

describe('wave recognition and allowed-shape filtering', () => {
  it('recognizes horizontal, diagonal, cosine-phase, and slightly noisy sine waves', () => {
    for (const wave of [
      sineWave(1.0, 50, 300, 0, 0),
      sineWave(2.0, 42, 360, 0, 0),
      sineWave(1.5, 45, 320, 0.35, 0),
      sineWave(1.5, 45, 320, 0, Math.PI / 2),
      sineWave(2.1, 48, 380, 0, 0, 2.2)
    ]) {
      const result = recognize(wave);
      expect(result?.shape).toBe('wave');
      expect(result!.points.length).toBeGreaterThanOrEqual(48);
    }
  });

  it('rejects half-waves, sharp zigzags, loops, and handwriting-like scribbles', () => {
    // Half period (single arch, fewer than 2 extrema)
    expect(recognize(sineWave(0.5, 60, 280))).toBeNull();
    // Sharp triangle zigzag
    const zigzag: Point[] = [];
    const corners = [
      { x: 0, y: 0 },
      { x: 60, y: 60 },
      { x: 120, y: -60 },
      { x: 180, y: 60 },
      { x: 240, y: -60 },
      { x: 300, y: 0 }
    ];
    for (let i = 1; i < corners.length; i++) {
      const a = corners[i - 1];
      const b = corners[i];
      for (let k = 0; k < 16; k++) {
        const t = k / 16;
        zigzag.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
    }
    expect(recognize(zigzag)).toBeNull();
    // Cursive loop (non-monotonic along principal axis)
    const loop = Array.from({ length: 120 }, (_, i) => {
      const t = (i / 119) * Math.PI * 3.5;
      return { x: i * 2.2 - Math.cos(t) * 55, y: Math.sin(t) * 45 };
    });
    expect(recognize(loop)).toBeNull();
  });

  it('respects the optional allowed set', () => {
    const wave = sineWave(1.8, 45, 340);
    expect(recognize(wave, new Set<Clean['shape']>(['line', 'circle', 'rectangle']))).toBeNull();
    expect(recognize(wave, new Set<Clean['shape']>(['wave']))?.shape).toBe('wave');

    expect(recognize(circle(), new Set<Clean['shape']>(['ellipse']))).toBeNull();
    expect(recognize(circle(), new Set<Clean['shape']>(['circle']))?.shape).toBe('circle');

    expect(recognize(line(), new Set<Clean['shape']>(['wave']))).toBeNull();
    expect(recognize(line(), new Set<Clean['shape']>(['line']))?.shape).toBe('line');
  });
});

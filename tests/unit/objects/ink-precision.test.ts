import { describe, expect, it } from 'vitest';
import { inkFrom } from '../../../src/lib/objects/ink/builder';

describe('inkFrom coordinate precision', () => {
  it('preserves at least 3 decimal digits even when drawn zoomed far out', () => {
    const raw = [1.23456, 2.34567, 0.5, 4.98765, 5.11149, 0.6];
    const zoomedOut = inkFrom(raw, { pen: 'pen', color: 'ink', size: 3, unit: 10 });
    expect(zoomedOut.x).toBe(1.235);
    expect(zoomedOut.y).toBe(2.346);
    expect(zoomedOut.pts[3]).toBeCloseTo(3.753, 3);
    expect(zoomedOut.pts[4]).toBeCloseTo(2.765, 3);

    const veryZoomedOut = inkFrom(raw, { pen: 'pen', color: 'ink', size: 3, unit: 100 });
    expect(veryZoomedOut.x).toBe(1.235);
    expect(veryZoomedOut.y).toBe(2.346);
    expect(veryZoomedOut.pts[3]).toBeCloseTo(3.753, 3);
    expect(veryZoomedOut.pts[4]).toBeCloseTo(2.765, 3);
  });

  it('still increases to 4 decimal digits when zoomed far in', () => {
    const raw = [1.23456, 2.34567, 0.5, 1.33456, 2.44567, 0.5];
    const zoomedIn = inkFrom(raw, { pen: 'pen', color: 'ink', size: 3, unit: 0.001 });
    expect(zoomedIn.x).toBe(1.2346);
    expect(zoomedIn.y).toBe(2.3457);
  });

  it('keeps at least 3 decimal digits at default 1x zoom', () => {
    const raw = [10.1234, 20.5678, 0.5, 10.6234, 21.0678, 0.5];
    const normal = inkFrom(raw, { pen: 'pen', color: 'ink', size: 3, unit: 1 });
    expect(normal.x).toBe(10.123);
    expect(normal.y).toBe(20.568);
    expect(normal.pts[3]).toBe(0.5);
    expect(normal.pts[4]).toBe(0.5);
  });
});

/** Following arrows: where a point goes when a field says how fast it moves at every place. */

import type { P } from '../../value';

type Field = (p: P, t: number) => P;

/** Error of a single step, compared with how large the numbers are. */
const TOLERANCE = 1e-10;
/** Beyond this it is on its way to infinity. */
const GONE = 1e12;
/** Steps for one path. If it takes more, the field is too wild to follow. */
const MOST = 20_000;

/**
 * The way from `from` in the given time, backwards when that is negative. The points are `step`
 * apart in time, and the last one is where it is at the end. The way is shorter when it runs off
 * to infinity before, or to where the field has no arrows.
 */
export function flow(F: Field, from: P, time: number, step = Math.abs(time) / 128): P[] {
  const path: P[] = [from];
  if (!(step > 0) || !Number.isFinite(time / step) || !from.every(Number.isFinite)) return path;
  const count = Math.max(1, Math.ceil(Math.abs(time) / step - 1e-9));
  const forward = Math.sign(time);
  let [p, t, h] = [from, 0, step];
  let farthest = largest(from);
  let steps = 0;

  for (let k = 1; k <= count; k++) {
    const goal = k === count ? time : forward * k * step;
    while (t !== goal) {
      const rest = Math.abs(goal - t);
      const last = rest <= h * (1 + 1e-9);
      const size = last ? rest : h;
      const next = stride(F, p, t, forward * size);
      if (++steps > MOST) return path;
      const reach = Math.max(largest(p), largest(next.p), 1e-3 * farthest, 1e-3 * size);
      const allowed = TOLERANCE * reach;
      const fit = Math.min(4, Math.max(0.1, 0.9 * (allowed / next.error) ** 0.2));
      if (!(next.error <= allowed)) {
        h = size * fit;
        // no step is small enough: this is where the arrows end
        if (h <= 1e-13 * Math.max(Math.abs(t), step)) return path;
        continue;
      }
      p = next.p;
      t = last ? goal : t + forward * size;
      farthest = Math.max(farthest, largest(p));
      if (farthest > GONE) return path;
      // the short rest before a goal says nothing about how large a step can be
      h = last ? Math.max(h, size * fit) : size * fit;
    }
    path.push(p);
  }
  return path;
}

const largest = (p: P): number => p.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

/** One step, and the same in two halves: the difference shows the error, and removes most of it. */
function stride(F: Field, p: P, t: number, h: number): { p: P; error: number } {
  const start = F(p, t);
  const whole = rungeKutta(F, p, t, h, start);
  const middle = rungeKutta(F, p, t, h / 2, start);
  const halves = rungeKutta(F, middle, t + h / 2, h / 2, F(middle, t + h / 2));
  const apart = halves.map((x, i) => (x - whole[i]) / 15);
  const error = apart.every(Number.isFinite) ? largest(apart) : Infinity;
  return error < Infinity ? { p: halves.map((x, i) => x + apart[i]), error } : { p, error };
}

function rungeKutta(F: Field, p: P, t: number, h: number, k1: P): P {
  const from = (k: P, part: number): P => p.map((x, i) => x + part * h * k[i]);
  const k2 = F(from(k1, 0.5), t + h / 2);
  const k3 = F(from(k2, 0.5), t + h / 2);
  const k4 = F(from(k3, 1), t + h);
  return p.map((x, i) => x + (h * (k1[i] + 2 * (k2[i] + k3[i]) + k4[i])) / 6);
}

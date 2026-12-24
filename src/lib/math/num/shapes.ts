/** Everything about shapes that the rest of the app needs. */

export { contains } from './shape/contains';
export { describe } from './shape/describe';
export {
  angle,
  arc,
  ball,
  box,
  brace,
  circle,
  disk,
  ends,
  group,
  label,
  path,
  point,
  polygon,
  rect,
  ring,
  sector
} from './shape/make';
export { area, bounds, center, isBody, opening, perimeter, type Bounds } from './shape/measure';
export { morph } from './shape/morph';
export { mirror, move, rotate, scale, transform, type PointMap } from './shape/move';
export { outline } from './shape/outline';

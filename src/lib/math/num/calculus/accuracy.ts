/**
 * How exactly areas have to be known. For an answer, all digits count. In a picture nobody sees the
 * ninth one, and doing without makes the difference between a curve that follows the pointer and
 * one that takes seconds: when an area is made of areas, both of them get by with less.
 */

/** As a part of everything that was added up. About where rounding begins. */
const FINE = 2e-14;
const ROUGH = 1e-10;
/** An area inside another one has to be better than that, or it looks like noise from there. */
const INSIDE = 1 / 64;

let room = FINE;
/** How many areas are being worked out inside each other. */
let depth = 0;

function using<T>(next: number, run: () => T, deeper = 0): T {
  const before = room;
  room = next;
  depth += deeper;
  try {
    return run();
  } finally {
    room = before;
    depth -= deeper;
  }
}

/** For everything that is only looked at. */
export const roughly = <T>(run: () => T): T => using(ROUGH, run);

/** For what is kept, and for whoever compares numbers that are nearly the same, like slopes and limits. */
export const precisely = <T>(run: () => T): T => (room === FINE ? run() : using(FINE, run));

/** Works out an area, and says how far off it may be. */
export const measuring = <T>(run: (room: number) => T): T => {
  const own = room;
  return using(Math.max(FINE, own * INSIDE), () => run(own), 1);
};

/** Whether the area that is being worked out is a value of another one's function. */
export const isInside = (): boolean => depth > 1;

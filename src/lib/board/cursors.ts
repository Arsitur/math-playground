/**
 * Pens show their own tip instead of an arrow. As real cursors they are moved by the system and
 * never lag behind, which something painted by the page would.
 */
const made = new Map<string, string>();

function cursor(key: string, side: number, svg: string, fallback: string): string {
  let css = made.get(key);
  if (!css) {
    const image = `<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}">${svg}</svg>`;
    const middle = Math.floor(side / 2);
    css = `url("data:image/svg+xml,${encodeURIComponent(image)}") ${middle} ${middle}, ${fallback}`;
    if (made.size > 60) made.clear();
    made.set(key, css);
  }
  return css;
}

const half = (v: number): number => Math.round(v * 2) / 2;

/** A dot as wide as the pen writes. */
export function dotCursor(color: string, paper: string, width: number): string {
  const d = half(Math.min(Math.max(width, 4), 60));
  const side = Math.ceil(d) + 5;
  const c = side / 2;
  const dot = `<circle cx="${c}" cy="${c}" r="${d / 2 + 0.75}" fill="${color}" stroke="${paper}" stroke-width="1.5"/>`;
  return cursor(`dot ${color} ${paper} ${d}`, side, dot, 'crosshair');
}

/** The flat tip of the marker. */
export function tipCursor(color: string, paper: string, width: number): string {
  const d = half(Math.min(Math.max(width, 6), 110));
  const side = Math.ceil(d) + 6;
  const c = side / 2;
  const tip = `<rect x="${c - 3}" y="${c - d / 2}" width="6" height="${d}" rx="1.5" fill="${color}" stroke="${paper}"/>`;
  return cursor(`tip ${color} ${paper} ${d}`, side, tip, 'crosshair');
}

/** The rim of the eraser. */
export function ringCursor(color: string, radius: number): string {
  const side = radius * 2 + 4;
  const c = side / 2;
  const ring = `<circle cx="${c}" cy="${c}" r="${radius}" fill="${color}" fill-opacity="0.1" stroke="${color}" stroke-width="1.25"/>`;
  return cursor(`ring ${color} ${radius}`, side, ring, 'crosshair');
}

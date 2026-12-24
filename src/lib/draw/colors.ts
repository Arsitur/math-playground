import type { Color } from '../board/types';
import type { Colors } from '../theme/theme.svelte';

type Rgb = readonly [r: number, g: number, b: number];

/** `#58c4dd` → 0…1 per channel. The theme writes all its solid colours like this. */
function parse(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/*
 * Mixed in OKLab, where the way from one colour to another looks even: no muddy grey between blue
 * and yellow.
 */
const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const encoded = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

function toLab(rgb: Rgb): Rgb {
  const [r, g, b] = rgb.map(linear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  ];
}

function fromLab([lab0, a, b]: Rgb): Rgb {
  const l = (lab0 + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lab0 - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lab0 - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
  ].map((c) => Math.min(1, Math.max(0, encoded(Math.max(0, c))))) as unknown as Rgb;
}

const write = (rgb: Rgb): string =>
  `#${rgb.map((c) => Math.round(c * 255).toString(16).padStart(2, '0')).join('')}`;

/** Some of the way from one colour to another. */
export function mix(from: string, to: string, part: number): string {
  if (part <= 0) return from;
  if (part >= 1) return to;
  return write(fromLab(blend(toLab(parse(from)), toLab(parse(to)), part)));
}

const blend = (a: Rgb, b: Rgb, part: number): Rgb =>
  a.map((x, k) => x + (b[k] - x) * part) as unknown as Rgb;

/** A solid colour with this much of it showing. */
export function fade(hex: string, opacity: number): string {
  const [r, g, b] = parse(hex).map((c) => Math.round(c * 255));
  return `rgb(${r} ${g} ${b} / ${opacity})`;
}

/** The colour the last of many has, when the first one has this. Neighbours on the rainbow. */
const NEXT: Readonly<Record<Color, Color>> = {
  ink: 'gray',
  gray: 'ink',
  blue: 'green',
  teal: 'yellow',
  green: 'yellow',
  yellow: 'orange',
  orange: 'red',
  red: 'pink',
  pink: 'purple',
  purple: 'blue'
};

/** A scale of colours as `steps` ready strings. */
export type Ramp = readonly string[];

function rampThrough(stops: readonly string[], steps: number): Ramp {
  const labs = stops.map((stop) => toLab(parse(stop)));
  return Array.from({ length: steps }, (_, k) => {
    const at = (k / Math.max(1, steps - 1)) * (labs.length - 1);
    const i = Math.min(labs.length - 2, Math.floor(at));
    return write(fromLab(blend(labs[i], labs[i + 1], at - i)));
  });
}

const STEPS = 64;
const kept = new Map<string, Ramp>();
function remembered(key: string, make: () => Ramp): Ramp {
  let ramp = kept.get(key);
  if (!ramp) kept.set(key, (ramp = make()));
  return ramp;
}

/** From the first member of a family to the last. */
export function familyRamp(colors: Colors, color: Color): Ramp {
  return remembered(`family ${color} ${colors.paper}`, () =>
    rampThrough([colors[color], colors[NEXT[color]]], STEPS)
  );
}

/** From slow to fast, for arrows: cold to warm. */
export function speedRamp(colors: Colors): Ramp {
  return remembered(`speed ${colors.paper}`, () =>
    rampThrough([colors.blue, colors.green, colors.yellow, colors.red], STEPS)
  );
}

/** The member of a ramp for `part` between 0 and 1. */
export const on = (ramp: Ramp, part: number): string =>
  ramp[Math.round(Math.min(1, Math.max(0, part || 0)) * (ramp.length - 1))];

/** What the numbers of a heat map stand for. */
export interface Scale {
  low: number;
  high: number;
  /** Zero has a colour of its own, with one colour below it and one above. */
  signed: boolean;
}

/** A scale that shows these numbers well: a few wild ones do not wash out all the others. */
export function scaleFor(values: ArrayLike<number>): Scale | null {
  const all: number[] = [];
  const step = Math.max(1, Math.floor(values.length / 4096));
  for (let k = 0; k < values.length; k += step) if (Number.isFinite(values[k])) all.push(values[k]);
  if (!all.length) return null;
  all.sort((a, b) => a - b);
  const at = (part: number) => all[Math.round(part * (all.length - 1))];
  const tame = (end: number, near: number, middle: number) =>
    Math.abs(end - middle) > 4 * Math.abs(near - middle) ? near : end;
  const middle = at(0.5);
  const low = tame(all[0], at(0.02), middle);
  const high = tame(all[all.length - 1], at(0.98), middle);
  if (low < 0 && high > 0) {
    const size = Math.max(-low, high);
    return { low: -size, high: size, signed: true };
  }
  return { low, high, signed: false };
}

/** On white paper the colours are made for letters and lines, and too dark to fill anything with. */
const FILLS: Partial<Record<Color, string>> = {
  blue: '#3f9fc6',
  teal: '#34ae93',
  green: '#78b257',
  yellow: '#f1bb2e',
  orange: '#ee9743',
  red: '#ec5f50',
  pink: '#dc78bb',
  purple: '#a07fd4'
};
const fills = (colors: Colors): Colors => (isDark(colors.paper) ? colors : { ...colors, ...FILLS });

/** 256 colours as bytes (r, g, b), for painting pixels. `warm` is the colour of large numbers. */
export function heatBytes(theme: Colors, scale: Scale, warm: Color = 'yellow'): Uint8ClampedArray {
  const colors = fills(theme);
  const cold: Color = warm === 'blue' || warm === 'teal' ? 'orange' : 'blue';
  const stops = scale.signed
    ? [colors[cold], mix(colors.paper, colors[cold], 0.12), mix(colors.paper, colors[warm], 0.12), colors[warm]]
    : [mix(colors.paper, colors.blue, 0.16), colors.blue, colors.green, colors.yellow];
  // around zero the paper shows through
  const at = scale.signed ? [0, 0.499, 0.501, 1] : [0, 0.4, 0.7, 1];
  const labs = stops.map((stop) => toLab(parse(stop)));
  const bytes = new Uint8ClampedArray(256 * 3);
  for (let k = 0; k < 256; k++) {
    const part = k / 255;
    let i = 0;
    while (i < at.length - 2 && part > at[i + 1]) i++;
    const rgb = fromLab(blend(labs[i], labs[i + 1], (part - at[i]) / (at[i + 1] - at[i])));
    rgb.forEach((c, channel) => (bytes[3 * k + channel] = c * 255));
  }
  return bytes;
}

/**
 * 256 colours for the cells of a matrix. Zero is a colour that is hardly there, and everything else
 * moves away from it: cold below, warm above. Without a sign they go from cold to warm.
 */
export function cellRamp(colors: Colors, signed: boolean): Ramp {
  return remembered(`cells ${signed} ${colors.paper}`, () => {
    const { paper, ink, blue, green, yellow } = fills(colors);
    if (!signed) return rampThrough([mix(paper, blue, 0.2), blue, green, yellow], 256);
    const nothing = mix(paper, ink, 0.08);
    // zero is number 128, see `heatOf`
    return [...rampThrough([blue, nothing], 129).slice(0, 128), ...rampThrough([nothing, yellow], 128)];
  });
}

/** Whether something bright, rather than something dark, is easy to read on a colour. */
export const isDark = (hex: string): boolean => toLab(parse(hex))[0] < 0.62;

/** The colours of a ramp as bytes (r, g, b), for painting pixels. */
export const bytesOf = (ramp: Ramp): Uint8ClampedArray =>
  Uint8ClampedArray.from(ramp.flatMap((hex) => parse(hex).map((c) => Math.round(c * 255))));

/** Which of the 256 colours a number gets. */
export function heatOf(v: number, { low, high }: Scale): number {
  if (high === low) return 160;
  return Math.max(0, Math.min(255, Math.round(((v - low) / (high - low)) * 255)));
}

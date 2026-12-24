/** Numbers the way they are shown, dragged and slid. */

const SUPERSCRIPT: Readonly<Record<string, string>> = {
  '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹'
};

/** Six digits are enough to recognise a number and few enough to read at a glance. */
const DIGITS = 6;

interface Shown {
  sign: '' | '−';
  digits: string;
  /** Power of ten, when the number is too large or too small to write out. */
  power: number;
}

function shown(x: number, digits: number): Shown {
  const sign = x < 0 ? '−' : '';
  const size = Math.abs(x);
  if (size === 0) return { sign: '', digits: '0', power: 0 };
  // whole numbers are shown in full as long as they can be read
  if (Number.isInteger(size) && size < 1e9) return { sign, digits: String(size), power: 0 };
  const rounded = Number(size.toPrecision(digits));
  const power = Math.floor(Math.log10(rounded) + 1e-12);
  if (power < 9 && power > -6) {
    const places = Math.max(0, digits - 1 - power);
    return { sign, digits: trim(rounded.toFixed(Math.min(places, 20))), power: 0 };
  }
  return { sign, digits: trim((rounded / 10 ** power).toPrecision(digits)), power };
}

const trim = (digits: string): string =>
  digits.includes('.') ? digits.replace(/\.?0+$/, '') : digits;

/** `8.9955`, `−0.25`, `1.2 × 10⁻⁷`, `∞`. */
export function numberText(x: number, digits = DIGITS): string {
  if (Number.isNaN(x)) return 'not defined';
  if (!Number.isFinite(x)) return x < 0 ? '−∞' : '∞';
  const n = shown(x, digits);
  if (n.power === 0) return n.sign + n.digits;
  const power = [...String(n.power)].map((c) => SUPERSCRIPT[c]).join('');
  return `${n.sign}${n.digits === '1' ? '' : `${n.digits} × `}10${power}`;
}

/** The same in LaTeX. */
export function numberLatex(x: number, digits = DIGITS): string {
  if (Number.isNaN(x)) return '\\text{not defined}';
  if (!Number.isFinite(x)) return x < 0 ? '-\\infty' : '\\infty';
  const n = shown(x, digits);
  const sign = n.sign ? '-' : '';
  if (n.power === 0) return sign + n.digits;
  return `${sign}${n.digits === '1' ? '' : `${n.digits}\\cdot`}10^{${n.power}}`;
}

// ——— dragging ———

/** Digits after the point, as written: 3 for `0.001`, 0 for `12`. */
export const decimalsOf = (written: string): number => /\.(\d*)/.exec(written)?.[1].length ?? 0;

/** Digits after the point that a number needs. */
export function decimalsNeeded(x: number): number {
  const [digits, power] = Math.abs(x).toString().split('e');
  return Math.max(0, decimalsOf(digits) - Number(power ?? 0));
}

/** Cleans up what adding many small steps does: 0.30000000000000004. */
export const roundTo = (x: number, decimals: number): number =>
  // + 0 turns -0 into 0
  Number(x.toFixed(Math.min(Math.max(decimals, 0), 20))) + 0;

/**
 * A number after so many steps of its last digit. A nudge can always be smaller and is never
 * nothing, so 0.1 goes on with 0.09, and 0.01 with 0.009.
 */
export function stepped(value: number, steps: number, decimals: number, nudge = false): number {
  if (!nudge || value === 0) {
    return roundTo(value + steps * 10 ** -decimals, Math.max(decimals, decimalsNeeded(value)));
  }
  const up = Math.sign(steps) === Math.sign(value);
  let size = Math.abs(value);
  for (let n = Math.abs(steps); n > 0; n--) {
    // where its first digit is, or the next one when that is a 1 that goes away
    const place = -Math.floor(Math.log10(size) + (up ? 1e-9 : -1e-9));
    if (place > 12) break;
    const places = Math.max(decimals, place);
    size = roundTo(size + (up ? 1 : -1) * 10 ** -places, places);
  }
  return Math.sign(value) * size;
}

// ——— sliders ———

export type Range = readonly [from: number, to: number];

const COUNTING = /^[ijklmnNKM]$/;

const NUDGE =
  /^(h|d(\p{L}|alpha|beta|gamma|delta|epsilon|theta|lambda|mu|phi|psi|rho|sigma|tau|omega)(_\w+)?)$/u;

/** `dx`, `dt`, `dtheta`: a nudge. Also `h`, which is what books call it. */
export const isNudge = (name: string | undefined): boolean => name !== undefined && NUDGE.test(name);

/** The next of 1, 2, 5, 10, 20 … that is at least this much. */
function roomy(x: number): number {
  const ten = 10 ** Math.floor(Math.log10(x));
  return [1, 2, 5, 10].map((k) => k * ten).find((k) => k >= x * (1 - 1e-9))!;
}

/** The next smaller one of 1, 2, 5, 10, 20 … */
export function rounder(x: number): number {
  const ten = 10 ** Math.floor(Math.log10(x) + 1e-9);
  const digit = [5, 2, 1].find((k) => k * ten < x * (1 - 1e-9)) ?? 0.5;
  return Number((digit * ten).toPrecision(1));
}

/** Where a slider runs when nobody has said. */
export function rangeFor(value: number, name?: string): Range {
  const size = Math.abs(value);
  if (isNudge(name) && value !== 0 && size <= 1) {
    // a thousand pieces in every unit look smooth, and more are there for those who want them
    const least = Math.min(0.001, Number((roomy(size) / 10).toPrecision(1)));
    return value > 0 ? [least, 1] : [-1, -least];
  }
  if (value === 0) return name !== undefined && /^[tpsu]$/.test(name) ? [0, 1] : [-5, 5];
  if (COUNTING.test(name ?? '') && Number.isInteger(value) && value > 0) {
    return [1, Math.max(10, roomy(2 * size))];
  }
  if (value > 0 && value <= 1) return [0, 1];
  const to = roomy(2 * size);
  return value > 0 ? [0, to] : [-to, to];
}

/** Nudges live on many scales at once, so their slider moves by factors instead of steps. */
export const isLog = ([from, to]: Range, name?: string): boolean =>
  isNudge(name) && from * to > 0 && Math.max(from / to, to / from) >= 50;

/** A number typed as the end of a slider: `10`, `-2.5`, `2pi`, `pi/2`. NaN when it is not one. */
export function readNumber(text: string): number {
  const tidy = text.trim().replace(/[−–]/g, '-').replace(',', '.').replace(/\s+/g, '');
  const parts = /^([+-]?)(\d*\.?\d*(?:e[+-]?\d+)?)\*?(pi|π)?(?:\/(\d+\.?\d*))?$/i.exec(tidy);
  if (!parts || (!parts[2] && !parts[3])) return NaN;
  const size = (parts[2] ? Number(parts[2]) : 1) * (parts[3] ? Math.PI : 1);
  return ((parts[1] === '-' ? -size : size) / (parts[4] ? Number(parts[4]) : 1)) + 0;
}

/** The smallest change a slider makes: about a hundredth of its way, always 1, 0.1, 0.01 … */
export function sliderStep([from, to]: Range, name?: string): number {
  if (COUNTING.test(name ?? '') && Number.isInteger(from) && Number.isInteger(to)) return 1;
  return 10 ** Math.floor(Math.log10(Math.abs(to - from) / 100) + 1e-9);
}

/** How wide a number is when it is typeset, in ems. All digits are equally wide. */
export const widthOf = (digits: string): number =>
  [...digits].reduce((sum, c) => sum + (WIDTHS[c] ?? (/[⁰¹²³⁴-⁹]/.test(c) ? 0.35 : 0.5)), 0);

const WIDTHS: Readonly<Record<string, number>> = {
  '.': 0.278,
  ' ': 0.333,
  '-': 0.778,
  '−': 0.778,
  '×': 0.778,
  '∞': 1,
  '⁻': 0.545
};

/** Room for every number on a slider, so that it can stay where it is while the number changes. */
export function roomFor(range: Range, name?: string): number {
  const decimals = isLog(range, name)
    ? decimalsNeeded(Math.min(...range.map(Math.abs))) + 1
    : decimalsNeeded(sliderStep(range, name));
  return Math.max(...range.map((x) => widthOf(x.toFixed(Math.min(decimals, 20)))));
}

/** The number at a place on the slider, 0 at its left end and 1 at its right. */
export function atPlace(place: number, range: Range, name?: string): number {
  const [from, to] = range;
  const p = Math.min(1, Math.max(0, place));
  if (isLog(range, name)) {
    const value = from * (to / from) ** p;
    // two digits: 0.0013, not 0.00127983
    return Number(value.toPrecision(2));
  }
  const step = sliderStep(range, name);
  const value = from + Math.round((p * (to - from)) / step) * step;
  return roundTo(Math.min(Math.max(value, Math.min(from, to)), Math.max(from, to)), decimalsNeeded(step));
}

/** Where a number is on the slider, never outside of it. */
export function placeOnSlider(value: number, range: Range, name?: string): number {
  const [from, to] = range;
  if (from === to) return 0;
  const p =
    isLog(range, name) && value * from > 0
      ? Math.log(value / from) / Math.log(to / from)
      : (value - from) / (to - from);
  return Math.min(1, Math.max(0, p));
}

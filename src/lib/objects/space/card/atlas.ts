import { CanvasTexture, NearestFilter } from 'three';
import { fontOf } from '../../../draw/shapes';

/** Where a word is on the sheet, in pixels. */
export interface Stamp {
  x: number;
  y: number;
  w: number;
  h: number;
}

const SIDE = 1024;
/** Clear pixels around every word: for its rim, and so that none of its neighbours shows. */
export const RIM = 6;

/**
 * A sheet with every word there is on a picture, for the graphics card: written once, in white, and
 * then only put where it belongs. When the sheet is full it begins again with the words at hand.
 */
export class Atlas {
  readonly texture: CanvasTexture;
  readonly #ctx: CanvasRenderingContext2D;
  readonly #stamps = new Map<string, Stamp>();
  #x = 0;
  #y = 0;
  #high = 0;

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIDE;
    this.#ctx = canvas.getContext('2d')!;
    this.texture = new CanvasTexture(canvas);
    this.texture.flipY = false;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = this.texture.magFilter = NearestFilter;
  }

  /** Where these words are, for a picture with `fine` pixels for each unit. */
  stamps(words: readonly { text: string; size: number; italic: boolean }[], fine: number): Stamp[] {
    const all = (): (Stamp | null)[] =>
      words.map(({ text, size, italic }) => this.#stamp(text, fontOf(Math.round(size * fine), italic)));
    let found = all();
    if (found.includes(null)) {
      this.clear();
      found = all();
    }
    return found.map((stamp) => stamp ?? { x: 0, y: 0, w: 0, h: 0 });
  }

  /** The letters may look different now: a font has arrived. */
  clear(): void {
    this.#stamps.clear();
    this.#x = this.#y = this.#high = 0;
    this.#ctx.clearRect(0, 0, SIDE, SIDE);
    this.texture.needsUpdate = true;
  }

  #stamp(text: string, font: string): Stamp | null {
    const key = `${font} ${text}`;
    const known = this.#stamps.get(key);
    if (known) return known;
    const ctx = this.#ctx;
    ctx.font = font;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    const size = ctx.measureText(text);
    // slanted letters reach further than they are wide
    const left = Math.ceil(Math.max(0, size.actualBoundingBoxLeft)) + RIM;
    const w = left + Math.ceil(Math.max(size.width, size.actualBoundingBoxRight)) + RIM;
    const half =
      Math.ceil(Math.max(size.actualBoundingBoxAscent, size.actualBoundingBoxDescent)) + RIM;
    const h = 2 * half;
    if (this.#x + w > SIDE) {
      this.#x = 0;
      this.#y += this.#high;
      this.#high = 0;
    }
    if (w > SIDE || this.#y + h > SIDE) return null;
    const stamp = { x: this.#x, y: this.#y, w, h };
    ctx.fillText(text, stamp.x + left, stamp.y + half);
    this.#x += w;
    this.#high = Math.max(this.#high, h);
    this.#stamps.set(key, stamp);
    this.texture.needsUpdate = true;
    return stamp;
  }
}

import type { Room, V3 } from './lens';
import { isInside, Pen, veiled, type Dyed, type Piece, type Skin } from './model';

/** The same piece where it belongs in another box. What is outside of that one is left out. */
export function carried(piece: Piece, from: Room, to: Room): Piece {
  if (from === to) return piece;
  const k = from.half.map((half, i) => half / to.half[i]) as unknown as V3;
  const d = from.mid.map((mid, i) => (mid - to.mid[i]) / to.half[i]) as unknown as V3;
  if (k.every((x) => x === 1) && d.every((x) => x === 0)) return piece;
  const move = (at: ArrayLike<number>, i: number): V3 => [d[0] + k[0] * at[i], d[1] + k[1] * at[i + 1], d[2] + k[2] * at[i + 2]];

  const { skins, strokes, dots, blocks, words } = piece;
  const pen = new Pen();
  for (let i = 0; i < (strokes?.n ?? 0); i++) {
    const { ends, form, ink } = strokes!;
    const [width, tip] = [form[2 * i], form[2 * i + 1]];
    pen.line(move(ends, 6 * i), move(ends, 6 * i + 3), { ink: ink[i], width: Math.abs(width), tip, dashed: width < 0 });
  }
  for (let i = 0; i < (dots?.n ?? 0); i++) pen.dot(move(dots!.at, 3 * i), dots!.ink[i], dots!.size[i]);
  return {
    ...pen.piece,
    ...(skins && { skins: skins.map((dyed) => ({ ...dyed, skin: movedSkin(dyed.skin, move, k) })) }),
    // columns are never slow: they are numbers that are known already
    ...(blocks && { blocks }),
    ...(words && {
      words: words.flatMap((word) => {
        const at = move(word.at, 0);
        return isInside(at) ? [{ ...word, at, from: word.from && move(word.from, 0) }] : [];
      })
    })
  };
}

function movedSkin(skin: Skin, move: (at: ArrayLike<number>, i: number) => V3, k: V3): Skin {
  const n = skin.at.length;
  const [at, normal] = [new Float32Array(n), new Float32Array(n)];
  const isOut = new Uint8Array(n / 3);
  for (let i = 0; i < n; i += 3) {
    const p = move(skin.at, i);
    at.set(p, i);
    // what is pulled longer along an axis looks less along it
    for (let c = 0; c < 3; c++) normal[i + c] = skin.normal[i + c] / k[c];
    if (!isInside(p)) isOut[i / 3] = 1;
  }
  const index: number[] = [];
  for (let i = 0; i < skin.index.length; i += 3) {
    const [a, b, c] = [skin.index[i], skin.index[i + 1], skin.index[i + 2]];
    if (!isOut[a] && !isOut[b] && !isOut[c]) index.push(a, b, c);
  }
  return { at, normal, net: skin.net, index: Uint32Array.from(index) };
}

/** How much of something is there still when it is not up to date any more. */
const PALE = 0.3;
const pale = new WeakMap<Piece, Piece>();

/** Less of it shows: it is not up to date any more. The same one again when asked twice. */
export function faded(piece: Piece): Piece {
  let known = pale.get(piece);
  if (!known) pale.set(piece, (known = lessOf(piece, PALE)));
  return known;
}

function lessOf({ skins, strokes, dots, blocks, words }: Piece, part: number): Piece {
  const less = (ink: Uint32Array): Uint32Array => ink.map((one) => veiled(one, part));
  return {
    ...(skins && { skins: skins.map((dyed): Dyed => ({ ...dyed, ink: less(dyed.ink) })) }),
    ...(strokes && { strokes: { ...strokes, ink: less(strokes.ink) } }),
    ...(dots && { dots: { ...dots, ink: less(dots.ink) } }),
    ...(blocks && { blocks: { ...blocks, ink: less(blocks.ink) } }),
    ...(words && { words: words.map((word) => ({ ...word, ink: veiled(word.ink, part) })) })
  };
}

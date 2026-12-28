import type { Draft } from '../board/store.svelte';
import { clamp } from '../board/geometry';
import type { Color } from '../board/types';

export const MAX_STROKE_UNPACKED_BYTES = 4 * 1024 * 1024;
export const MAX_IMPORT_STROKES = 60_000;

export type ProtoField =
  | { fn: number; wt: 0; val: bigint }
  | { fn: number; wt: 1; val: number }
  | { fn: number; wt: 2; raw: Uint8Array }
  | { fn: number; wt: 5; val: number };

export interface DecodedGoodNotesStroke {
  /** Points in GoodNotes coordinates (normalized to page origin after filtering): x, y, p, ... */
  pts: number[];
  color: Color;
  size: number;
  pen: 'pen' | 'marker';
}

export interface GoodNotesVectorPage {
  name: string;
  /** Normalized to start near (0, 0) after outlier filtering. */
  w: number;
  h: number;
  strokes: DecodedGoodNotesStroke[];
  /** Focus rectangle in normalized page coordinates. */
  focus: { x: number; y: number; w: number; h: number };
}

const FMT_FLAT = 'vuA(v)A(S(uu))A(S(uuuu))vA(f)';
const FMT_PRESSURE = 'vuA(v)A(u)A(u)A(v)A(v)A(u)A(u)A(u)A(u)A(v)';
const MAX_POINTS_PER_STROKE = 99_000; // validate.ts allows 300_000 numbers (100_000 xyz/xyp triples)

const round2 = (n: number): number => {
  const r = Math.round(n * 100) / 100;
  return r === 0 ? 0 : r;
};

const utf8 = new TextDecoder('utf-8', { fatal: false });

export function readVarint(bytes: Uint8Array, pos: number): { val: bigint; pos: number } | null {
  let val = 0n;
  let shift = 0n;
  while (pos < bytes.length) {
    const byte = bytes[pos++];
    val |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return { val, pos };
    shift += 7n;
    if (shift > 70n) return null;
  }
  return null;
}

export function parseProtoFields(bytes: Uint8Array): ProtoField[] | null {
  const fields: ProtoField[] = [];
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 0;

  while (pos < bytes.length) {
    const tagR = readVarint(bytes, pos);
    if (!tagR) return null;
    const tag = Number(tagR.val);
    const fn = tag >>> 3;
    const wt = tag & 7;
    if (fn === 0) return null;
    pos = tagR.pos;

    if (wt === 0) {
      const v = readVarint(bytes, pos);
      if (!v) return null;
      pos = v.pos;
      fields.push({ fn, wt: 0, val: v.val });
    } else if (wt === 1) {
      if (pos + 8 > bytes.length) return null;
      fields.push({ fn, wt: 1, val: dv.getFloat64(pos, true) });
      pos += 8;
    } else if (wt === 2) {
      const lenR = readVarint(bytes, pos);
      if (!lenR) return null;
      const len = Number(lenR.val);
      pos = lenR.pos;
      if (!Number.isSafeInteger(len) || len < 0 || pos + len > bytes.length) return null;
      fields.push({ fn, wt: 2, raw: bytes.subarray(pos, pos + len) });
      pos += len;
    } else if (wt === 5) {
      if (pos + 4 > bytes.length) return null;
      fields.push({ fn, wt: 5, val: dv.getFloat32(pos, true) });
      pos += 4;
    } else {
      return null;
    }
  }
  return fields;
}

export function* iterateLengthDelimited(bytes: Uint8Array): Generator<Uint8Array> {
  let pos = 0;
  while (pos < bytes.length) {
    const lenR = readVarint(bytes, pos);
    if (!lenR) return;
    const len = Number(lenR.val);
    pos = lenR.pos;
    if (!Number.isSafeInteger(len) || len < 0 || pos + len > bytes.length) return;
    yield bytes.subarray(pos, pos + len);
    pos += len;
  }
}

/**
 * Decodes Apple's Compression Framework LZ4 framing (`bv41` compressed block,
 * `bv4-` uncompressed block, `bv4$` end-of-stream).
 */
export function decodeAppleLz4(src: Uint8Array): Uint8Array {
  const dv = new DataView(src.buffer, src.byteOffset, src.byteLength);
  const chunks: Uint8Array[] = [];
  let pos = 0;
  let totalOut = 0;

  while (pos + 4 <= src.length) {
    const magic = String.fromCharCode(src[pos], src[pos + 1], src[pos + 2], src[pos + 3]);
    pos += 4;
    if (magic === 'bv4$') break;

    if (magic === 'bv4-') {
      if (pos + 4 > src.length) throw new Error('Truncated bv4- block header.');
      const rawLen = dv.getUint32(pos, true);
      pos += 4;
      if (rawLen > MAX_STROKE_UNPACKED_BYTES || totalOut + rawLen > MAX_STROKE_UNPACKED_BYTES) {
        throw new Error('GoodNotes stroke payload exceeds uncompressed size limit.');
      }
      if (pos + rawLen > src.length) throw new Error('Truncated bv4- block data.');
      chunks.push(src.subarray(pos, pos + rawLen));
      totalOut += rawLen;
      pos += rawLen;
    } else if (magic === 'bv41') {
      if (pos + 8 > src.length) throw new Error('Truncated bv41 block header.');
      const dstLen = dv.getUint32(pos, true);
      const srcLen = dv.getUint32(pos + 4, true);
      pos += 8;
      if (dstLen > MAX_STROKE_UNPACKED_BYTES || totalOut + dstLen > MAX_STROKE_UNPACKED_BYTES) {
        throw new Error('GoodNotes stroke payload exceeds uncompressed size limit.');
      }
      const end = pos + srcLen;
      if (end > src.length) throw new Error('Truncated bv41 block data.');

      const out = new Uint8Array(dstLen);
      let ip = pos;
      let op = 0;

      while (ip < end) {
        const token = src[ip++];
        let litLen = token >>> 4;
        if (litLen === 15) {
          let b = 255;
          while (b === 255) {
            if (ip >= end) throw new Error('Truncated bv41 literal length.');
            b = src[ip++];
            litLen += b;
          }
        }
        if (ip + litLen > end || op + litLen > dstLen) {
          throw new Error('Corrupt bv41 literal copy bounds.');
        }
        out.set(src.subarray(ip, ip + litLen), op);
        ip += litLen;
        op += litLen;
        if (ip >= end) break;

        if (ip + 2 > end) throw new Error('Truncated bv41 match offset.');
        const offset = src[ip] | (src[ip + 1] << 8);
        ip += 2;
        if (offset === 0 || offset > op) throw new Error('Invalid bv41 match offset.');

        let matchLen = (token & 0x0f) + 4;
        if ((token & 0x0f) === 15) {
          let b = 255;
          while (b === 255) {
            if (ip >= end) throw new Error('Truncated bv41 match length.');
            b = src[ip++];
            matchLen += b;
          }
        }
        if (op + matchLen > dstLen) throw new Error('Corrupt bv41 match copy bounds.');

        let mPos = op - offset;
        for (let k = 0; k < matchLen; k++) {
          out[op++] = out[mPos++];
        }
      }

      const slice = op === dstLen ? out : out.subarray(0, op);
      chunks.push(slice);
      totalOut += slice.byteLength;
      pos = end;
    } else {
      throw new Error(`Unknown Apple LZ4 block magic: ${magic}`);
    }
  }

  if (chunks.length === 1) return chunks[0];
  const merged = new Uint8Array(totalOut);
  let off = 0;
  for (const chunk of chunks) {
    merged.set(chunk, off);
    off += chunk.byteLength;
  }
  return merged;
}

function sampleQuad(
  out: number[],
  x0: number,
  y0: number,
  p0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  p1: number
): void {
  const chord = Math.hypot(cx - x0, cy - y0) + Math.hypot(x1 - cx, y1 - cy);
  const steps = clamp(Math.ceil(chord / 10), 1, 6);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const x = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
    const y = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
    const p = p0 + (p1 - p0) * t;
    if (Number.isFinite(x) && Number.isFinite(y) && out.length < MAX_POINTS_PER_STROKE * 3) {
      out.push(x, y, p);
    }
  }
}

export interface DecodedTplStroke {
  width: number;
  subpaths: number[][];
}

/**
 * Decodes Troy Hanson TPL stroke records used by GoodNotes 5/6 (`FMT_FLAT` and `FMT_PRESSURE`).
 */
export function decodeStrokeTpl(dec: Uint8Array): DecodedTplStroke | null {
  if (dec.byteLength < 10) return null;
  if (dec[0] !== 0x74 || dec[1] !== 0x70 || dec[2] !== 0x6c) return null; // "tpl"

  const nul = dec.indexOf(0, 8);
  if (nul < 8) return null;
  let fmt = '';
  for (let i = 8; i < nul; i++) fmt += String.fromCharCode(dec[i]);

  const dv = new DataView(dec.buffer, dec.byteOffset, dec.byteLength);
  let pos = nul + 1;

  const canRead = (n: number): boolean => pos + n <= dec.byteLength;
  const readU16 = (): number => {
    const v = dv.getUint16(pos, true);
    pos += 2;
    return v;
  };
  const readU32 = (): number => {
    const v = dv.getUint32(pos, true);
    pos += 4;
    return v;
  };
  const readF32 = (): number => {
    const v = dv.getFloat32(pos, true);
    pos += 4;
    return v;
  };

  if (fmt === FMT_FLAT) {
    if (!canRead(10)) return null;
    readU16(); // v1
    const rawW = readF32();
    const nCmds = readU32();
    if (!canRead(nCmds * 2 + 4)) return null;
    const cmds = new Uint16Array(nCmds);
    for (let i = 0; i < nCmds; i++) cmds[i] = readU16();

    const nMoves = readU32();
    if (!canRead(nMoves * 8 + 4)) return null;
    const moves = new Float32Array(nMoves * 2);
    for (let i = 0; i < moves.length; i++) moves[i] = readF32();

    const nQuads = readU32();
    if (!canRead(nQuads * 16)) return null;
    const quads = new Float32Array(nQuads * 4);
    for (let i = 0; i < quads.length; i++) quads[i] = readF32();

    const subpaths: number[][] = [];
    let current: number[] | null = null;
    let mi = 0;
    let qi = 0;

    for (let i = 0; i < cmds.length; i++) {
      const cmd = cmds[i];
      if (cmd === 0) {
        if (mi + 1 >= moves.length) break;
        const x = moves[mi++];
        const y = moves[mi++];
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        current = [x, y, 0.5];
        subpaths.push(current);
      } else if (cmd === 1) {
        if (!current || qi + 3 >= quads.length) break;
        const cx = quads[qi++];
        const cy = quads[qi++];
        const x = quads[qi++];
        const y = quads[qi++];
        if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(x) || !Number.isFinite(y)) {
          continue;
        }
        const px = current[current.length - 3];
        const py = current[current.length - 2];
        sampleQuad(current, px, py, 0.5, cx, cy, x, y, 0.5);
      }
    }

    const width = Number.isFinite(rawW) && rawW > 0 ? rawW : 1.6;
    return { width, subpaths };
  }

  if (fmt === FMT_PRESSURE) {
    if (!canRead(10)) return null;
    readU16(); // v1
    const rawW = readF32();
    const nCmds = readU32();
    if (!canRead(nCmds * 2 + 4)) return null;
    const cmds = new Uint16Array(nCmds);
    for (let i = 0; i < nCmds; i++) cmds[i] = readU16();

    const nA2 = readU32();
    if (!canRead(nA2 * 4 + 4)) return null;
    const moveStream = new Float32Array(nA2);
    for (let i = 0; i < nA2; i++) moveStream[i] = readF32();

    const nA3 = readU32();
    if (!canRead(nA3 * 4)) return null;
    const quadStream = new Float32Array(nA3);
    for (let i = 0; i < nA3; i++) quadStream[i] = readF32();

    const subpaths: number[][] = [];
    let current: number[] | null = null;
    let mi = 0;
    let qi = 0;

    for (let i = 0; i < cmds.length; i++) {
      const cmd = cmds[i];
      if (cmd === 0) {
        if (mi + 1 >= moveStream.length) break;
        const x = moveStream[mi++];
        const y = moveStream[mi++];
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        current = [x, y, 0.5];
        subpaths.push(current);
      } else if (cmd === 1) {
        if (!current || qi + 3 >= quadStream.length) break;
        const cx = quadStream[qi++];
        const cy = quadStream[qi++];
        const x = quadStream[qi++];
        const y = quadStream[qi++];
        if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(x) || !Number.isFinite(y)) {
          continue;
        }
        const px = current[current.length - 3];
        const py = current[current.length - 2];
        sampleQuad(current, px, py, 0.5, cx, cy, x, y, 0.5);
      } else if (cmd === 2) {
        if (mi + 2 >= moveStream.length) break;
        const x = moveStream[mi++];
        const y = moveStream[mi++];
        const p = moveStream[mi++];
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        const pressure = Number.isFinite(p) ? clamp(p, 0.15, 1) : 0.5;
        current = [x, y, pressure];
        subpaths.push(current);
      } else if (cmd === 3) {
        if (!current || qi + 5 >= quadStream.length) break;
        const cx = quadStream[qi++];
        const cy = quadStream[qi++];
        const x = quadStream[qi++];
        const y = quadStream[qi++];
        qi++; // p1 control pressure (linearly interpolated from prev -> p2)
        const p2 = quadStream[qi++];
        if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(x) || !Number.isFinite(y)) {
          continue;
        }
        const px = current[current.length - 3];
        const py = current[current.length - 2];
        const pp = current[current.length - 1];
        const endP = Number.isFinite(p2) ? clamp(p2, 0.15, 1) : pp;
        sampleQuad(current, px, py, pp, cx, cy, x, y, endP);
      }
    }

    const width = Number.isFinite(rawW) && rawW > 0 ? rawW : 1.8;
    return { width, subpaths };
  }

  return null;
}

function getFloatField(fields: readonly ProtoField[], fn: number, fallback: number): number {
  const f = fields.find((x) => x.fn === fn);
  if (!f) return fallback;
  if (f.wt === 5 || f.wt === 1) return Number.isFinite(f.val) ? f.val : fallback;
  return fallback;
}

function parsePointMsg(raw: Uint8Array): [number, number] | null {
  const fs = parseProtoFields(raw);
  if (!fs) return null;
  const x = getFloatField(fs, 1, 0);
  const y = getFloatField(fs, 2, 0);
  return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
}

function decodeSnappedShape(
  raw: Uint8Array,
  dx: number,
  dy: number
): { width: number; pts: number[] } | null {
  const fields = parseProtoFields(raw);
  if (!fields) return null;
  const width = getFloatField(fields, 15, 1.6);

  // f9.f1: snapped polyline / polygon
  const f1 = fields.find((x) => x.fn === 1 && x.wt === 2);
  if (f1 && f1.wt === 2) {
    const polyFields = parseProtoFields(f1.raw);
    if (!polyFields) return null;
    const verts: [number, number][] = [];
    for (const pf of polyFields) {
      if (pf.fn === 1 && pf.wt === 2) {
        const pt = parsePointMsg(pf.raw);
        if (pt) verts.push([pt[0] + dx, pt[1] + dy]);
      }
    }
    if (verts.length === 0) return null;
    const pts: number[] = [verts[0][0], verts[0][1], 0.5];
    for (let i = 1; i < verts.length; i++) {
      const [ax, ay] = verts[i - 1];
      const [bx, by] = verts[i];
      const dist = Math.hypot(bx - ax, by - ay);
      const segs = Math.max(1, Math.min(200, Math.ceil(dist / 18)));
      for (let s = 1; s <= segs; s++) {
        const t = s / segs;
        if (pts.length >= MAX_POINTS_PER_STROKE * 3) break;
        pts.push(ax + (bx - ax) * t, ay + (by - ay) * t, 0.5);
      }
    }
    return { width: width > 0 ? width : 1.6, pts };
  }

  // f9.f2: snapped quadratic arc (f1=p0, f2=ctrl, f3=p1)
  const f2 = fields.find((x) => x.fn === 2 && x.wt === 2);
  if (f2 && f2.wt === 2) {
    const arcFields = parseProtoFields(f2.raw);
    if (!arcFields) return null;
    const p0f = arcFields.find((x) => x.fn === 1 && x.wt === 2);
    const cf = arcFields.find((x) => x.fn === 2 && x.wt === 2);
    const p1f = arcFields.find((x) => x.fn === 3 && x.wt === 2);
    if (!p0f || p0f.wt !== 2 || !cf || cf.wt !== 2 || !p1f || p1f.wt !== 2) return null;
    const p0 = parsePointMsg(p0f.raw);
    const ctrl = parsePointMsg(cf.raw);
    const p1 = parsePointMsg(p1f.raw);
    if (!p0 || !ctrl || !p1) return null;
    const pts: number[] = [];
    const steps = 16;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const mt = 1 - t;
      const x = mt * mt * p0[0] + 2 * mt * t * ctrl[0] + t * t * p1[0] + dx;
      const y = mt * mt * p0[1] + 2 * mt * t * ctrl[1] + t * t * p1[1] + dy;
      pts.push(x, y, 0.5);
    }
    return { width: width > 0 ? width : 1.6, pts };
  }

  // f9.f4: snapped ellipse / circle (f1=center, f2=radii, f3=angleRad)
  const f4 = fields.find((x) => x.fn === 4 && x.wt === 2);
  if (f4 && f4.wt === 2) {
    const ellFields = parseProtoFields(f4.raw);
    if (!ellFields) return null;
    const centerF = ellFields.find((x) => x.fn === 1 && x.wt === 2);
    const radiiF = ellFields.find((x) => x.fn === 2 && x.wt === 2);
    if (!centerF || centerF.wt !== 2 || !radiiF || radiiF.wt !== 2) return null;
    const center = parsePointMsg(centerF.raw);
    const radii = parsePointMsg(radiiF.raw);
    if (!center || !radii) return null;
    const angle = getFloatField(ellFields, 3, 0);
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const pts: number[] = [];
    const steps = 40;
    for (let i = 0; i <= steps; i++) {
      const theta = (i / steps) * Math.PI * 2;
      const lx = Math.cos(theta) * radii[0];
      const ly = Math.sin(theta) * radii[1];
      const x = center[0] + lx * cosA - ly * sinA + dx;
      const y = center[1] + lx * sinA + ly * cosA + dy;
      pts.push(x, y, 0.5);
    }
    return { width: width > 0 ? width : 1.6, pts };
  }

  return null;
}

/**
 * Maps a GoodNotes RGB color (each channel 0..1) to the nearest semantic Math Playground color.
 * Very dark / very light neutrals map to `'ink'` so handwriting adapts across Night and Paper themes.
 */
export function mapGoodNotesRgbaToColor(r: number, g: number, b: number): Color {
  const cr = clamp(Number.isFinite(r) ? r : 0, 0, 1);
  const cg = clamp(Number.isFinite(g) ? g : 0, 0, 1);
  const cb = clamp(Number.isFinite(b) ? b : 0, 0, 1);

  const max = Math.max(cr, cg, cb);
  const min = Math.min(cr, cg, cb);
  const d = max - min;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));

  if (s < 0.16 || l < 0.14 || l > 0.9) {
    return l < 0.28 || l > 0.85 ? 'ink' : 'gray';
  }

  let h = 0;
  if (max === cr) {
    h = ((cg - cb) / d + (cg < cb ? 6 : 0)) * 60;
  } else if (max === cg) {
    h = ((cb - cr) / d + 2) * 60;
  } else {
    h = ((cr - cg) / d + 4) * 60;
  }

  if (h < 16 || h >= 342) return 'red';
  if (h < 44) return 'orange';
  if (h < 72) return 'yellow';
  if (h < 156) return 'green';
  if (h < 194) return 'teal';
  if (h < 252) return 'blue';
  if (h < 306) return 'purple';
  return 'pink';
}

export function parseGoodNotesNote(
  bytes: Uint8Array,
  maxStrokes = MAX_IMPORT_STROKES
): { strokes: DecodedGoodNotesStroke[]; truncated: boolean } {
  const strokes: DecodedGoodNotesStroke[] = [];
  let truncated = false;

  for (const record of iterateLengthDelimited(bytes)) {
    if (strokes.length >= maxStrokes) {
      truncated = true;
      break;
    }
    const top = parseProtoFields(record);
    if (!top) continue;
    const f7 = top.find((x) => x.fn === 7 && x.wt === 2);
    if (!f7 || f7.wt !== 2) continue;

    const strokeFields = parseProtoFields(f7.raw);
    if (!strokeFields) continue;

    // Skip deleted / tombstoned strokes.
    const tombstone = strokeFields.find((x) => x.fn === 14 && x.wt === 0);
    if (tombstone && tombstone.wt === 0 && tombstone.val !== 0n) continue;

    // Translation offset (f7.f6)
    let dx = 0;
    let dy = 0;
    const offsetF = strokeFields.find((x) => x.fn === 6 && x.wt === 2);
    if (offsetF && offsetF.wt === 2 && offsetF.raw.byteLength > 0) {
      const offFields = parseProtoFields(offsetF.raw);
      if (offFields) {
        dx = getFloatField(offFields, 1, 0);
        dy = getFloatField(offFields, 2, 0);
      }
    }

    // RGBA color (f7.f4)
    let r = 0;
    let g = 0;
    let b = 0;
    let a = 1;
    const colorF = strokeFields.find((x) => x.fn === 4 && x.wt === 2);
    if (colorF && colorF.wt === 2 && colorF.raw.byteLength > 0) {
      const cFields = parseProtoFields(colorF.raw);
      if (cFields) {
        r = getFloatField(cFields, 1, 0);
        g = getFloatField(cFields, 2, 0);
        b = getFloatField(cFields, 3, 0);
        a = getFloatField(cFields, 4, 1);
      }
    }
    const color = mapGoodNotesRgbaToColor(r, g, b);
    const pen: 'pen' | 'marker' = a < 0.85 ? 'marker' : 'pen';

    // Prefer snapped shape geometry (f7.f9) when present.
    const shapeF = strokeFields.find((x) => x.fn === 9 && x.wt === 2);
    if (shapeF && shapeF.wt === 2 && shapeF.raw.byteLength > 0) {
      const snapped = decodeSnappedShape(shapeF.raw, dx, dy);
      if (snapped && snapped.pts.length >= 3) {
        const size = pen === 'marker' ? clamp(snapped.width * 1.4, 8, 60) : clamp(snapped.width * 1.15, 1.5, 48);
        strokes.push({ pts: snapped.pts, color, size, pen });
      }
      continue;
    }

    // Otherwise decode Apple LZ4 + TPL ink payload (f7.f2).
    const payloadF = strokeFields.find((x) => x.fn === 2 && x.wt === 2);
    if (!payloadF || payloadF.wt !== 2 || payloadF.raw.byteLength === 0) continue;

    let dec: Uint8Array;
    try {
      dec = decodeAppleLz4(payloadF.raw);
    } catch {
      continue;
    }
    const tpl = decodeStrokeTpl(dec);
    if (!tpl) continue;
    const size = pen === 'marker' ? clamp(tpl.width * 1.4, 8, 60) : clamp(tpl.width * 1.15, 1.5, 48);

    for (const sub of tpl.subpaths) {
      if (sub.length < 3) continue;
      if (strokes.length >= maxStrokes) {
        truncated = true;
        break;
      }
      const shifted = new Array<number>(sub.length);
      let valid = true;
      for (let i = 0; i < sub.length; i += 3) {
        const x = sub[i] + dx;
        const y = sub[i + 1] + dy;
        const p = sub[i + 2];
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(p)) {
          valid = false;
          break;
        }
        shifted[i] = x;
        shifted[i + 1] = y;
        shifted[i + 2] = p;
      }
      if (valid) strokes.push({ pts: shifted, color, size, pen });
    }
  }

  return { strokes, truncated };
}

function strokeBounds(pts: readonly number[]): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < pts.length; i += 3) {
    const x = pts[i];
    const y = pts[i + 1];
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { x0, y0, x1, y1 };
}

function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  const idx = clamp(Math.floor(q * (sorted.length - 1)), 0, sorted.length - 1);
  return sorted[idx];
}

function filterOutliersAndNormalize(
  name: string,
  rawStrokes: DecodedGoodNotesStroke[]
): GoodNotesVectorPage | null {
  if (rawStrokes.length === 0) return null;

  const boxes = rawStrokes.map((s) => strokeBounds(s.pts));
  let kept: { stroke: DecodedGoodNotesStroke; box: { x0: number; y0: number; x1: number; y1: number } }[] =
    rawStrokes.map((stroke, i) => ({ stroke, box: boxes[i] }));

  // Drop isolated coordinate artifacts (e.g. negative-coord rotated copies on +250k GoodNotes whiteboards).
  if (kept.length >= 20) {
    const cxs = kept.map((k) => (k.box.x0 + k.box.x1) / 2).sort((a, b) => a - b);
    const cys = kept.map((k) => (k.box.y0 + k.box.y1) / 2).sort((a, b) => a - b);
    const medX = quantile(cxs, 0.5);
    const medY = quantile(cys, 0.5);
    const iqrX = Math.max(1000, quantile(cxs, 0.75) - quantile(cxs, 0.25));
    const iqrY = Math.max(1000, quantile(cys, 0.75) - quantile(cys, 0.25));
    const limitX = Math.max(50_000, iqrX * 10);
    const limitY = Math.max(50_000, iqrY * 10);

    const filtered = kept.filter(({ box }) => {
      const cx = (box.x0 + box.x1) / 2;
      const cy = (box.y0 + box.y1) / 2;
      return Math.abs(cx - medX) <= limitX && Math.abs(cy - medY) <= limitY;
    });
    if (filtered.length > 0) kept = filtered;
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { box } of kept) {
    if (box.x0 < minX) minX = box.x0;
    if (box.y0 < minY) minY = box.y0;
    if (box.x1 > maxX) maxX = box.x1;
    if (box.y1 > maxY) maxY = box.y1;
  }

  const w = Math.max(1, maxX - minX);
  const h = Math.max(1, maxY - minY);

  const strokes: DecodedGoodNotesStroke[] = kept.map(({ stroke }) => {
    const pts = new Array<number>(stroke.pts.length);
    for (let i = 0; i < stroke.pts.length; i += 3) {
      pts[i] = stroke.pts[i] - minX;
      pts[i + 1] = stroke.pts[i + 1] - minY;
      pts[i + 2] = stroke.pts[i + 2];
    }
    return { pts, color: stroke.color, size: stroke.size, pen: stroke.pen };
  });

  // Compute readable initial camera focus box.
  let focus: { x: number; y: number; w: number; h: number };
  if (w <= 2400 && h <= 1800) {
    focus = { x: 0, y: 0, w, h };
  } else {
    const normBoxes = kept.map(({ box }) => ({
      x0: box.x0 - minX,
      y0: box.y0 - minY,
      x1: box.x1 - minX,
      y1: box.y1 - minY
    }));
    const leftBand = normBoxes.filter((b) => b.x0 <= 2200).sort((a, b) => a.y0 - b.y0);
    const minTopY = leftBand.length > 0 ? leftBand[0].y0 : 0;
    const region = normBoxes.filter(
      (b) => b.x0 <= 1800 && b.y0 >= minTopY && b.y0 <= minTopY + 1200
    );
    if (region.length > 0) {
      let fx0 = Infinity;
      let fy0 = Infinity;
      let fx1 = -Infinity;
      let fy1 = -Infinity;
      for (const b of region) {
        if (b.x0 < fx0) fx0 = b.x0;
        if (b.y0 < fy0) fy0 = b.y0;
        if (b.x1 > fx1) fx1 = b.x1;
        if (b.y1 > fy1) fy1 = b.y1;
      }
      const pad = 80;
      const x = Math.max(0, fx0 - pad);
      const y = Math.max(0, fy0 - pad);
      const fw = Math.min(w - x, Math.max(1200, fx1 - fx0 + pad * 2));
      const fh = Math.min(h - y, Math.max(800, fy1 - fy0 + pad * 2));
      focus = { x, y, w: Math.max(1, fw), h: Math.max(1, fh) };
    } else {
      focus = { x: 0, y: 0, w: Math.min(w, 1600), h: Math.min(h, 1000) };
    }
  }

  return { name, w, h, strokes, focus };
}

function resolveNoteOrder(entries: Record<string, Uint8Array>): string[] {
  const ordered: string[] = [];
  const seen = new Set<string>();
  const indexBytes = entries['index.notes.pb'];
  if (indexBytes && indexBytes.byteLength > 0) {
    for (const rec of iterateLengthDelimited(indexBytes)) {
      const fields = parseProtoFields(rec);
      if (!fields) continue;
      const pathF = fields.find((x) => x.fn === 2 && x.wt === 2);
      if (!pathF || pathF.wt !== 2) continue;
      const path = utf8.decode(pathF.raw).trim();
      if (path && entries[path] && entries[path].byteLength > 0 && !seen.has(path)) {
        seen.add(path);
        ordered.push(path);
      }
    }
  }
  const rest = Object.keys(entries)
    .filter((k) => /^notes\/.+/i.test(k) && entries[k].byteLength > 0 && !seen.has(k))
    .sort((a, b) => a.localeCompare(b));
  return [...ordered, ...rest];
}

export function extractGoodNotesVectorPages(
  entries: Record<string, Uint8Array>,
  maxStrokes = MAX_IMPORT_STROKES
): { vectorPages: GoodNotesVectorPage[]; truncated: boolean } {
  const notePaths = resolveNoteOrder(entries);
  const vectorPages: GoodNotesVectorPage[] = [];
  let remaining = maxStrokes;
  let truncated = false;

  for (const path of notePaths) {
    if (remaining <= 0) {
      truncated = true;
      break;
    }
    const data = entries[path];
    if (!data || data.byteLength === 0) continue;
    const parsed = parseGoodNotesNote(data, remaining);
    remaining -= parsed.strokes.length;
    if (parsed.truncated) truncated = true;
    const page = filterOutliersAndNormalize(path, parsed.strokes);
    if (page) vectorPages.push(page);
  }

  return { vectorPages, truncated };
}

/**
 * Converts normalized GoodNotes strokes into Math Playground `ink` object drafts
 * placed at `(offsetX, offsetY)` with uniform `scale`.
 */
export function strokesToInkDrafts(
  strokes: readonly DecodedGoodNotesStroke[],
  offsetX = 0,
  offsetY = 0,
  scale = 1
): Draft[] {
  const drafts: Draft[] = [];
  for (const s of strokes) {
    if (s.pts.length < 3 || s.pts.length % 3 !== 0) continue;
    const box = strokeBounds(s.pts);
    if (
      !Number.isFinite(box.x0) ||
      !Number.isFinite(box.y0) ||
      !Number.isFinite(box.x1) ||
      !Number.isFinite(box.y1)
    ) {
      continue;
    }
    const w = round2(Math.max(0, (box.x1 - box.x0) * scale));
    const h = round2(Math.max(0, (box.y1 - box.y0) * scale));
    const x = round2(offsetX + box.x0 * scale);
    const y = round2(offsetY + box.y0 * scale);
    const size = round2(clamp(s.size * scale, 0.5, 2000));
    if (w > 1e6 || h > 1e6 || Math.abs(x) > 1e8 || Math.abs(y) > 1e8) continue;

    const pts = new Array<number>(s.pts.length);
    for (let i = 0; i < s.pts.length; i += 3) {
      pts[i] = round2((s.pts[i] - box.x0) * scale);
      pts[i + 1] = round2((s.pts[i + 1] - box.y0) * scale);
      pts[i + 2] = round2(clamp(s.pts[i + 2], 0.05, 1));
    }

    drafts.push({
      type: 'ink',
      x,
      y,
      w,
      h,
      of: [w, h],
      pts,
      color: s.color,
      size,
      pen: s.pen
    });
  }
  return drafts;
}

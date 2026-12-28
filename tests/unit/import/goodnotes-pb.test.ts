import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { readObject } from '../../../src/lib/board/validate';
import {
  decodeAppleLz4,
  extractGoodNotesVectorPages,
  mapGoodNotesRgbaToColor,
  MAX_STROKE_UNPACKED_BYTES,
  parseGoodNotesNote,
  strokesToInkDrafts
} from '../../../src/lib/import/goodnotes-pb';

// --- Minimal protobuf / bv4- / TPL encoders for unit tests ---

function encVarint(n: number | bigint): number[] {
  let v = BigInt(n);
  const out: number[] = [];
  while (v >= 0x80n) {
    out.push(Number((v & 0x7fn) | 0x80n));
    v >>= 7n;
  }
  out.push(Number(v));
  return out;
}

function encTag(fn: number, wt: number): number[] {
  return encVarint((fn << 3) | wt);
}

function encBytes(fn: number, data: Uint8Array | number[]): Uint8Array {
  const body = data instanceof Uint8Array ? data : Uint8Array.from(data);
  return Uint8Array.from([...encTag(fn, 2), ...encVarint(body.byteLength), ...body]);
}

function encStr(fn: number, s: string): Uint8Array {
  return encBytes(fn, new TextEncoder().encode(s));
}

function encF32(fn: number, val: number): Uint8Array {
  const buf = new Uint8Array(4);
  new DataView(buf.buffer).setFloat32(0, val, true);
  return Uint8Array.from([...encTag(fn, 5), ...buf]);
}

function encVarintField(fn: number, val: number | bigint): Uint8Array {
  return Uint8Array.from([...encTag(fn, 0), ...encVarint(val)]);
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((s, p) => s + p.byteLength, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.byteLength;
  }
  return out;
}

function wrapLengthDelimited(...records: Uint8Array[]): Uint8Array {
  return concatBytes(...records.map((r) => concatBytes(Uint8Array.from(encVarint(r.byteLength)), r)));
}

function wrapBv4Raw(payload: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + payload.byteLength + 4);
  out.set([0x62, 0x76, 0x34, 0x2d], 0); // bv4-
  new DataView(out.buffer).setUint32(4, payload.byteLength, true);
  out.set(payload, 8);
  out.set([0x62, 0x76, 0x34, 0x24], 8 + payload.byteLength); // bv4$
  return out;
}

function buildTplHeader(fmt: string, bodyLen: number): Uint8Array {
  const fmtBytes = new TextEncoder().encode(fmt + '\0');
  const total = 8 + fmtBytes.byteLength + bodyLen;
  const hdr = new Uint8Array(8 + fmtBytes.byteLength);
  hdr.set([0x74, 0x70, 0x6c, 0x00], 0); // tpl\0
  new DataView(hdr.buffer).setUint32(4, total, true);
  hdr.set(fmtBytes, 8);
  return hdr;
}

function buildFlatTpl(
  width: number,
  cmds: number[],
  moves: [number, number][],
  quads: [number, number, number, number][]
): Uint8Array {
  const fmt = 'vuA(v)A(S(uu))A(S(uuuu))vA(f)';
  const bodySize = 2 + 4 + 4 + cmds.length * 2 + 4 + moves.length * 8 + 4 + quads.length * 16 + 2 + 4;
  const body = new Uint8Array(bodySize);
  const dv = new DataView(body.buffer);
  let p = 0;
  dv.setUint16(p, 2, true); p += 2;
  dv.setFloat32(p, width, true); p += 4;
  dv.setUint32(p, cmds.length, true); p += 4;
  for (const c of cmds) { dv.setUint16(p, c, true); p += 2; }
  dv.setUint32(p, moves.length, true); p += 4;
  for (const [x, y] of moves) { dv.setFloat32(p, x, true); dv.setFloat32(p + 4, y, true); p += 8; }
  dv.setUint32(p, quads.length, true); p += 4;
  for (const [cx, cy, x, y] of quads) {
    dv.setFloat32(p, cx, true); dv.setFloat32(p + 4, cy, true);
    dv.setFloat32(p + 8, x, true); dv.setFloat32(p + 12, y, true);
    p += 16;
  }
  dv.setUint16(p, 1, true); p += 2;
  dv.setUint32(p, 0, true);
  return concatBytes(buildTplHeader(fmt, bodySize), body);
}

function buildPressureTpl(
  width: number,
  cmds: number[],
  a2: number[],
  a3: number[]
): Uint8Array {
  const fmt = 'vuA(v)A(u)A(u)A(v)A(v)A(u)A(u)A(u)A(u)A(v)';
  const bodySize = 2 + 4 + 4 + cmds.length * 2 + 4 + a2.length * 4 + 4 + a3.length * 4 + 7 * 4;
  const body = new Uint8Array(bodySize);
  const dv = new DataView(body.buffer);
  let p = 0;
  dv.setUint16(p, 2, true); p += 2;
  dv.setFloat32(p, width, true); p += 4;
  dv.setUint32(p, cmds.length, true); p += 4;
  for (const c of cmds) { dv.setUint16(p, c, true); p += 2; }
  dv.setUint32(p, a2.length, true); p += 4;
  for (const v of a2) { dv.setFloat32(p, v, true); p += 4; }
  dv.setUint32(p, a3.length, true); p += 4;
  for (const v of a3) { dv.setFloat32(p, v, true); p += 4; }
  // remaining 7 empty arrays (u32 count = 0)
  return concatBytes(buildTplHeader(fmt, bodySize), body);
}

function encColor(r: number, g: number, b: number, a = 1): Uint8Array {
  return concatBytes(encF32(1, r), encF32(2, g), encF32(3, b), encF32(4, a));
}

function encPoint(x: number, y: number): Uint8Array {
  return concatBytes(encF32(1, x), encF32(2, y));
}

function encStrokeRecord(opts: {
  id: string;
  payload?: Uint8Array;
  color?: [number, number, number, number];
  offset?: [number, number];
  shape?: Uint8Array;
  deleted?: boolean;
}): Uint8Array {
  const parts: Uint8Array[] = [encStr(1, opts.id)];
  if (opts.payload) parts.push(encBytes(2, opts.payload));
  if (opts.color) parts.push(encBytes(4, encColor(...opts.color)));
  if (opts.offset) parts.push(encBytes(6, encPoint(...opts.offset)));
  if (opts.shape) parts.push(encBytes(9, opts.shape));
  if (opts.deleted) parts.push(encVarintField(14, 1));
  return encBytes(7, concatBytes(...parts));
}

describe('goodnotes-pb vector decoder', () => {
  it('decodes bv41 compressed streams including overlapping RLE matches', () => {
    // Literal "AB" (token 0x20 | 0x0f = 0x2f, extra matchLen 2 -> 4+15+2 = 21 bytes? Wait: simple 4+3=7)
    // Emit "AB" then match offset=2 length=6 (token = (2<<4)|(6-4) = 0x22) -> "ABABABAB"
    const block = Uint8Array.from([0x22, 0x41, 0x42, 0x02, 0x00]);
    const stream = new Uint8Array(12 + block.byteLength + 4);
    const dv = new DataView(stream.buffer);
    stream.set([0x62, 0x76, 0x34, 0x31], 0); // bv41
    dv.setUint32(4, 8, true);
    dv.setUint32(8, block.byteLength, true);
    stream.set(block, 12);
    stream.set([0x62, 0x76, 0x34, 0x24], 12 + block.byteLength); // bv4$

    const decoded = decodeAppleLz4(stream);
    expect(new TextDecoder().decode(decoded)).toBe('ABABABAB');
  });

  it('decodes bv4- raw streams and rejects oversized block headers', () => {
    const raw = new TextEncoder().encode('hello world');
    expect(new TextDecoder().decode(decodeAppleLz4(wrapBv4Raw(raw)))).toBe('hello world');

    const bad = new Uint8Array(12);
    bad.set([0x62, 0x76, 0x34, 0x31], 0);
    new DataView(bad.buffer).setUint32(4, MAX_STROKE_UNPACKED_BYTES + 1, true);
    new DataView(bad.buffer).setUint32(8, 0, true);
    expect(() => decodeAppleLz4(bad)).toThrow(/size limit/i);
  });

  it('maps GoodNotes RGBA colors across the 10-color palette', () => {
    expect(mapGoodNotesRgbaToColor(0.11, 0.1, 0.1)).toBe('ink');
    expect(mapGoodNotesRgbaToColor(0.95, 0.95, 0.95)).toBe('ink');
    expect(mapGoodNotesRgbaToColor(0.5, 0.5, 0.5)).toBe('gray');
    expect(mapGoodNotesRgbaToColor(0.61, 0.14, 0.13)).toBe('red');
    expect(mapGoodNotesRgbaToColor(0.95, 0.25, 0.25)).toBe('red');
    expect(mapGoodNotesRgbaToColor(0.57, 0.36, 0.0)).toBe('orange');
    expect(mapGoodNotesRgbaToColor(0.97, 0.79, 0.11)).toBe('yellow');
    expect(mapGoodNotesRgbaToColor(0.3, 0.78, 0.31)).toBe('green');
    expect(mapGoodNotesRgbaToColor(0.1, 0.75, 0.72)).toBe('teal');
    expect(mapGoodNotesRgbaToColor(0.19, 0.36, 0.69)).toBe('blue');
    expect(mapGoodNotesRgbaToColor(0.39, 0.0, 0.65)).toBe('purple');
    expect(mapGoodNotesRgbaToColor(0.93, 0.42, 0.69)).toBe('pink');
  });

  it('parses FMT_FLAT multi-subpath strokes, offsets, markers, and skips tombstones', () => {
    const flat = buildFlatTpl(
      2.0,
      [0, 1, 0, 1],
      [
        [10, 20],
        [50, 60]
      ],
      [
        [20, 10, 30, 20],
        [60, 50, 70, 60]
      ]
    );
    const note = wrapLengthDelimited(
      encStrokeRecord({
        id: 'stroke-1',
        payload: wrapBv4Raw(flat),
        color: [0.1, 0.1, 0.1, 0.5], // semi-transparent marker
        offset: [100, 200]
      }),
      encStrokeRecord({
        id: 'stroke-deleted',
        payload: wrapBv4Raw(flat),
        deleted: true
      })
    );

    const parsed = parseGoodNotesNote(note);
    expect(parsed.truncated).toBe(false);
    expect(parsed.strokes).toHaveLength(2);
    expect(parsed.strokes[0].pen).toBe('marker');
    expect(parsed.strokes[0].color).toBe('ink');
    expect(parsed.strokes[0].pts[0]).toBeCloseTo(110);
    expect(parsed.strokes[0].pts[1]).toBeCloseTo(220);
    expect(parsed.strokes[1].pts[0]).toBeCloseTo(150);
    expect(parsed.strokes[1].pts[1]).toBeCloseTo(260);
  });

  it('parses FMT_PRESSURE strokes with command codes 0, 1, 2, 3', () => {
    const pressure = buildPressureTpl(
      -1, // default brush width
      [0, 1, 2, 3],
      [10, 10, 20, 20, 0.8],
      [15, 5, 20, 10, 25, 10, 35, 25, 0.6, 0.4]
    );
    const note = wrapLengthDelimited(
      encStrokeRecord({
        id: 'p-stroke',
        payload: wrapBv4Raw(pressure),
        color: [0.19, 0.36, 0.69, 1]
      })
    );

    const parsed = parseGoodNotesNote(note);
    expect(parsed.strokes).toHaveLength(2);
    expect(parsed.strokes[0].color).toBe('blue');
    expect(parsed.strokes[0].size).toBeGreaterThan(1.5);
    expect(parsed.strokes[1].pts[2]).toBeCloseTo(0.8);
    expect(parsed.strokes[1].pts[parsed.strokes[1].pts.length - 1]).toBeCloseTo(0.4);
  });

  it('decodes f9 snapped polyline, quadratic arc, and rotated ellipse shapes', () => {
    const polyShape = concatBytes(
      encBytes(1, concatBytes(encBytes(1, encPoint(0, 0)), encBytes(1, encPoint(100, 0)))),
      encF32(15, 2.5)
    );
    const arcShape = concatBytes(
      encBytes(
        2,
        concatBytes(encBytes(1, encPoint(0, 0)), encBytes(2, encPoint(25, 50)), encBytes(3, encPoint(50, 0)))
      ),
      encF32(15, 2.0)
    );
    const ellipseShape = concatBytes(
      encBytes(4, concatBytes(encBytes(1, encPoint(50, 50)), encBytes(2, encPoint(30, 15)), encF32(3, 0.5))),
      encF32(15, 1.8)
    );

    const note = wrapLengthDelimited(
      encStrokeRecord({ id: 'poly', shape: polyShape, offset: [10, 20] }),
      encStrokeRecord({ id: 'arc', shape: arcShape }),
      encStrokeRecord({ id: 'ell', shape: ellipseShape })
    );

    const parsed = parseGoodNotesNote(note);
    expect(parsed.strokes).toHaveLength(3);
    // Polyline subdivided for uniform pen width
    expect(parsed.strokes[0].pts.length / 3).toBeGreaterThan(4);
    expect(parsed.strokes[0].pts[0]).toBeCloseTo(10);
    expect(parsed.strokes[0].pts[1]).toBeCloseTo(20);
    // Quadratic arc sampled to 17 points
    expect(parsed.strokes[1].pts.length / 3).toBe(17);
    // Ellipse sampled to 41 points (closed loop)
    expect(parsed.strokes[2].pts.length / 3).toBe(41);
  });

  it('orders pages via index.notes.pb, filters extreme outliers, computes focus, and emits valid ink drafts', () => {
    const makeNote = (baseX: number, baseY: number, includeOutlier: boolean) => {
      const recs: Uint8Array[] = [];
      for (let i = 0; i < 22; i++) {
        const flat = buildFlatTpl(1.5, [0, 1], [[baseX + i * 20, baseY + i * 10]], [[baseX + i * 20 + 8, baseY + i * 10 + 2, baseX + i * 20 + 16, baseY + i * 10 + 8]]);
        recs.push(encStrokeRecord({ id: `s-${i}`, payload: wrapBv4Raw(flat), color: [0.1, 0.1, 0.1, 1] }));
      }
      if (includeOutlier) {
        const far = buildFlatTpl(1.5, [0, 1], [[-250000, -240000]], [[-249990, -240000, -249980, -239990]]);
        recs.push(encStrokeRecord({ id: 'outlier', payload: wrapBv4Raw(far), color: [0.9, 0.1, 0.1, 1] }));
      }
      return wrapLengthDelimited(...recs);
    };

    const index = wrapLengthDelimited(
      concatBytes(encStr(1, 'B'), encStr(2, 'notes/page-b')),
      concatBytes(encStr(1, 'A'), encStr(2, 'notes/page-a'))
    );
    const archive = zipSync({
      'index.notes.pb': index,
      'notes/page-a': makeNote(100, 100, false),
      'notes/page-b': makeNote(250_000, 240_000, true)
    });
    expect(archive.byteLength).toBeGreaterThan(0);

    const { vectorPages } = extractGoodNotesVectorPages({
      'index.notes.pb': index,
      'notes/page-a': makeNote(100, 100, false),
      'notes/page-b': makeNote(250_000, 240_000, true)
    });
    expect(vectorPages.map((p) => p.name)).toEqual(['notes/page-b', 'notes/page-a']);
    // Outlier dropped so page width is compact (~436), not ~500,000
    expect(vectorPages[0].strokes).toHaveLength(22);
    expect(vectorPages[0].w).toBeLessThan(1000);
    expect(vectorPages[0].focus.w).toBeCloseTo(vectorPages[0].w);

    const drafts = strokesToInkDrafts(vectorPages[0].strokes, 50, 60, 1);
    expect(drafts).toHaveLength(22);
    for (let i = 0; i < drafts.length; i++) {
      const obj = readObject({ ...drafts[i], id: `gn_${i}`, idea: null, born: 1 });
      expect(obj).not.toBeNull();
      expect(obj?.type).toBe('ink');
    }
  });
});

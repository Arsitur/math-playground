import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  extractGoodNotesMedia,
  isGoodNotesFile,
  isGoodNotesOrPdfFile,
  isPdfFile,
  layoutImportedPages,
  MAX_ZIP_ENTRIES
} from '../../../src/lib/import/goodnotes';

const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a]);
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

describe('goodnotes import helpers', () => {
  it('detects .goodnotes and .pdf files accurately', () => {
    expect(isGoodNotesFile({ name: 'Calculus_Lecture.goodnotes' })).toBe(true);
    expect(isGoodNotesFile({ name: 'Notes.GOODNOTES' })).toBe(true);
    expect(isGoodNotesFile({ name: 'Notes.board.json' })).toBe(false);

    expect(isPdfFile({ name: 'whiteboard.pdf', type: '' })).toBe(true);
    expect(isPdfFile({ name: 'export', type: 'application/pdf' })).toBe(true);
    expect(isPdfFile({ name: 'sketch.png', type: 'image/png' })).toBe(false);

    expect(isGoodNotesOrPdfFile({ name: 'a.goodnotes' })).toBe(true);
    expect(isGoodNotesOrPdfFile({ name: 'b.pdf' })).toBe(true);
    expect(isGoodNotesOrPdfFile({ name: 'c.svg', type: 'image/svg+xml' })).toBe(false);
  });

  it('extracts extensionless UUID PDFs and images by magic bytes', () => {
    const archive = zipSync({
      'attachments/9f2a1d3e-4412-4b01-9a10': PDF_BYTES,
      'attachments/11223344-5566-7788-99aa': PNG_BYTES,
      'media/photo.bin': JPEG_BYTES,
      'thumbnail.jpg': JPEG_BYTES,
      'notes/page-1.pb': new Uint8Array([1, 2, 3])
    });

    const media = extractGoodNotesMedia(archive);
    expect(media.pdfs).toHaveLength(1);
    expect(media.pdfs[0].name).toBe('attachments/9f2a1d3e-4412-4b01-9a10');
    expect(media.images.map((i) => i.mime).sort()).toEqual(['image/jpeg', 'image/png']);
    expect(media.thumbnails).toHaveLength(1);
    expect(media.hasProprietaryStrokes).toBe(true);
  });

  it('flags proprietary-stroke-only archives with no embedded PDF/images', () => {
    const archive = zipSync({
      'index.notes.pb': new Uint8Array([0x08, 0x01]),
      'strokes/sheet-0.pb': new Uint8Array([0x10, 0x20])
    });
    const media = extractGoodNotesMedia(archive);
    expect(media.pdfs).toHaveLength(0);
    expect(media.images).toHaveLength(0);
    expect(media.thumbnails).toHaveLength(0);
    expect(media.vectorPages).toHaveLength(0);
    expect(media.hasProprietaryStrokes).toBe(true);
  });

  it('extracts native vector pages from GoodNotes notes/ protobuf streams alongside blank thumbnails', () => {
    const encVarint = (n: number): number[] => {
      const out: number[] = [];
      let v = n;
      while (v >= 0x80) {
        out.push((v & 0x7f) | 0x80);
        v >>>= 7;
      }
      out.push(v);
      return out;
    };
    const fmt = new TextEncoder().encode('vuA(v)A(S(uu))A(S(uuuu))vA(f)\0');
    const body = new Uint8Array(2 + 4 + 4 + 4 + 4 + 8 + 4 + 16 + 2 + 4);
    const bdv = new DataView(body.buffer);
    let p = 0;
    bdv.setUint16(p, 2, true); p += 2;
    bdv.setFloat32(p, 1.5, true); p += 4;
    bdv.setUint32(p, 2, true); p += 4;
    bdv.setUint16(p, 0, true); p += 2;
    bdv.setUint16(p, 1, true); p += 2;
    bdv.setUint32(p, 1, true); p += 4;
    bdv.setFloat32(p, 10, true); p += 4;
    bdv.setFloat32(p, 20, true); p += 4;
    bdv.setUint32(p, 1, true); p += 4;
    bdv.setFloat32(p, 15, true); p += 4;
    bdv.setFloat32(p, 25, true); p += 4;
    bdv.setFloat32(p, 30, true); p += 4;
    bdv.setFloat32(p, 40, true); p += 4;
    bdv.setUint16(p, 1, true); p += 2;
    bdv.setUint32(p, 0, true);
    const tpl = new Uint8Array(8 + fmt.length + body.length);
    tpl.set([0x74, 0x70, 0x6c, 0x00], 0);
    new DataView(tpl.buffer).setUint32(4, tpl.length, true);
    tpl.set(fmt, 8);
    tpl.set(body, 8 + fmt.length);
    const bv4 = new Uint8Array(8 + tpl.length + 4);
    bv4.set([0x62, 0x76, 0x34, 0x2d], 0);
    new DataView(bv4.buffer).setUint32(4, tpl.length, true);
    bv4.set(tpl, 8);
    bv4.set([0x62, 0x76, 0x34, 0x24], 8 + tpl.length);
    const f7 = Uint8Array.from([
      (1 << 3) | 2, 2, 0x73, 0x31,
      (2 << 3) | 2, ...encVarint(bv4.length), ...bv4
    ]);
    const rec = Uint8Array.from([(7 << 3) | 2, ...encVarint(f7.length), ...f7]);
    const note = Uint8Array.from([...encVarint(rec.length), ...rec]);
    const archive = zipSync({
      'thumbnail.jpg': JPEG_BYTES,
      'notes/0001-UUID': note
    });
    const media = extractGoodNotesMedia(archive);
    expect(media.pdfs).toHaveLength(0);
    expect(media.vectorPages).toHaveLength(1);
    expect(media.vectorPages[0].strokes).toHaveLength(1);
  });

  it('rejects non-ZIP data and archives exceeding entry count limit', () => {
    expect(() => extractGoodNotesMedia(new TextEncoder().encode('not a zip'))).toThrow(
      /not a valid archive/i
    );

    const files: Record<string, Uint8Array> = {};
    for (let i = 0; i <= MAX_ZIP_ENTRIES; i++) {
      files[`f${i}.txt`] = new Uint8Array([65]);
    }
    const bomb = zipSync(files);
    expect(() => extractGoodNotesMedia(bomb)).toThrow(/too many files/i);
  });

  it('lays out landscape and portrait pages cleanly without overlap', () => {
    const single = layoutImportedPages([{ w: 2000, h: 1000 }], { x: 100, y: 200 });
    expect(single).toHaveLength(1);
    expect(single[0].w).toBe(1400);
    expect(single[0].h).toBe(700);
    expect(single[0].x).toBe(100 - 700);
    expect(single[0].y).toBe(200 - 350);

    const stack = layoutImportedPages(
      [
        { w: 1200, h: 1600 },
        { w: 1200, h: 1600 }
      ],
      { x: 0, y: 0 }
    );
    expect(stack[0].w).toBe(860);
    expect(stack[1].y).toBeGreaterThan(stack[0].y + stack[0].h);

    const grid = layoutImportedPages(
      Array.from({ length: 10 }, () => ({ w: 800, h: 1000 })),
      { x: 0, y: 0 }
    );
    expect(grid).toHaveLength(10);
    expect(grid[0].x).toBeLessThan(grid[1].x);
    expect(grid[2].y).toBeGreaterThan(grid[0].y + grid[0].h);
  });
});

import { unzipSync } from 'fflate';
import { board, newBoard } from '../board/current.svelte';
import { centreOf } from '../board/geometry';
import { keepPicture, LONGEST } from '../board/pictures';
import type { Draft } from '../board/store.svelte';
import type { Box, Point } from '../board/types';
import { toast } from '../ui/toasts.svelte';
import {
  extractGoodNotesVectorPages,
  strokesToInkDrafts,
  type GoodNotesVectorPage
} from './goodnotes-pb';

export const MAX_IMPORT_BYTES = 100 * 1024 * 1024;
export const MAX_UNZIPPED_BYTES = 250 * 1024 * 1024;
export const MAX_ZIP_ENTRIES = 1000;
export const MAX_IMPORT_PAGES = 50;

export const GOODNOTES_PROPRIETARY_GUIDANCE =
  'This .goodnotes file uses proprietary GoodNotes stroke data without an embedded PDF. In GoodNotes, tap Share → Export as PDF and drop the PDF here for full handwriting resolution.';

export function isGoodNotesFile(file: { name?: string }): boolean {
  return Boolean(file.name && /\.goodnotes$/i.test(file.name));
}

export function isPdfFile(file: { name?: string; type?: string }): boolean {
  return file.type === 'application/pdf' || Boolean(file.name && /\.pdf$/i.test(file.name));
}

export function isGoodNotesOrPdfFile(file: { name?: string; type?: string }): boolean {
  return isGoodNotesFile(file) || isPdfFile(file);
}

export interface ExtractedMedia {
  pdfs: Array<{ name: string; bytes: Uint8Array }>;
  images: Array<{ name: string; mime: string; bytes: Uint8Array }>;
  thumbnails: Array<{ name: string; mime: string; bytes: Uint8Array }>;
  vectorPages: GoodNotesVectorPage[];
  vectorTruncated: boolean;
  hasProprietaryStrokes: boolean;
}

function hasPrefix(bytes: Uint8Array, prefix: readonly number[]): boolean {
  if (bytes.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (bytes[i] !== prefix[i]) return false;
  }
  return true;
}

function sniffMime(bytes: Uint8Array): string | null {
  // %PDF-
  if (hasPrefix(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf';
  // PNG signature
  if (hasPrefix(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  // JPEG SOI
  if (hasPrefix(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  // GIF87a / GIF89a
  if (hasPrefix(bytes, [0x47, 0x49, 0x46, 0x38])) return 'image/gif';
  // RIFF....WEBP
  if (
    bytes.length >= 12 &&
    hasPrefix(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

const isThumbnailPath = (name: string): boolean =>
  /(?:^|\/)(?:thumbnail|preview)(?:[-_.]|\b)/i.test(name);

const isZipHeader = (bytes: Uint8Array): boolean =>
  hasPrefix(bytes, [0x50, 0x4b, 0x03, 0x04]) || hasPrefix(bytes, [0x50, 0x4b, 0x05, 0x06]);

/**
 * Unpacks a `.goodnotes` ZIP archive and classifies embedded PDFs and images by magic bytes
 * (GoodNotes often stores attachments under extensionless UUID paths). Enforces entry count and
 * total unpacked byte caps against zip bombs.
 */
export function extractGoodNotesMedia(bytes: Uint8Array): ExtractedMedia {
  if (!isZipHeader(bytes)) {
    throw new Error('This .goodnotes file is not a valid archive.');
  }

  let entryCount = 0;
  let totalUnzipped = 0;

  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes, {
      filter(file) {
        entryCount++;
        if (entryCount > MAX_ZIP_ENTRIES) {
          throw new Error(
            `This archive has too many files (max ${MAX_ZIP_ENTRIES}). Export it from GoodNotes as PDF instead.`
          );
        }
        const expected = file.originalSize ?? 0;
        if (expected > 0) {
          totalUnzipped += expected;
          if (totalUnzipped > MAX_UNZIPPED_BYTES) {
            throw new Error(
              'This archive is too large when unpacked (max 250 MB). Export it as PDF instead.'
            );
          }
        }
        return !file.name.endsWith('/');
      }
    });
  } catch (err) {
    if (err instanceof Error && /too many files|too large/.test(err.message)) throw err;
    throw new Error('This .goodnotes archive could not be unpacked.');
  }

  // Re-verify actual decoded size in case central directory lied about originalSize
  let actualTotal = 0;
  const pdfs: ExtractedMedia['pdfs'] = [];
  const images: ExtractedMedia['images'] = [];
  const thumbnails: ExtractedMedia['thumbnails'] = [];
  let hasProprietaryStrokes = false;

  const sortedNames = Object.keys(entries).sort((a, b) => a.localeCompare(b));
  for (const name of sortedNames) {
    const data = entries[name];
    actualTotal += data.byteLength;
    if (actualTotal > MAX_UNZIPPED_BYTES) {
      throw new Error(
        'This archive is too large when unpacked (max 250 MB). Export it as PDF instead.'
      );
    }
    if (/\.pb$/i.test(name) || /(?:^|\/)(?:notes|pages|strokes)\//i.test(name)) {
      hasProprietaryStrokes = true;
    }
    if (data.byteLength === 0) continue;
    const mime = sniffMime(data);
    if (!mime) continue;
    if (mime === 'application/pdf') {
      pdfs.push({ name, bytes: data });
    } else if (isThumbnailPath(name)) {
      thumbnails.push({ name, mime, bytes: data });
    } else {
      images.push({ name, mime, bytes: data });
    }
  }

  const { vectorPages, truncated: vectorTruncated } = extractGoodNotesVectorPages(entries);

  return { pdfs, images, thumbnails, vectorPages, vectorTruncated, hasProprietaryStrokes };
}

export interface PagePlacement {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Computes tidy board coordinates and readable dimensions for imported pages:
 * - Wide landscape whiteboards up to 1400px wide
 * - Portrait pages up to 860px wide
 * - Single-column vertical stack for <= 8 pages, 2-column grid for larger sets
 */
export function layoutImportedPages(
  pages: readonly { w: number; h: number }[],
  origin: Point
): PagePlacement[] {
  if (pages.length === 0) return [];
  const gap = 48;

  const sized = pages.map((p) => {
    const ratio = p.w > 0 && p.h > 0 ? p.h / p.w : 1.294;
    const isLandscape = p.w > p.h * 1.15;
    const w = isLandscape ? Math.min(1400, Math.max(640, p.w)) : Math.min(860, Math.max(520, p.w));
    return { w: Math.round(w), h: Math.round(w * ratio) };
  });

  if (sized.length <= 8) {
    let y = origin.y - sized[0].h / 2;
    return sized.map((s) => {
      const placed = { x: Math.round(origin.x - s.w / 2), y: Math.round(y), w: s.w, h: s.h };
      y += s.h + gap;
      return placed;
    });
  }

  const cols = 2;
  const maxColW = Math.max(...sized.map((s) => s.w));
  const totalW = cols * maxColW + gap;
  const startX = origin.x - totalW / 2;
  const colY = [origin.y - sized[0].h / 2, origin.y - sized[0].h / 2];

  return sized.map((s, idx) => {
    const col = idx % cols;
    const x = startX + col * (maxColW + gap) + (maxColW - s.w) / 2;
    const y = colY[col];
    colY[col] += s.h + gap;
    return { x: Math.round(x), y: Math.round(y), w: s.w, h: s.h };
  });
}

export interface RenderedPdfPage {
  blob: Blob;
  of: [number, number];
}

let workerReady = false;

/** Lazily loads `pdfjs-dist` and renders up to `maxPages` pages as crisp 2× raster blobs. */
export async function renderPdfPages(
  bytes: Uint8Array,
  opts: { maxPages?: number; onProgress?: (done: number, total: number) => void } = {}
): Promise<{ pages: RenderedPdfPage[]; totalPages: number; truncated: boolean }> {
  const maxPages = opts.maxPages ?? MAX_IMPORT_PAGES;
  const pdfjs = await import('pdfjs-dist');
  if (!workerReady) {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url
    ).href;
    workerReady = true;
  }

  // Copy bytes so pdf.js worker transfer cannot detach caller's buffer
  const loadingTask = pdfjs.getDocument({ data: bytes.slice() });
  const doc = await loadingTask.promise;
  try {
    const totalPages = doc.numPages;
    const count = Math.min(totalPages, maxPages);
    const pages: RenderedPdfPage[] = [];

    for (let num = 1; num <= count; num++) {
      const page = await doc.getPage(num);
      const baseViewport = page.getViewport({ scale: 1 });
      const longestBase = Math.max(1, baseViewport.width, baseViewport.height);
      const scale = Math.min(2, LONGEST / longestBase);
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context is unavailable.');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      page.cleanup();

      const blob = await encodeCanvas(canvas);
      pages.push({ blob, of: [canvas.width, canvas.height] });
      opts.onProgress?.(num, count);
    }

    return { pages, totalPages, truncated: totalPages > count };
  } finally {
    await loadingTask.destroy();
  }
}

async function encodeCanvas(canvas: HTMLCanvasElement): Promise<Blob> {
  const webp = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', 0.9));
  if (webp) return webp;
  const png = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  if (!png) throw new Error('Could not encode imported PDF page.');
  return png;
}

async function decodeImageSize(blob: Blob): Promise<[number, number]> {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return [Math.max(1, img.naturalWidth), Math.max(1, img.naturalHeight)];
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 5_000);
  }
}

function boardTitleFromFile(name: string): string {
  const clean = name.replace(/\.(?:goodnotes|pdf)$/i, '').replace(/[_-]+/g, ' ').trim();
  return (clean || 'GoodNotes import').slice(0, 120);
}

async function isBlankThumbnail(blob: Blob): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 32;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0, 32, 32);
    const { data } = ctx.getImageData(0, 0, 32, 32);
    const r0 = data[0];
    const g0 = data[1];
    const b0 = data[2];
    const a0 = data[3];
    let maxDelta = 0;
    for (let i = 4; i < data.length; i += 4) {
      const dr = Math.abs(data[i] - r0);
      const dg = Math.abs(data[i + 1] - g0);
      const db = Math.abs(data[i + 2] - b0);
      const da = Math.abs(data[i + 3] - a0);
      const m = Math.max(dr, dg, db, da);
      if (m > maxDelta) maxDelta = m;
      if (maxDelta >= 8) return false;
    }
    return true;
  } catch {
    return false;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 5_000);
  }
}

interface CollectedImport {
  pages: RenderedPdfPage[];
  vectorPages: GoodNotesVectorPage[];
  note: string | null;
}

async function collectImport(file: File): Promise<CollectedImport> {
  if (file.size > MAX_IMPORT_BYTES) {
    throw new Error('This file is too large to import (max 100 MB).');
  }
  const bytes = new Uint8Array(await file.arrayBuffer());

  if (isPdfFile(file)) {
    const result = await renderPdfPages(bytes);
    const note = result.truncated
      ? `Imported first ${result.pages.length} of ${result.totalPages} pages.`
      : null;
    return { pages: result.pages, vectorPages: [], note };
  }

  const media = extractGoodNotesMedia(bytes);
  const pages: RenderedPdfPage[] = [];
  let truncatedAny = false;

  for (const pdf of media.pdfs) {
    const remaining = MAX_IMPORT_PAGES - pages.length;
    if (remaining <= 0) {
      truncatedAny = true;
      break;
    }
    const rendered = await renderPdfPages(pdf.bytes, { maxPages: remaining });
    pages.push(...rendered.pages);
    if (rendered.truncated) truncatedAny = true;
  }

  for (const img of media.images) {
    if (pages.length >= MAX_IMPORT_PAGES) {
      truncatedAny = true;
      break;
    }
    const blob = new Blob([img.bytes.slice()], { type: img.mime });
    try {
      const of = await decodeImageSize(blob);
      pages.push({ blob, of });
    } catch {
      // skip unreadable embedded attachment
    }
  }

  const vectorPages = media.vectorPages;

  if (pages.length === 0 && vectorPages.length === 0 && media.thumbnails.length > 0) {
    const thumb = media.thumbnails[0];
    const blob = new Blob([thumb.bytes.slice()], { type: thumb.mime });
    if (!(await isBlankThumbnail(blob))) {
      const of = await decodeImageSize(blob);
      pages.push({ blob, of });
      return {
        pages,
        vectorPages: [],
        note: 'Imported preview thumbnail only. For crisp full-resolution pages, share from GoodNotes as PDF.'
      };
    }
  }

  if (pages.length === 0 && vectorPages.length === 0) {
    throw new Error(
      media.hasProprietaryStrokes
        ? GOODNOTES_PROPRIETARY_GUIDANCE
        : 'No PDF, image, or handwriting pages were found inside this .goodnotes archive.'
    );
  }

  const notes: string[] = [];
  if (truncatedAny) notes.push(`Imported first ${pages.length} pages (limit ${MAX_IMPORT_PAGES}).`);
  if (media.vectorTruncated) notes.push('Stroke limit reached; some trailing strokes were skipped.');
  return {
    pages,
    vectorPages,
    note: notes.length > 0 ? notes.join(' ') : null
  };
}

function summarizeImport(pageCount: number, strokeCount: number): string {
  const parts: string[] = [];
  if (pageCount > 0) parts.push(pageCount === 1 ? '1 page' : `${pageCount} pages`);
  if (strokeCount > 0) {
    const formatted = strokeCount.toLocaleString('en-US');
    parts.push(strokeCount === 1 ? '1 stroke' : `${formatted} strokes`);
  }
  return parts.join(' & ') || '0 items';
}

async function buildImportDrafts(
  pages: readonly RenderedPdfPage[],
  vectorPages: readonly GoodNotesVectorPage[],
  origin: Point,
  homeBoardId: string
): Promise<{ drafts: Draft[]; cameraFocus: Box | null; strokeCount: number } | null> {
  const drafts: Draft[] = [];
  let cameraFocus: Box | null = null;
  let strokeCount = 0;

  const rasterPlacements = layoutImportedPages(
    pages.map((p) => ({ w: p.of[0], h: p.of[1] })),
    origin
  );

  for (let i = 0; i < pages.length; i++) {
    const picture = await keepPicture(pages[i].blob);
    if (board.id !== homeBoardId) return null;
    drafts.push({
      type: 'image',
      picture,
      of: pages[i].of,
      ...rasterPlacements[i]
    });
  }
  if (rasterPlacements.length > 0) cameraFocus = rasterPlacements[0];

  if (vectorPages.length === 1 && pages.length === 0) {
    const page = vectorPages[0];
    const ox = origin.x - page.focus.x - page.focus.w / 2;
    const oy = origin.y - page.focus.y - page.focus.h / 2;
    const inkDrafts = strokesToInkDrafts(page.strokes, ox, oy, 1);
    drafts.push(...inkDrafts);
    strokeCount += inkDrafts.length;
    cameraFocus = {
      x: ox + page.focus.x,
      y: oy + page.focus.y,
      w: page.focus.w,
      h: page.focus.h
    };
  } else if (vectorPages.length > 0) {
    let vectorOrigin = origin;
    if (rasterPlacements.length > 0) {
      const maxRight = Math.max(...rasterPlacements.map((p) => p.x + p.w));
      const minTop = Math.min(...rasterPlacements.map((p) => p.y));
      const firstVecW = Math.min(1400, Math.max(520, vectorPages[0].w));
      vectorOrigin = { x: maxRight + 64 + firstVecW / 2, y: minTop + Math.min(900, vectorPages[0].h) / 2 };
    }
    const vecPlacements = layoutImportedPages(
      vectorPages.map((p) => ({ w: p.w, h: p.h })),
      vectorOrigin
    );
    for (let i = 0; i < vectorPages.length; i++) {
      const page = vectorPages[i];
      const placed = vecPlacements[i];
      const scale = placed.w / Math.max(1, page.w);
      const inkDrafts = strokesToInkDrafts(page.strokes, placed.x, placed.y, scale);
      drafts.push(...inkDrafts);
      strokeCount += inkDrafts.length;
    }
    if (!cameraFocus && vecPlacements.length > 0) {
      cameraFocus = vecPlacements[0];
    }
  }

  return { drafts, cameraFocus, strokeCount };
}

/**
 * Imports a `.goodnotes` archive or PDF onto the currently open board as one Undo-safe gesture.
 * Guards against board switching while pages decode/render.
 */
export async function importGoodNotesToBoard(file: File, at?: Point): Promise<boolean> {
  const homeBoardId = board.id;
  const origin = at ?? centreOf(board.camera.view);
  const { pages, vectorPages, note } = await collectImport(file);

  if (board.id !== homeBoardId) return false;

  const built = await buildImportDrafts(pages, vectorPages, origin, homeBoardId);
  if (!built || built.drafts.length === 0) return false;

  const ids = board.add(built.drafts, { label: 'Import GoodNotes' });
  if (ids.length === 0) return false;
  board.tool = 'select';
  board.select(ids.length <= 50 ? ids : []);

  if (built.cameraFocus) board.camera.show(built.cameraFocus, 1);

  const summary = summarizeImport(pages.length, built.strokeCount);
  toast(note ? `Imported ${summary}. ${note}` : `Imported ${summary} from "${file.name}".`);
  return true;
}

/**
 * Creates a brand-new board named after the `.goodnotes` / `.pdf` file and imports its pages there.
 */
export async function importGoodNotesAsNewBoard(file: File): Promise<boolean> {
  const { pages, vectorPages, note } = await collectImport(file);
  const title = boardTitleFromFile(file.name);
  await newBoard();
  board.name = title;
  const homeBoardId = board.id;

  const built = await buildImportDrafts(pages, vectorPages, { x: 0, y: 0 }, homeBoardId);
  if (!built || built.drafts.length === 0) return false;

  const ids = board.add(built.drafts, { label: 'Import GoodNotes' });
  board.tool = 'select';
  board.select(ids.length <= 50 ? ids : []);

  if (built.cameraFocus) board.camera.show(built.cameraFocus, 1);

  const summary = summarizeImport(pages.length, built.strokeCount);
  toast(note ? `Opened "${title}" (${summary}). ${note}` : `Opened "${title}" (${summary}).`);
  return true;
}

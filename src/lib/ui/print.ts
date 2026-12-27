import type { Box } from '../board/types';
import { theme } from '../theme/theme.svelte';

export type PaperSize = 'a4' | 'letter';
export type PrintOrientation = 'landscape' | 'portrait';
export type PrintMode = 'view' | 'tiled';

export interface PrintPageRect {
  x: number;
  y: number;
  w: number;
  h: number;
  row: number;
  col: number;
}

export interface PrintPagePlan {
  cols: number;
  rows: number;
  pages: PrintPageRect[];
  capped: boolean;
}

export interface PrintOptions {
  mode: PrintMode;
  paper: PaperSize;
  orientation: PrintOrientation;
  bounds?: Box | null;
  marginPx?: number;
  /** Optional hook returning a PNG/canvas data URL of screen-space ink strokes inside `rect`. */
  renderInkTile?: (rect: PrintPageRect, scale: number) => string | null;
}

export const MAX_PRINT_PAGES = 24;

const PRINT_STYLE_ID = 'mp-print-page';
const TILES_ID = 'mp-print-tiles';
const SNAPSHOT_CLASS = 'print-webgl-snapshot';
const SNAPSHOT_ATTR = 'data-print-snapshotted';
const FALLBACK_CLEANUP_MS = 60_000;

const MM_PER_INCH = 25.4;

/** Physical paper size converted to CSS pixels at the given DPI. */
export function paperPixels(
  paper: PaperSize,
  orientation: PrintOrientation,
  dpi = 96
): { w: number; h: number } {
  const safeDpi = Number.isFinite(dpi) && dpi > 0 ? dpi : 96;
  const shortIn = paper === 'a4' ? 210 / MM_PER_INCH : 8.5;
  const longIn = paper === 'a4' ? 297 / MM_PER_INCH : 11;
  const shortPx = Math.round(shortIn * safeDpi);
  const longPx = Math.round(longIn * safeDpi);
  return orientation === 'landscape'
    ? { w: longPx, h: shortPx }
    : { w: shortPx, h: longPx };
}

function isUsableBounds(bounds: Box | null | undefined): bounds is Box {
  return (
    bounds != null &&
    Number.isFinite(bounds.x) &&
    Number.isFinite(bounds.y) &&
    Number.isFinite(bounds.w) &&
    Number.isFinite(bounds.h) &&
    bounds.w > 0 &&
    bounds.h > 0
  );
}

/** Plans a tiled grid of paper-sized rectangles covering `bounds`, capped at `MAX_PRINT_PAGES`. */
export function planPrintPages(
  bounds: Box | null,
  paper: PaperSize,
  orientation: PrintOrientation,
  marginPx = 36
): PrintPagePlan {
  const page = paperPixels(paper, orientation);
  const safeMargin = Number.isFinite(marginPx) && marginPx > 0 ? marginPx : 0;
  const usableW = Math.max(1, page.w - safeMargin * 2);
  const usableH = Math.max(1, page.h - safeMargin * 2);

  if (!isUsableBounds(bounds)) {
    return {
      cols: 1,
      rows: 1,
      pages: [{ x: 0, y: 0, w: usableW, h: usableH, row: 0, col: 0 }],
      capped: false
    };
  }

  let tileW = usableW;
  let tileH = usableH;
  let cols = Math.max(1, Math.ceil(bounds.w / tileW));
  let rows = Math.max(1, Math.ceil(bounds.h / tileH));
  let capped = false;

  if (cols * rows > MAX_PRINT_PAGES) {
    capped = true;
    const idealScale = Math.sqrt((bounds.w * bounds.h) / (usableW * usableH * MAX_PRINT_PAGES));
    let lo = Math.max(1, idealScale);
    let hi = Math.max(bounds.w / usableW, bounds.h / usableH, lo);

    for (let i = 0; i < 32; i++) {
      const mid = (lo + hi) / 2;
      const c = Math.max(1, Math.ceil(bounds.w / (usableW * mid)));
      const r = Math.max(1, Math.ceil(bounds.h / (usableH * mid)));
      if (c * r <= MAX_PRINT_PAGES) hi = mid;
      else lo = mid;
    }

    tileW = usableW * hi;
    tileH = usableH * hi;
    cols = Math.max(1, Math.ceil(bounds.w / tileW));
    rows = Math.max(1, Math.ceil(bounds.h / tileH));

    while (cols * rows > MAX_PRINT_PAGES) {
      if (cols >= rows) cols -= 1;
      else rows -= 1;
    }
    tileW = Math.max(tileW, bounds.w / cols);
    tileH = Math.max(tileH, bounds.h / rows);
  }

  const pages: PrintPageRect[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      pages.push({
        x: bounds.x + col * tileW,
        y: bounds.y + row * tileH,
        w: tileW,
        h: tileH,
        row,
        col
      });
    }
  }

  return { cols, rows, pages, capped };
}

/**
 * Clones visible WebGL2 `space` canvases into temporary `<img>` overlays so print engines
 * preserve 3D output even when WebGL buffers are unavailable during pagination.
 */
export function snapshotWebGLCanvases(root?: ParentNode): () => void {
  const scope = root ?? (typeof document !== 'undefined' ? document : undefined);
  if (!scope) return () => {};

  const canvases = Array.from(
    scope.querySelectorAll<HTMLCanvasElement>('[data-type="space"] canvas')
  );
  const created: Array<{ canvas: HTMLCanvasElement; img: HTMLImageElement }> = [];

  for (const canvas of canvases) {
    let dataUrl: string;
    try {
      dataUrl = canvas.toDataURL('image/png');
    } catch {
      continue;
    }
    if (!dataUrl || dataUrl === 'data:,') continue;

    const ownerDoc = canvas.ownerDocument ?? document;
    const img = ownerDoc.createElement('img');
    img.className = SNAPSHOT_CLASS;
    img.src = dataUrl;
    img.alt = '';
    img.setAttribute('aria-hidden', 'true');
    img.style.position = 'absolute';
    img.style.inset = '0';
    img.style.width = '100%';
    img.style.height = '100%';
    img.style.objectFit = 'contain';
    img.style.pointerEvents = 'none';

    canvas.setAttribute(SNAPSHOT_ATTR, 'true');
    const parent = canvas.parentElement;
    if (parent) {
      if (canvas.nextSibling) parent.insertBefore(img, canvas.nextSibling);
      else parent.appendChild(img);
    } else {
      continue;
    }
    created.push({ canvas, img });
  }

  let cleaned = false;
  return () => {
    if (cleaned) return;
    cleaned = true;
    for (const { canvas, img } of created) {
      img.remove();
      canvas.removeAttribute(SNAPSHOT_ATTR);
    }
  };
}

/** Replaces inner `<canvas>` elements inside a cloned `.world` with static PNG `<img>` copies. */
function freezeClonedCanvases(sourceRoot: Element, cloneRoot: Element): void {
  const sources = Array.from(sourceRoot.querySelectorAll('canvas'));
  const clones = Array.from(cloneRoot.querySelectorAll('canvas'));
  const count = Math.min(sources.length, clones.length);
  for (let i = 0; i < count; i++) {
    const src = sources[i];
    const dst = clones[i];
    if (src.getAttribute(SNAPSHOT_ATTR) === 'true') {
      dst.remove();
      continue;
    }
    let dataUrl = '';
    try {
      dataUrl = src.toDataURL('image/png');
    } catch {
      continue;
    }
    if (!dataUrl || dataUrl === 'data:,') continue;
    const ownerDoc = dst.ownerDocument ?? document;
    const img = ownerDoc.createElement('img');
    img.src = dataUrl;
    img.alt = '';
    img.className = dst.className;
    img.style.cssText = dst.style.cssText;
    img.style.pointerEvents = 'none';
    dst.parentElement?.replaceChild(img, dst);
  }
}

/**
 * Builds real paginated `.print-page` DOM containers covering `plan.pages` so `Auto-tiled pages`
 * prints multiple cropped light-paper pages with vector DOM objects and ink overlays.
 */
export function buildTiledPrintContainer(
  plan: PrintPagePlan,
  paper: PaperSize,
  orientation: PrintOrientation,
  opts?: {
    marginPx?: number;
    renderInkTile?: (rect: PrintPageRect, scale: number) => string | null;
  }
): () => void {
  if (typeof document === 'undefined') return () => {};
  document.getElementById(TILES_ID)?.remove();

  const size = paperPixels(paper, orientation);
  const margin = Number.isFinite(opts?.marginPx) && (opts?.marginPx ?? 0) > 0 ? opts!.marginPx! : 36;
  const usableW = Math.max(1, size.w - margin * 2);
  const usableH = Math.max(1, size.h - margin * 2);

  const container = document.createElement('div');
  container.id = TILES_ID;
  container.setAttribute('aria-hidden', 'true');

  const sourceWorld = document.querySelector<HTMLElement>('.board .world');

  for (const rect of plan.pages) {
    const scale = Math.min(usableW / Math.max(1, rect.w), usableH / Math.max(1, rect.h));
    const pageEl = document.createElement('div');
    pageEl.className = 'print-page';
    pageEl.dataset.pageRow = String(rect.row);
    pageEl.dataset.pageCol = String(rect.col);
    pageEl.style.width = `${size.w}px`;
    pageEl.style.height = `${size.h}px`;
    pageEl.style.padding = `${margin}px`;
    pageEl.style.boxSizing = 'border-box';

    const frame = document.createElement('div');
    frame.className = 'print-page-frame';
    frame.style.position = 'relative';
    frame.style.width = `${usableW}px`;
    frame.style.height = `${usableH}px`;
    frame.style.overflow = 'hidden';

    if (sourceWorld) {
      const worldClone = sourceWorld.cloneNode(true) as HTMLElement;
      freezeClonedCanvases(sourceWorld, worldClone);
      worldClone.style.position = 'absolute';
      worldClone.style.left = '0';
      worldClone.style.top = '0';
      worldClone.style.transformOrigin = '0 0';
      worldClone.style.transform = `scale(${scale}) translate(${-rect.x}px, ${-rect.y}px)`;
      frame.appendChild(worldClone);
    }

    const inkUrl = opts?.renderInkTile?.(rect, scale);
    if (inkUrl) {
      const inkImg = document.createElement('img');
      inkImg.className = 'print-tile-ink';
      inkImg.src = inkUrl;
      inkImg.alt = '';
      inkImg.style.position = 'absolute';
      inkImg.style.inset = '0';
      inkImg.style.width = '100%';
      inkImg.style.height = '100%';
      inkImg.style.pointerEvents = 'none';
      frame.appendChild(inkImg);
    }

    pageEl.appendChild(frame);
    container.appendChild(pageEl);
  }

  document.body.appendChild(container);
  let removed = false;
  return () => {
    if (removed) return;
    removed = true;
    container.remove();
  };
}

/**
 * Switches temporarily to crisp light paper, snapshots WebGL2 canvases, injects the dynamic
 * `@page` rule, builds `.print-page` containers when `mode === 'tiled'`, opens the print dialog,
 * and restores everything cleanly afterwards.
 */
export function triggerBoardPrint(opts: PrintOptions): () => void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return () => {};
  }

  const root = document.documentElement;
  const hadTheme = 'theme' in root.dataset;
  const prevTheme = root.dataset.theme;
  const hadPrinting = 'printing' in root.dataset;
  const prevPrinting = root.dataset.printing;
  const prevPrintW = root.style.getPropertyValue('--print-w');
  const prevPrintH = root.style.getPropertyValue('--print-h');

  const page = paperPixels(opts.paper, opts.orientation);

  let style = document.getElementById(PRINT_STYLE_ID) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = PRINT_STYLE_ID;
    document.head.appendChild(style);
  }
  style.textContent = `@page { size: ${opts.paper} ${opts.orientation}; margin: 0; }`;

  root.dataset.theme = 'paper';
  root.dataset.printing = opts.mode;
  root.style.setProperty('--print-w', `${page.w}px`);
  root.style.setProperty('--print-h', `${page.h}px`);
  theme.refresh();

  const removeSnapshots = snapshotWebGLCanvases(document);
  const removeTiles =
    opts.mode === 'tiled'
      ? buildTiledPrintContainer(
          planPrintPages(opts.bounds ?? null, opts.paper, opts.orientation, opts.marginPx),
          opts.paper,
          opts.orientation,
          { marginPx: opts.marginPx, renderInkTile: opts.renderInkTile }
        )
      : () => {};

  let cleaned = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    window.removeEventListener('afterprint', cleanup);
    removeTiles();
    removeSnapshots();
    document.getElementById(PRINT_STYLE_ID)?.remove();

    if (hadTheme && prevTheme !== undefined) root.dataset.theme = prevTheme;
    else delete root.dataset.theme;

    if (hadPrinting && prevPrinting !== undefined) root.dataset.printing = prevPrinting;
    else delete root.dataset.printing;

    if (prevPrintW) root.style.setProperty('--print-w', prevPrintW);
    else root.style.removeProperty('--print-w');

    if (prevPrintH) root.style.setProperty('--print-h', prevPrintH);
    else root.style.removeProperty('--print-h');

    theme.refresh();
  };

  window.addEventListener('afterprint', cleanup);
  timer = setTimeout(cleanup, FALLBACK_CLEANUP_MS);

  try {
    window.print();
  } catch (err) {
    cleanup();
    throw err;
  }

  return cleanup;
}

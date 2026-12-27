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
}

export const MAX_PRINT_PAGES = 24;

const PRINT_STYLE_ID = 'mp-print-page';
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

/**
 * Switches temporarily to crisp light paper, snapshots WebGL2 canvases, injects the dynamic
 * `@page` rule, opens the browser print dialog, and restores everything cleanly afterwards.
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

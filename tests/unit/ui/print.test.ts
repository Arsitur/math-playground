import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildTiledPrintContainer,
  MAX_PRINT_PAGES,
  paperPixels,
  planPrintPages,
  snapshotWebGLCanvases,
  triggerBoardPrint
} from '../../../src/lib/ui/print';

interface FakeStyleMap {
  getPropertyValue(name: string): string;
  setProperty(name: string, value: string): void;
  removeProperty(name: string): void;
}

function createStyleMap(): FakeStyleMap {
  const map = new Map<string, string>();
  return {
    getPropertyValue: (name) => map.get(name) ?? '',
    setProperty: (name, value) => {
      map.set(name, value);
    },
    removeProperty: (name) => {
      map.delete(name);
    }
  };
}

interface FakeNode {
  id: string;
  tagName: string;
  className: string;
  textContent: string;
  src: string;
  alt: string;
  dataset: Record<string, string | undefined>;
  style: FakeStyleMap & Record<string, unknown>;
  attributes: Map<string, string>;
  parentElement: FakeNode | null;
  children: FakeNode[];
  nextSibling: FakeNode | null;
  ownerDocument: FakeDocument;
  setAttribute(name: string, value: string): void;
  getAttribute(name: string): string | null;
  removeAttribute(name: string): void;
  appendChild(child: FakeNode): FakeNode;
  insertBefore(child: FakeNode, ref: FakeNode | null): FakeNode;
  replaceChild(newChild: FakeNode, oldChild: FakeNode): FakeNode;
  cloneNode(deep?: boolean): FakeNode;
  querySelectorAll(selector: string): FakeNode[];
  remove(): void;
}

interface FakeDocument {
  documentElement: FakeNode;
  head: FakeNode;
  body: FakeNode;
  elementsById: Map<string, FakeNode>;
  canvases: FakeCanvas[];
  world: FakeNode | null;
  createElement(tag: string): FakeNode;
  getElementById(id: string): FakeNode | null;
  querySelector(selector: string): FakeNode | null;
  querySelectorAll(selector: string): FakeNode[];
}

interface FakeCanvas extends FakeNode {
  toDataURL(type?: string): string;
}

function makeNode(doc: FakeDocument, tagName: string): FakeNode {
  const styleMap = createStyleMap();
  const styleProxy = new Proxy(styleMap as FakeStyleMap & Record<string, unknown>, {
    get(target, prop) {
      if (typeof prop === 'string' && prop in target) return target[prop];
      return typeof prop === 'string' ? target.getPropertyValue(prop) : undefined;
    },
    set(target, prop, value) {
      if (typeof prop === 'string') target.setProperty(prop, String(value));
      return true;
    }
  });

  const syncLinks = (parent: FakeNode) => {
    parent.children.forEach((child, i) => {
      child.parentElement = parent;
      child.nextSibling = parent.children[i + 1] ?? null;
    });
  };

  const node: FakeNode = {
    id: '',
    tagName: tagName.toUpperCase(),
    className: '',
    textContent: '',
    src: '',
    alt: '',
    dataset: {},
    style: styleProxy,
    attributes: new Map(),
    parentElement: null,
    children: [],
    nextSibling: null,
    ownerDocument: doc,
    setAttribute(name, value) {
      this.attributes.set(name, value);
    },
    getAttribute(name) {
      return this.attributes.get(name) ?? null;
    },
    removeAttribute(name) {
      this.attributes.delete(name);
    },
    appendChild(child) {
      child.remove();
      this.children.push(child);
      if (child.id) doc.elementsById.set(child.id, child);
      syncLinks(this);
      return child;
    },
    insertBefore(child, ref) {
      child.remove();
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      if (child.id) doc.elementsById.set(child.id, child);
      syncLinks(this);
      return child;
    },
    replaceChild(newChild, oldChild) {
      const idx = this.children.indexOf(oldChild);
      if (idx >= 0) {
        newChild.remove();
        this.children[idx] = newChild;
        oldChild.parentElement = null;
        oldChild.nextSibling = null;
        if (newChild.id) doc.elementsById.set(newChild.id, newChild);
        syncLinks(this);
      }
      return oldChild;
    },
    cloneNode(deep = false) {
      const copy = makeNode(doc, this.tagName);
      copy.id = this.id;
      copy.className = this.className;
      copy.textContent = this.textContent;
      copy.src = this.src;
      copy.alt = this.alt;
      copy.dataset = { ...this.dataset };
      this.attributes.forEach((v, k) => copy.attributes.set(k, v));
      if (deep) {
        for (const child of this.children) {
          copy.appendChild(child.cloneNode(true));
        }
      }
      return copy;
    },
    querySelectorAll(selector) {
      const results: FakeNode[] = [];
      const targetTag = selector.toUpperCase();
      const walk = (n: FakeNode) => {
        for (const child of n.children) {
          if (child.tagName === targetTag) results.push(child);
          walk(child);
        }
      };
      walk(this);
      return results;
    },
    remove() {
      if (this.id) doc.elementsById.delete(this.id);
      const parent = this.parentElement;
      if (!parent) return;
      const idx = parent.children.indexOf(this);
      if (idx >= 0) parent.children.splice(idx, 1);
      this.parentElement = null;
      this.nextSibling = null;
      syncLinks(parent);
    }
  };

  return node;
}

function setupMockEnv(initialTheme: string | undefined = 'night') {
  const elementsById = new Map<string, FakeNode>();
  const doc: FakeDocument = {
    documentElement: null as unknown as FakeNode,
    head: null as unknown as FakeNode,
    body: null as unknown as FakeNode,
    elementsById,
    canvases: [],
    world: null,
    createElement(tag) {
      const el = makeNode(doc, tag);
      return new Proxy(el, {
        set(target, prop, value) {
          if (prop === 'id') {
            if (target.id) doc.elementsById.delete(target.id);
            target.id = String(value);
            if (target.id && target.parentElement) doc.elementsById.set(target.id, el);
            return true;
          }
          (target as unknown as Record<PropertyKey, unknown>)[prop] = value;
          return true;
        }
      });
    },
    getElementById(id) {
      return elementsById.get(id) ?? null;
    },
    querySelector(selector) {
      if (selector === '.board .world') return doc.world;
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '[data-type="space"] canvas') return doc.canvases;
      return [];
    }
  };

  doc.documentElement = makeNode(doc, 'html');
  doc.head = makeNode(doc, 'head');
  doc.body = makeNode(doc, 'body');
  if (initialTheme !== undefined) doc.documentElement.dataset.theme = initialTheme;

  const listeners = new Map<string, Set<() => void>>();
  const win = {
    print: vi.fn(),
    addEventListener: vi.fn((type: string, fn: () => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    }),
    removeEventListener: vi.fn((type: string, fn: () => void) => {
      listeners.get(type)?.delete(fn);
    }),
    dispatch(type: string) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn();
    }
  };

  const getComputedStyle = vi.fn(() => ({
    getPropertyValue: () => '#17181b'
  }));

  const addSpaceCanvas = (toDataURL: () => string): FakeCanvas => {
    const wrapper = doc.createElement('div');
    wrapper.setAttribute('data-type', 'space');
    const canvas = Object.assign(doc.createElement('canvas'), { toDataURL });
    wrapper.appendChild(canvas);
    doc.body.appendChild(wrapper);
    doc.canvases.push(canvas);
    return canvas;
  };

  const addWorld = (): FakeNode => {
    const world = doc.createElement('div');
    world.className = 'world';
    doc.body.appendChild(world);
    doc.world = world;
    return world;
  };

  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', win);
  vi.stubGlobal('getComputedStyle', getComputedStyle);

  return { doc, win, addSpaceCanvas, addWorld };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('paperPixels', () => {
  it('returns expected A4 dimensions at 96 DPI', () => {
    expect(paperPixels('a4', 'portrait')).toEqual({ w: 794, h: 1123 });
    expect(paperPixels('a4', 'landscape')).toEqual({ w: 1123, h: 794 });
  });

  it('returns expected Letter dimensions at 96 DPI', () => {
    expect(paperPixels('letter', 'portrait')).toEqual({ w: 816, h: 1056 });
    expect(paperPixels('letter', 'landscape')).toEqual({ w: 1056, h: 816 });
  });

  it('scales cleanly with custom DPI', () => {
    expect(paperPixels('letter', 'portrait', 72)).toEqual({ w: 612, h: 792 });
  });
});

describe('planPrintPages', () => {
  it('returns a single uncapped page for null or empty bounds', () => {
    const nullPlan = planPrintPages(null, 'a4', 'landscape');
    expect(nullPlan.cols).toBe(1);
    expect(nullPlan.rows).toBe(1);
    expect(nullPlan.pages).toHaveLength(1);
    expect(nullPlan.capped).toBe(false);

    const emptyPlan = planPrintPages({ x: 10, y: 20, w: 0, h: -5 }, 'a4', 'landscape');
    expect(emptyPlan.pages).toHaveLength(1);
    expect(emptyPlan.capped).toBe(false);

    const nanPlan = planPrintPages({ x: 0, y: 0, w: Number.NaN, h: 100 }, 'letter', 'portrait');
    expect(nanPlan.pages).toHaveLength(1);
    expect(nanPlan.capped).toBe(false);
  });

  it('returns a single page when content fits inside usable paper area', () => {
    const plan = planPrintPages({ x: 50, y: 40, w: 400, h: 300 }, 'a4', 'landscape', 36);
    expect(plan.cols).toBe(1);
    expect(plan.rows).toBe(1);
    expect(plan.capped).toBe(false);
    expect(plan.pages[0]).toEqual({
      x: 50,
      y: 40,
      w: 1123 - 72,
      h: 794 - 72,
      row: 0,
      col: 0
    });
  });

  it('tiles into a 2×2 grid when bounds span between 1 and 2 usable pages on both axes', () => {
    const usableW = 1123 - 72;
    const usableH = 794 - 72;
    const plan = planPrintPages(
      { x: -100, y: 20, w: usableW * 1.5, h: usableH * 1.5 },
      'a4',
      'landscape',
      36
    );
    expect(plan.cols).toBe(2);
    expect(plan.rows).toBe(2);
    expect(plan.capped).toBe(false);
    expect(plan.pages).toHaveLength(4);
    expect(plan.pages.map((p) => [p.row, p.col])).toEqual([
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1]
    ]);
    expect(plan.pages[3].x).toBe(-100 + usableW);
    expect(plan.pages[3].y).toBe(20 + usableH);
  });

  it('produces different layouts for A4 vs Letter and portrait vs landscape', () => {
    const box = { x: 0, y: 0, w: 1000, h: 760 };
    const a4Landscape = planPrintPages(box, 'a4', 'landscape', 36);
    const letterLandscape = planPrintPages(box, 'letter', 'landscape', 36);
    const a4Portrait = planPrintPages(box, 'a4', 'portrait', 36);

    expect(a4Landscape.cols).toBe(1);
    expect(a4Landscape.rows).toBe(2);

    expect(letterLandscape.cols).toBe(2);
    expect(letterLandscape.rows).toBe(2);

    expect(a4Portrait.cols).toBe(2);
    expect(a4Portrait.rows).toBe(1);
  });

  it('caps huge boards cleanly at MAX_PRINT_PAGES while covering the full bounds', () => {
    const bounds = { x: -500, y: -300, w: 20_000, h: 15_000 };
    const plan = planPrintPages(bounds, 'a4', 'landscape', 36);

    expect(plan.capped).toBe(true);
    expect(plan.pages.length).toBeLessThanOrEqual(MAX_PRINT_PAGES);
    expect(plan.pages.length).toBe(plan.cols * plan.rows);

    const tileW = plan.pages[0].w;
    const tileH = plan.pages[0].h;
    expect(plan.cols * tileW).toBeGreaterThanOrEqual(bounds.w - 1e-6);
    expect(plan.rows * tileH).toBeGreaterThanOrEqual(bounds.h - 1e-6);
  });
});

describe('snapshotWebGLCanvases', () => {
  it('overlays PNG snapshots and cleans them up idempotently', () => {
    const { addSpaceCanvas } = setupMockEnv();
    const canvas = addSpaceCanvas(() => 'data:image/png;base64,AAAA');
    const parent = canvas.parentElement!;

    const cleanup = snapshotWebGLCanvases();
    expect(canvas.getAttribute('data-print-snapshotted')).toBe('true');
    expect(parent.children).toHaveLength(2);
    const img = parent.children[1];
    expect(img.tagName).toBe('IMG');
    expect(img.className).toBe('print-webgl-snapshot');
    expect(img.src).toBe('data:image/png;base64,AAAA');

    cleanup();
    cleanup();
    expect(parent.children).toHaveLength(1);
    expect(canvas.getAttribute('data-print-snapshotted')).toBeNull();
  });

  it('skips tainted or blank canvases without throwing', () => {
    const { addSpaceCanvas } = setupMockEnv();
    const tainted = addSpaceCanvas(() => {
      throw new Error('Tainted canvas');
    });
    const blank = addSpaceCanvas(() => 'data:,');

    const cleanup = snapshotWebGLCanvases();
    expect(tainted.parentElement!.children).toHaveLength(1);
    expect(tainted.getAttribute('data-print-snapshotted')).toBeNull();
    expect(blank.parentElement!.children).toHaveLength(1);
    cleanup();
  });
});

describe('triggerBoardPrint', () => {
  it('switches to paper theme, injects @page CSS, snapshots canvases, prints, and restores on afterprint', () => {
    vi.useFakeTimers();
    const { doc, win, addSpaceCanvas } = setupMockEnv('night');
    const canvas = addSpaceCanvas(() => 'data:image/png;base64,BBBB');

    triggerBoardPrint({ mode: 'view', paper: 'a4', orientation: 'landscape' });

    expect(doc.documentElement.dataset.theme).toBe('paper');
    expect(doc.documentElement.dataset.printing).toBe('view');
    expect(doc.documentElement.style.getPropertyValue('--print-w')).toBe('1123px');
    expect(doc.documentElement.style.getPropertyValue('--print-h')).toBe('794px');

    const styleEl = doc.getElementById('mp-print-page');
    expect(styleEl).not.toBeNull();
    expect(styleEl!.textContent).toBe('@page { size: a4 landscape; margin: 0; }');

    expect(canvas.parentElement!.children).toHaveLength(2);
    expect(win.print).toHaveBeenCalledTimes(1);

    win.dispatch('afterprint');

    expect(doc.documentElement.dataset.theme).toBe('night');
    expect(doc.documentElement.dataset.printing).toBeUndefined();
    expect(doc.documentElement.style.getPropertyValue('--print-w')).toBe('');
    expect(doc.documentElement.style.getPropertyValue('--print-h')).toBe('');
    expect(doc.getElementById('mp-print-page')).toBeNull();
    expect(canvas.parentElement!.children).toHaveLength(1);
  });

  it('cleans up via safety fallback timer if afterprint never fires', () => {
    vi.useFakeTimers();
    const { doc } = setupMockEnv('night');

    triggerBoardPrint({ mode: 'tiled', paper: 'letter', orientation: 'portrait' });
    expect(doc.documentElement.dataset.theme).toBe('paper');
    expect(doc.getElementById('mp-print-page')?.textContent).toBe(
      '@page { size: letter portrait; margin: 0; }'
    );

    vi.advanceTimersByTime(60_000);

    expect(doc.documentElement.dataset.theme).toBe('night');
    expect(doc.documentElement.dataset.printing).toBeUndefined();
    expect(doc.getElementById('mp-print-page')).toBeNull();
  });

  it('restores state and rethrows if window.print throws', () => {
    const { doc, win } = setupMockEnv('night');
    win.print.mockImplementation(() => {
      throw new Error('print blocked');
    });

    expect(() =>
      triggerBoardPrint({ mode: 'view', paper: 'a4', orientation: 'portrait' })
    ).toThrow('print blocked');

    expect(doc.documentElement.dataset.theme).toBe('night');
    expect(doc.documentElement.dataset.printing).toBeUndefined();
    expect(doc.getElementById('mp-print-page')).toBeNull();
  });

  it('builds paginated .print-page tiles with world transforms and ink overlays in tiled mode', () => {
    const { doc, win, addWorld } = setupMockEnv('night');
    const world = addWorld();
    const note = doc.createElement('div');
    note.className = 'obj-note';
    note.textContent = 'f(x) = x^2';
    world.appendChild(note);

    const usableW = 1123 - 72;
    const usableH = 794 - 72;
    const bounds = { x: -100, y: 20, w: usableW * 1.5, h: usableH * 1.5 };
    const plan = planPrintPages(bounds, 'a4', 'landscape', 36);
    const renderInkTile = vi.fn((rect) => `data:image/png;base64,TILE_${rect.row}_${rect.col}`);

    const cleanup = buildTiledPrintContainer(plan, 'a4', 'landscape', {
      marginPx: 36,
      renderInkTile
    });

    const container = doc.getElementById('mp-print-tiles');
    expect(container).not.toBeNull();
    expect(container!.children).toHaveLength(plan.pages.length);
    expect(renderInkTile).toHaveBeenCalledTimes(plan.pages.length);

    const lastPage = container!.children[3];
    expect(lastPage.className).toBe('print-page');
    expect(lastPage.dataset.pageRow).toBe('1');
    expect(lastPage.dataset.pageCol).toBe('1');
    const frame = lastPage.children[0];
    expect(frame.className).toBe('print-page-frame');
    const worldClone = frame.children[0];
    expect(worldClone.style.transform).toBe(
      `scale(1) translate(${-plan.pages[3].x}px, ${-plan.pages[3].y}px)`
    );
    const inkImg = frame.children[1];
    expect(inkImg.className).toBe('print-tile-ink');
    expect(inkImg.src).toBe('data:image/png;base64,TILE_1_1');

    cleanup();
    cleanup();
    expect(doc.getElementById('mp-print-tiles')).toBeNull();

    // End-to-end through triggerBoardPrint with afterprint cleanup.
    renderInkTile.mockClear();
    triggerBoardPrint({
      mode: 'tiled',
      paper: 'a4',
      orientation: 'landscape',
      bounds,
      marginPx: 36,
      renderInkTile
    });

    expect(doc.documentElement.dataset.printing).toBe('tiled');
    expect(doc.getElementById('mp-print-tiles')?.children).toHaveLength(4);
    expect(renderInkTile).toHaveBeenCalledTimes(4);
    expect(win.print).toHaveBeenCalledTimes(1);

    win.dispatch('afterprint');
    expect(doc.getElementById('mp-print-tiles')).toBeNull();
    expect(doc.documentElement.dataset.printing).toBeUndefined();
  });

  it('freezes non-snapshotted canvases inside cloned world tiles and removes snapshotted ones', () => {
    const { doc, addWorld } = setupMockEnv('night');
    const world = addWorld();

    const snapshotted = Object.assign(doc.createElement('canvas'), {
      toDataURL: () => 'data:image/png;base64,SKIP'
    });
    snapshotted.setAttribute('data-print-snapshotted', 'true');
    world.appendChild(snapshotted);

    const liveCanvas = Object.assign(doc.createElement('canvas'), {
      toDataURL: () => 'data:image/png;base64,LIVE'
    });
    liveCanvas.className = 'plot-canvas';
    world.appendChild(liveCanvas);

    const plan = planPrintPages({ x: 0, y: 0, w: 400, h: 300 }, 'a4', 'landscape', 36);
    const cleanup = buildTiledPrintContainer(plan, 'a4', 'landscape', { marginPx: 36 });

    const worldClone = doc.getElementById('mp-print-tiles')!.children[0].children[0].children[0];
    expect(worldClone.children).toHaveLength(1);
    expect(worldClone.children[0].tagName).toBe('IMG');
    expect(worldClone.children[0].className).toBe('plot-canvas');
    expect(worldClone.children[0].src).toBe('data:image/png;base64,LIVE');

    cleanup();
  });
});

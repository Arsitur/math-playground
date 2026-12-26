import { readBoards } from '../board/exchange';
import { newId } from '../board/ids';
import { keepPicture, LONGEST } from '../board/pictures';
import type { BoardObject, Color, MathRow, Point } from '../board/types';
import { Page, type Row, type Written } from '../examples/page';
import { theme } from '../theme/theme.svelte';
import { messageOf } from './files';
import { toast } from './toasts.svelte';

/** A pluggable handler that turns pasted text (or HTML) into board objects or images. */
export interface PasteImporter {
  id: string;
  /** Higher runs first. Built-ins: 100 diagram JSON, 90 board JSON, 80 SVG, 70 Mermaid. */
  priority?: number;
  /** Returns true when this importer can handle `text` (or `html`). */
  match(text: string, html?: string): boolean;
  /** Performs the import onto the board centred at `at`. Returns true if handled. */
  import(text: string, at: Point, html?: string): Promise<boolean>;
}

/** Board actions supplied by clipboard.ts so this module stays free of circular imports. */
export interface PasteHost {
  pasteObjects(objects: readonly BoardObject[], at: Point): void;
  addPictures(files: readonly Blob[], at: Point): Promise<void>;
}

/** A live diagram description that AI tools or people can copy and paste straight onto a board. */
export interface DiagramSpec {
  format: 'math-playground/diagram';
  title?: string;
  /** Wraps every item in an idea frame when true or a string title. */
  idea?: boolean | string;
  items: DiagramItem[];
  threads?: DiagramThread[];
}

export interface DiagramThread {
  from: string;
  to: string;
  label?: string;
  kind?: 'link' | 'branch' | 'view';
}

export type DiagramMathBlock = {
  math: string;
  id?: string;
  color?: Color;
  range?: [number, number];
};

export type DiagramRow =
  | string
  | ({ ref: string } & Partial<Omit<MathRow, 'id' | 'src' | 'ref'>>)
  | ({ math: string } & Partial<Omit<MathRow, 'id' | 'src' | 'ref'>>);

export type DiagramItem =
  | {
      type: 'note';
      id?: string;
      x: number;
      y: number;
      w?: number;
      content: (string | DiagramMathBlock)[];
    }
  | {
      type: 'plane';
      id?: string;
      x: number;
      y: number;
      w?: number;
      h?: number;
      window: [number, number, number, number];
      names?: [string, string];
      rows?: DiagramRow[];
      grid?: 'lines' | 'dots' | 'none';
      axes?: boolean;
      even?: boolean;
    }
  | {
      type: 'space';
      id?: string;
      x: number;
      y: number;
      w?: number;
      h?: number;
      range?: { x: [number, number]; y: [number, number]; z: [number, number] };
      names?: [string, string, string];
      rows?: DiagramRow[];
      even?: boolean;
      grid?: boolean;
    }
  | {
      type: 'maps';
      id?: string;
      x: number;
      y: number;
      w?: number;
      h?: number;
      name?: string;
      range?: [number, number];
      at?: number;
      rows?: DiagramRow[];
    }
  | {
      type: 'table';
      id?: string;
      x: number;
      y: number;
      name?: string;
      values?: number[];
      rows?: DiagramRow[];
      changes?: boolean;
    }
  | {
      type: 'cells';
      id?: string;
      x: number;
      y: number;
      rows?: DiagramRow[];
      numbers?: boolean;
      scale?: 'signed' | 'range';
      same?: boolean;
      zoom?: number;
    }
  | {
      type: 'net';
      id?: string;
      x: number;
      y: number;
      w?: number;
      h?: number;
      name: string;
      layers?: number[];
      activation?: 'tanh' | 'relu' | 'sigmoid' | 'linear';
      learns?: DiagramRow;
    }
  | {
      type: 'idea';
      id?: string;
      title: string;
      items: string[];
      color?: Color;
      mood?: 'none' | 'question' | 'insight' | 'true' | 'false';
    };

const customImporters: PasteImporter[] = [];
let activeHost: PasteHost | null = null;

/** Registers a paste host (called once by `clipboard.ts`). */
export function setPasteHost(host: PasteHost): void {
  activeHost = host;
}

/** Registers a custom paste importer (higher priority runs first). Returns an unregister function. */
export function registerPasteImporter(importer: PasteImporter): () => void {
  const index = customImporters.findIndex((i) => i.id === importer.id);
  if (index >= 0) customImporters.splice(index, 1);
  customImporters.push(importer);
  return () => {
    const at = customImporters.findIndex((i) => i.id === importer.id && i === importer);
    if (at >= 0) customImporters.splice(at, 1);
  };
}

/** All currently active importers (custom + built-ins), sorted by descending priority. */
export function listPasteImporters(): PasteImporter[] {
  return [...customImporters, ...BUILTIN_IMPORTERS].sort(
    (a, b) => (b.priority ?? 0) - (a.priority ?? 0)
  );
}

/** Extracts the inner body of a markdown fenced code block matching any of `langs`. */
function extractFence(text: string, langs: readonly string[]): string | null {
  const trimmed = text.trim();
  const match = /^```([a-zA-Z0-9_-]*)\s*\r?\n([\s\S]*?)\r?\n```\s*$/.exec(trimmed);
  if (!match) return null;
  const lang = match[1].toLowerCase();
  if (langs.length > 0 && lang && !langs.includes(lang)) return null;
  return match[2].trim();
}

/** Unwraps optional markdown JSON/math-board fences and parses a JSON object. */
function parseJsonCandidate(text: string, langs: readonly string[]): unknown {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  const candidate = extractFence(trimmed, langs) ?? trimmed;
  if (!candidate.startsWith('{')) return undefined;
  try {
    return JSON.parse(candidate);
  } catch {
    return undefined;
  }
}

/** Parses a `math-playground/diagram` JSON spec (bare or fenced), or returns null. */
export function extractDiagramSpec(text: string): DiagramSpec | null {
  const parsed = parseJsonCandidate(text, ['json', 'math-board', 'math-playground']);
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    (parsed as { format?: unknown }).format !== 'math-playground/diagram' ||
    !Array.isArray((parsed as { items?: unknown }).items)
  ) {
    return null;
  }
  return parsed as DiagramSpec;
}

/** Builds live `BoardObject[]` from a `DiagramSpec`, reusing `Page` from built-in examples. */
export function buildDiagramObjects(spec: DiagramSpec): BoardObject[] {
  const page = new Page();
  const refs = new Map<string, Written>();
  const objectIds = new Map<string, string>();
  const created: string[] = [];

  const toRow = (row: DiagramRow): Row => {
    if (typeof row === 'string') return row;
    if ('ref' in row) {
      const target = refs.get(row.ref);
      if (!target) throw new Error(`Diagram references unknown math line "${row.ref}".`);
      const { ref: _ref, ...how } = row;
      return Object.keys(how).length > 0 ? [target, how] : target;
    }
    const { math, ...how } = row;
    return Object.keys(how).length > 0 ? [math, how] : math;
  };

  // Create content items first so ideas can reference their local IDs cleanly.
  const ideaItems: Extract<DiagramItem, { type: 'idea' }>[] = [];
  for (const item of spec.items) {
    if (item.type === 'idea') {
      ideaItems.push(item);
      continue;
    }
    let id: string;
    switch (item.type) {
      case 'note': {
        const blocks = item.content.map((entry) => {
          if (typeof entry === 'string') return entry;
          const node = page.math(entry.math, {
            ...(entry.color && { color: entry.color }),
            ...(entry.range && { range: entry.range })
          });
          if (entry.id) refs.set(entry.id, node);
          return node;
        });
        id = page.note(item.x, item.y, blocks, item.w);
        break;
      }
      case 'plane':
        id = page.plane({
          box: [item.x, item.y, item.w ?? 420, item.h ?? 300],
          window: item.window,
          ...(item.names && { names: item.names }),
          ...(item.rows && { rows: item.rows.map(toRow) }),
          ...(item.grid && { grid: item.grid }),
          ...(item.axes !== undefined && { axes: item.axes }),
          ...(item.even !== undefined && { even: item.even })
        });
        break;
      case 'space':
        id = page.space({
          box: [item.x, item.y, item.w ?? 420, item.h ?? 360],
          ...(item.range && { range: item.range }),
          ...(item.names && { names: item.names }),
          ...(item.rows && { rows: item.rows.map(toRow) }),
          ...(item.even !== undefined && { even: item.even }),
          ...(item.grid !== undefined && { grid: item.grid })
        });
        break;
      case 'maps':
        id = page.maps({
          box: [item.x, item.y, item.w ?? 420, item.h ?? 220],
          ...(item.name && { name: item.name }),
          ...(item.range && { range: item.range }),
          ...(item.at !== undefined && { at: item.at }),
          ...(item.rows && { rows: item.rows.map(toRow) })
        });
        break;
      case 'table':
        id = page.table({
          box: [item.x, item.y],
          ...(item.name && { name: item.name }),
          ...(item.values && { values: item.values }),
          ...(item.rows && { rows: item.rows.map(toRow) }),
          ...(item.changes !== undefined && { changes: item.changes })
        });
        break;
      case 'cells':
        id = page.cells({
          box: [item.x, item.y],
          ...(item.rows && { rows: item.rows.map(toRow) }),
          ...(item.numbers !== undefined && { numbers: item.numbers }),
          ...(item.scale && { scale: item.scale }),
          ...(item.same !== undefined && { same: item.same }),
          ...(item.zoom !== undefined && { zoom: item.zoom })
        });
        break;
      case 'net':
        id = page.net({
          box: [item.x, item.y, item.w ?? 520, item.h ?? 340],
          name: item.name,
          ...(item.layers && { layers: item.layers }),
          ...(item.activation && { activation: item.activation }),
          ...(item.learns !== undefined && { learns: toRow(item.learns) })
        });
        break;
      default:
        continue;
    }
    created.push(id);
    if (item.id) objectIds.set(item.id, id);
  }

  for (const idea of ideaItems) {
    const held = idea.items
      .map((localId) => objectIds.get(localId))
      .filter((x): x is string => x !== undefined);
    if (held.length === 0) continue;
    const id = page.idea(idea.title, held, {
      ...(idea.color && { color: idea.color }),
      ...(idea.mood && { mood: idea.mood })
    });
    if (idea.id) objectIds.set(idea.id, id);
  }

  if (spec.idea && created.length > 0 && ideaItems.length === 0) {
    const title = typeof spec.idea === 'string' ? spec.idea : (spec.title ?? 'Diagram');
    page.idea(title, created);
  }

  for (const thread of spec.threads ?? []) {
    const a = objectIds.get(thread.from);
    const b = objectIds.get(thread.to);
    if (a && b) page.thread(a, b, thread.label ?? '', thread.kind ?? 'link');
  }

  return page.objects;
}

/** Detects bare or fenced `math-playground/board` JSON text. */
function isBoardJson(text: string): boolean {
  const parsed = parseJsonCandidate(text, ['json']);
  return (
    typeof parsed === 'object' &&
    parsed !== null &&
    (parsed as { format?: unknown }).format === 'math-playground/board'
  );
}

/** Strips unsafe script tags, inline event handlers, and `javascript:` links from an SVG string. */
export function sanitizeSvg(svg: string): string {
  let clean = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<script[^>]*\/>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|xlink:href)\s*=\s*(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi, '');

  const openTag = /<svg\b([^>]*)>/i.exec(clean);
  if (!openTag) return clean;
  let attrs = openTag[1];
  if (!/\bxmlns\s*=/i.test(attrs)) {
    attrs += ' xmlns="http://www.w3.org/2000/svg"';
  }
  const { width, height } = svgDimensions(clean);
  if (!/\bwidth\s*=/i.test(attrs)) attrs += ` width="${width}"`;
  if (!/\bheight\s*=/i.test(attrs)) attrs += ` height="${height}"`;
  clean = clean.replace(openTag[0], `<svg${attrs}>`);
  return clean;
}

/** Extracts numeric pixel width/height from an `<svg>` opening tag or its `viewBox`. */
export function svgDimensions(svg: string): { width: number; height: number } {
  const openTag = /<svg\b([^>]*)>/i.exec(svg);
  const attrs = openTag?.[1] ?? '';
  const num = (name: string): number | null => {
    const m = new RegExp(`\\b${name}\\s*=\\s*["']?([0-9]+(?:\\.[0-9]+)?)`, 'i').exec(attrs);
    if (!m) return null;
    const v = Number(m[1]);
    return Number.isFinite(v) && v > 0 ? v : null;
  };
  let width = num('width');
  let height = num('height');
  const viewBox = /\bviewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(
    attrs
  );
  if (viewBox) {
    const vw = Number(viewBox[1]);
    const vh = Number(viewBox[2]);
    if (vw > 0 && vh > 0) {
      if (!width && !height) {
        width = vw;
        height = vh;
      } else if (width && !height) {
        height = (width * vh) / vw;
      } else if (!width && height) {
        width = (height * vw) / vh;
      }
    }
  }
  return {
    width: Math.max(1, Math.round(width ?? 800)),
    height: Math.max(1, Math.round(height ?? 600))
  };
}

/** Extracts and sanitizes an SVG from bare markup, fenced code blocks, or SVG data URIs. */
export function extractSvg(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  if (/^data:image\/svg\+xml/i.test(trimmed)) {
    const comma = trimmed.indexOf(',');
    if (comma < 0) return null;
    const meta = trimmed.slice(0, comma).toLowerCase();
    const body = trimmed.slice(comma + 1);
    try {
      const decoded = meta.includes(';base64') ? atob(body) : decodeURIComponent(body);
      return /<svg\b[\s\S]*<\/svg>/i.test(decoded) ? sanitizeSvg(decoded) : null;
    } catch {
      return null;
    }
  }

  const inner = extractFence(trimmed, ['svg', 'xml']) ?? trimmed;
  const match = /<svg\b[\s\S]*<\/svg>/i.exec(inner);
  if (!match) return null;
  // Require the text to be essentially just the SVG so random prose mentioning `<svg>` isn't hijacked.
  if (inner.length - match[0].length > 160) return null;
  return sanitizeSvg(match[0]);
}

const MERMAID_HEADER =
  /^(?:flowchart|graph|sequenceDiagram|stateDiagram(?:-v2)?|classDiagram|erDiagram|xychart-beta|pie|mindmap|timeline|gitGraph|quadrantChart|sankey-beta|block-beta|architecture-beta)\b/;

/** Detects whether a bare first line really looks like Mermaid syntax (not math prose like "graph of x^2"). */
function looksLikeMermaidHeader(line: string): boolean {
  if (!MERMAID_HEADER.test(line)) return false;
  if (/^graph\b/i.test(line)) {
    return /^graph\s+(?:TB|TD|BT|RL|LR)\b/.test(line);
  }
  if (/^flowchart\b/i.test(line)) {
    return /^flowchart\s+(?:TB|TD|BT|RL|LR)\b/.test(line);
  }
  if (/^pie\b/.test(line)) {
    return /^pie(?:\s+showData|\s+title\b|\s*$)/.test(line);
  }
  if (/^timeline\b/.test(line)) {
    return /^timeline\s*$/.test(line);
  }
  return true;
}

/** Extracts Mermaid diagram source from a fenced block or bare Mermaid text, or returns null. */
export function extractMermaid(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const fenced = extractFence(trimmed, ['mermaid', 'mmd']);
  if (fenced) return fenced;
  // Any other fenced language is not Mermaid.
  if (/^```[a-zA-Z0-9_-]+/.test(trimmed)) return null;

  const lines = trimmed.split(/\r?\n/);
  let i = 0;
  // Skip optional YAML frontmatter (`--- ... ---`).
  if (lines[0]?.trim() === '---') {
    i = 1;
    while (i < lines.length && lines[i].trim() !== '---') i++;
    if (i < lines.length) i++;
  }
  // Skip empty lines and Mermaid `%%` comments.
  while (i < lines.length && (!lines[i].trim() || lines[i].trim().startsWith('%%'))) i++;
  const first = lines[i]?.trim() ?? '';
  if (!looksLikeMermaidHeader(first)) return null;
  // Single-word prose shouldn't trigger Mermaid unless it's a multi-line diagram.
  if (lines.slice(i).filter((l) => l.trim() && !l.trim().startsWith('%%')).length < 2) {
    return null;
  }
  return trimmed;
}

/** Adds a subtle matching background rect inside an SVG so transparent Mermaid diagrams stay crisp. */
function withBackground(svg: string, fill: string): string {
  const openTag = /<svg\b([^>]*)>/i.exec(svg);
  if (!openTag) return svg;
  return svg.replace(
    openTag[0],
    `${openTag[0]}<rect width="100%" height="100%" rx="8" fill="${fill}"/>`
  );
}

/** Rasterizes a sanitized SVG string to a crisp PNG Blob (2× DPI, clamped to `LONGEST`). */
export async function svgToPngBlob(svg: string, scale = 2): Promise<Blob> {
  const clean = sanitizeSvg(svg);
  const { width, height } = svgDimensions(clean);
  const targetScale = Math.min(scale, LONGEST / Math.max(width, height));
  const pxW = Math.max(1, Math.round(width * targetScale));
  const pxH = Math.max(1, Math.round(height * targetScale));

  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(clean)}`;
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
  } catch {
    throw new Error('This SVG diagram could not be rendered.');
  }
  const canvas = document.createElement('canvas');
  canvas.width = pxW;
  canvas.height = pxH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not prepare a canvas for this diagram.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, pxW, pxH);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  if (!blob) throw new Error('This diagram could not be converted to PNG.');
  return blob;
}

let mermaidInitializedFor: 'night' | 'paper' | null = null;

async function renderMermaidToSvg(source: string): Promise<string> {
  const { default: mermaid } = await import('mermaid');
  const paper = theme.name;
  if (mermaidInitializedFor !== paper) {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: paper === 'night' ? 'dark' : 'default',
      fontFamily: 'Instrument Sans, system-ui, sans-serif'
    });
    mermaidInitializedFor = paper;
  }
  const id = `mp-${newId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const { svg } = await mermaid.render(id, source);
  const bg = paper === 'night' ? '#161a20' : '#ffffff';
  return withBackground(sanitizeSvg(svg), bg);
}

const BUILTIN_IMPORTERS: readonly PasteImporter[] = [
  {
    id: 'builtin.diagram-json',
    priority: 100,
    match: (text) => extractDiagramSpec(text) !== null,
    async import(text, at) {
      const spec = extractDiagramSpec(text);
      if (!spec || !activeHost) return false;
      const objects = buildDiagramObjects(spec);
      if (objects.length === 0) return false;
      activeHost.pasteObjects(objects, at);
      toast({ text: spec.title ? `Pasted diagram "${spec.title}".` : 'Pasted live diagram.' });
      return true;
    }
  },
  {
    id: 'builtin.board-json',
    priority: 90,
    match: (text) => isBoardJson(text),
    async import(text, at) {
      if (!activeHost) return false;
      const raw = extractFence(text.trim(), ['json']) ?? text.trim();
      const { boards } = readBoards(raw, Date.now());
      const first = boards[0];
      if (!first) return false;
      for (const pic of first.pictures.values()) await keepPicture(pic);
      activeHost.pasteObjects(first.file.objects, at);
      toast({ text: `Pasted board "${first.file.name}".` });
      return true;
    }
  },
  {
    id: 'builtin.svg',
    priority: 80,
    match: (text) => extractSvg(text) !== null,
    async import(text, at) {
      const svg = extractSvg(text);
      if (!svg || !activeHost) return false;
      const png = await svgToPngBlob(svg, 2);
      await activeHost.addPictures([png], at);
      toast({ text: 'Pasted SVG diagram.' });
      return true;
    }
  },
  {
    id: 'builtin.mermaid',
    priority: 70,
    match: (text) => extractMermaid(text) !== null,
    async import(text, at) {
      const source = extractMermaid(text);
      if (!source || !activeHost) return false;
      const svg = await renderMermaidToSvg(source);
      const png = await svgToPngBlob(svg, 2);
      await activeHost.addPictures([png], at);
      toast({ text: 'Pasted Mermaid diagram.' });
      return true;
    }
  }
];

/**
 * Tries every registered paste importer in priority order.
 * Returns `true` if an importer claimed the content (including when it shows an error toast).
 */
export async function tryImportDiagram(text: string, at: Point, html?: string): Promise<boolean> {
  if (!text.trim() && !html?.trim()) return false;
  for (const importer of listPasteImporters()) {
    if (!importer.match(text, html)) continue;
    try {
      const handled = await importer.import(text, at, html);
      if (handled) return true;
    } catch (problem) {
      toast({ text: messageOf(problem), tone: 'problem' });
      return true;
    }
  }
  return false;
}

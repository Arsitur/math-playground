import { readBoards } from '../../board/exchange';
import { keepPicture } from '../../board/pictures';
import type { Point } from '../../board/types';
import { toast } from '../toasts.svelte';
import { buildDiagramObjects, extractDiagramSpec } from './build-spec';
import { extractFence, parseJsonCandidate } from './fence';
import { renderMermaidToSvg, svgToPngBlob } from './rasterize';
import { extractSvg } from './sanitize-svg';
import type { PasteHost, PasteImporter } from './types';

/** Detects bare or fenced `math-playground/board` JSON text. */
export function isBoardJson(text: string): boolean {
  const parsed = parseJsonCandidate(text, ['json']);
  return (
    typeof parsed === 'object' &&
    parsed !== null &&
    (parsed as { format?: unknown }).format === 'math-playground/board'
  );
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

/** Internal importer signature allowing explicit per-call `PasteHost` overrides without global state races. */
export interface BuiltinPasteImporter extends PasteImporter {
  import(text: string, at: Point, html?: string, hostOverride?: PasteHost): Promise<boolean>;
}

/** Creates the built-in paste importers bound lazily to `getHost()`. */
export function createBuiltinImporters(getHost: () => PasteHost | null): BuiltinPasteImporter[] {
  return [
    {
      id: 'builtin.diagram-json',
      priority: 100,
      match: (text) => extractDiagramSpec(text) !== null,
      async import(text, at, _html, hostOverride) {
        const host = hostOverride ?? getHost();
        const spec = extractDiagramSpec(text);
        if (!spec || !host) return false;
        const objects = buildDiagramObjects(spec);
        if (objects.length === 0) return false;
        host.pasteObjects(objects, at);
        toast({ text: spec.title ? `Pasted diagram "${spec.title}".` : 'Pasted live diagram.' });
        return true;
      }
    },
    {
      id: 'builtin.board-json',
      priority: 90,
      match: (text) => isBoardJson(text),
      async import(text, at, _html, hostOverride) {
        const host = hostOverride ?? getHost();
        if (!host) return false;
        const raw = extractFence(text.trim(), ['json']) ?? text.trim();
        const { boards } = readBoards(raw, Date.now());
        const first = boards[0];
        if (!first) return false;
        for (const pic of first.pictures.values()) await keepPicture(pic);
        host.pasteObjects(first.file.objects, at);
        toast({ text: `Pasted board "${first.file.name}".` });
        return true;
      }
    },
    {
      id: 'builtin.svg',
      priority: 80,
      match: (text) => extractSvg(text) !== null,
      async import(text, at, _html, hostOverride) {
        const host = hostOverride ?? getHost();
        const svg = extractSvg(text);
        if (!svg || !host) return false;
        const png = await svgToPngBlob(svg, 2);
        await host.addPictures([png], at);
        toast({ text: 'Pasted SVG diagram.' });
        return true;
      }
    },
    {
      id: 'builtin.mermaid',
      priority: 70,
      match: (text) => extractMermaid(text) !== null,
      async import(text, at, _html, hostOverride) {
        const host = hostOverride ?? getHost();
        const source = extractMermaid(text);
        if (!source || !host) return false;
        const svg = await renderMermaidToSvg(source);
        const png = await svgToPngBlob(svg, 2);
        await host.addPictures([png], at);
        toast({ text: 'Pasted Mermaid diagram.' });
        return true;
      }
    }
  ];
}

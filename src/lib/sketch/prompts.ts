import { extractFence } from '../ui/diagram/fence';
import type { DiagramSpec } from '../ui/diagram/types';

export type SketchFormat = 'diagram' | 'latex' | 'mermaid';

/**
 * Builds the instruction prompt sent alongside a cropped sketch PNG for the requested output format.
 */
export function buildSketchPrompt(format: SketchFormat, hint?: string): string {
  let base: string;
  switch (format) {
    case 'diagram':
      base = [
        'Convert this handwritten math sketch into a single fenced ```math-board JSON block.',
        'Schema:',
        '{ "format": "math-playground/diagram", "title"?: string, "idea"?: boolean | string, "items": [...], "threads"?: [{ "from": string, "to": string, "label"?: string, "kind"?: "link" | "branch" | "view" }] }',
        'Supported item types in "items" (each with numeric "x", "y", optional "id", "w", "h"):',
        '- "note": { content: (string | { math: string, id?: string, color?: string, range?: [number, number] })[], w?: number }',
        '- "plane": { window: [x0, x1, y0, y1], names?: [string, string], rows?: (string | { math: string } | { ref: string })[], grid?: "lines" | "dots" | "none", axes?: boolean, even?: boolean }',
        '- "space": { range?: { x: [number, number], y: [number, number], z: [number, number] }, names?: [string, string, string], rows?: [...], even?: boolean, grid?: boolean }',
        '- "maps": { name?: string, range?: [number, number], at?: number, rows?: [...] }',
        '- "table": { name?: string, values?: number[], rows?: [...], changes?: boolean }',
        '- "cells": { rows?: [...], numbers?: boolean, scale?: "signed" | "range", same?: boolean, zoom?: number }',
        '- "net": { name: string, layers?: number[], activation?: "tanh" | "relu" | "sigmoid" | "linear", learns?: ... }',
        '- "idea": { title: string, items: string[], color?: string, mood?: "none" | "question" | "insight" | "true" | "false" }',
        'Return only the ```math-board JSON block with no extra prose.'
      ].join('\n');
      break;
    case 'latex':
      base = [
        'Transcribe the handwritten math in this sketch into clean LaTeX math lines or equations only.',
        'Output one equation/expression per line (or $$...$$ blocks). No prose or explanation.'
      ].join('\n');
      break;
    case 'mermaid':
      base = [
        'Convert this handwritten diagram sketch into a single fenced ```mermaid block.',
        'Return only the ```mermaid diagram with no extra prose.'
      ].join('\n');
      break;
  }

  const trimmedHint = hint?.trim();
  return trimmedHint ? `${base}\n\nAdditional hint: ${trimmedHint}` : base;
}

/**
 * Parses LaTeX math output into a single `note` `DiagramSpec`, or returns `null` when empty.
 */
export function parseLatexOutput(raw: string): DiagramSpec | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const unwrapped = extractFence(trimmed, ['latex', 'tex', 'math']) ?? trimmed;
  if (!unwrapped.trim()) return null;

  const blocks: string[] = [];
  const blockPattern = /\$\$([\s\S]*?)\$\$|\\\[([\s\S]*?)\\\]/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  const pushLines = (segment: string) => {
    for (const rawLine of segment.split(/\r?\n/)) {
      let line = rawLine.trim();
      if (!line) continue;
      if (line.startsWith('$') && line.endsWith('$') && line.length > 2) {
        line = line.slice(1, -1).trim();
      } else if (line.startsWith('\\(') && line.endsWith('\\)') && line.length > 4) {
        line = line.slice(2, -2).trim();
      }
      if (line) blocks.push(line);
    }
  };

  while ((match = blockPattern.exec(unwrapped)) !== null) {
    if (match.index > lastIndex) {
      pushLines(unwrapped.slice(lastIndex, match.index));
    }
    const inner = (match[1] ?? match[2] ?? '').trim();
    if (inner) blocks.push(inner);
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < unwrapped.length) {
    pushLines(unwrapped.slice(lastIndex));
  }

  if (blocks.length === 0) return null;
  return {
    format: 'math-playground/diagram',
    items: [
      {
        type: 'note',
        x: 0,
        y: 0,
        w: 380,
        content: blocks.map((math) => ({ math }))
      }
    ]
  };
}

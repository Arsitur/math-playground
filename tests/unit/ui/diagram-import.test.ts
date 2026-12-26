import type { Component } from 'svelte';
import { beforeAll, describe, expect, it } from 'vitest';
import { findKind, register } from '../../../src/lib/objects/registry';
import {
  buildDiagramObjects,
  extractDiagramSpec,
  extractMermaid,
  extractSvg,
  listPasteImporters,
  registerPasteImporter,
  sanitizeSvg,
  svgDimensions
} from '../../../src/lib/ui/diagram-import';

beforeAll(() => {
  const icon = (() => {}) as unknown as Component<{ size?: number | string }>;
  if (!findKind('note')) {
    register({
      type: 'note',
      label: 'Note',
      icon,
      resize: 'width',
      inside: true,
      create: (at, init) => ({
        type: 'note' as const,
        x: at.x,
        y: at.y,
        w: 440,
        h: 100,
        doc: { type: 'doc' as const, content: [] },
        size: 22,
        font: 'serif' as const,
        color: 'ink' as const,
        fixed: false,
        ...init
      })
    });
  }
  if (!findKind('plane')) {
    register({
      type: 'plane',
      label: 'Plane',
      icon,
      resize: 'free',
      inside: true,
      create: (at, init) => ({
        type: 'plane' as const,
        x: at.x,
        y: at.y,
        w: 420,
        h: 300,
        view: { x0: -5, x1: 5, y0: -3.6, y1: 3.6 },
        names: ['x', 'y'] as [string, string],
        rows: [],
        grid: 'lines' as const,
        axes: true,
        even: true,
        ticks: ['plain', 'plain'] as ['plain', 'plain'],
        ...init
      })
    });
  }
  if (!findKind('idea')) {
    register({
      type: 'idea',
      label: 'Idea',
      icon,
      resize: 'free',
      inside: true,
      create: (at, init) => ({
        type: 'idea' as const,
        x: at.x,
        y: at.y,
        w: 400,
        h: 300,
        title: '',
        mood: 'none' as const,
        color: 'gray' as const,
        ...init
      })
    });
  }
});

describe('SVG extraction and sanitization', () => {
  it('extracts bare and fenced SVG markup and ensures xmlns + dimensions', () => {
    const bare = '<svg viewBox="0 0 320 180"><circle cx="50" cy="50" r="30"/></svg>';
    const out = extractSvg(bare);
    expect(out).not.toBeNull();
    expect(out).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(out).toContain('width="320"');
    expect(out).toContain('height="180"');

    const fenced = '```svg\n' + bare + '\n```';
    expect(extractSvg(fenced)).toBe(out);
  });

  it('decodes SVG data URIs', () => {
    const uri =
      'data:image/svg+xml;utf8,' +
      encodeURIComponent('<svg width="100" height="50"><rect width="100" height="50"/></svg>');
    const out = extractSvg(uri);
    expect(out).toContain('width="100"');
    expect(out).toContain('height="50"');
  });

  it('strips script tags, inline event handlers, and javascript hrefs', () => {
    const dirty =
      '<svg width="40" height="40" onload="alert(1)"><script>evil()</script><a href="javascript:alert(2)"><rect width="10" height="10" onclick="x()"/></a></svg>';
    const clean = sanitizeSvg(dirty);
    expect(clean).not.toMatch(/<script/i);
    expect(clean).not.toMatch(/onload=/i);
    expect(clean).not.toMatch(/onclick=/i);
    expect(clean).not.toMatch(/javascript:/i);
  });

  it('derives missing aspect ratio from viewBox and rejects plain text', () => {
    expect(svgDimensions('<svg viewBox="0 0 400 200"></svg>')).toEqual({ width: 400, height: 200 });
    expect(svgDimensions('<svg width="200" viewBox="0 0 400 200"></svg>')).toEqual({
      width: 200,
      height: 100
    });
    expect(svgDimensions('<svg></svg>')).toEqual({ width: 800, height: 600 });
    expect(extractSvg('hello world')).toBeNull();
    expect(extractSvg('<div class="box">not svg</div>')).toBeNull();
  });
});

describe('Mermaid extraction', () => {
  it('extracts fenced mermaid blocks', () => {
    const fenced = '```mermaid\nflowchart LR\n  A --> B\n```';
    expect(extractMermaid(fenced)).toBe('flowchart LR\n  A --> B');
  });

  it('detects bare Mermaid diagrams with comments or frontmatter', () => {
    const bare = '%% intro comment\nflowchart TD\n  A[Start] --> B[End]';
    expect(extractMermaid(bare)).toBe(bare);

    const seq = 'sequenceDiagram\n  Alice->>Bob: Hi\n  Bob-->>Alice: Hello';
    expect(extractMermaid(seq)).toBe(seq);

    const state = '---\ntitle: Demo\n---\nstateDiagram-v2\n  [*] --> Active';
    expect(extractMermaid(state)).toBe(state);

    const xy = 'xychart-beta\n  x-axis [1, 2, 3]\n  line [2, 4, 6]';
    expect(extractMermaid(xy)).toBe(xy);
  });

  it('rejects regular English prose and math text mentioning graph', () => {
    expect(extractMermaid('graph of x^2')).toBeNull();
    expect(extractMermaid('graph the function\nwhere x > 0')).toBeNull();
    expect(extractMermaid('flowchart')).toBeNull();
    expect(extractMermaid('```ts\nflowchart TD\nA --> B\n```')).toBeNull();
  });
});

describe('Live Math Playground diagram JSON', () => {
  it('parses bare and fenced specs and builds notes, planes, ideas, and live threads', () => {
    const json = JSON.stringify({
      format: 'math-playground/diagram',
      title: 'Unit circle demo',
      idea: true,
      items: [
        {
          type: 'note',
          id: 'n1',
          x: 0,
          y: 0,
          content: ['# Parabola', { math: 'f(x) = x^2', id: 'fline', color: 'blue' }]
        },
        {
          type: 'plane',
          id: 'p1',
          x: 480,
          y: 0,
          window: [-3, 3, -1, 9],
          rows: [{ ref: 'fline', color: 'blue' }]
        }
      ],
      threads: [{ from: 'n1', to: 'p1', label: 'plots' }]
    });

    const spec = extractDiagramSpec('```math-board\n' + json + '\n```');
    expect(spec).not.toBeNull();
    const objects = buildDiagramObjects(spec!);
    expect(objects.some((o) => o.type === 'idea' && o.title === 'Unit circle demo')).toBe(true);
    expect(objects.some((o) => o.type === 'note')).toBe(true);
    expect(objects.some((o) => o.type === 'plane')).toBe(true);
    // Automatic view thread + explicit labeled thread
    const threads = objects.filter((o) => o.type === 'thread');
    expect(threads.length).toBeGreaterThanOrEqual(2);
    expect(threads.some((t) => t.kind === 'view')).toBe(true);
    expect(threads.some((t) => t.label === 'plots')).toBe(true);
  });

  it('rejects invalid JSON and throws on unknown math line refs', () => {
    expect(extractDiagramSpec('{ not json')).toBeNull();
    expect(extractDiagramSpec('{"format":"other","items":[]}')).toBeNull();
    expect(() =>
      buildDiagramObjects({
        format: 'math-playground/diagram',
        items: [{ type: 'plane', x: 0, y: 0, window: [-1, 1, -1, 1], rows: [{ ref: 'missing' }] }]
      })
    ).toThrow(/missing/);
  });
});

describe('Custom paste importer registry', () => {
  it('orders by priority and cleans up when unregistered', () => {
    const unregister = registerPasteImporter({
      id: 'test.high',
      priority: 999,
      match: () => false,
      import: async () => false
    });
    expect(listPasteImporters()[0].id).toBe('test.high');
    unregister();
    expect(listPasteImporters().some((i) => i.id === 'test.high')).toBe(false);
  });
});

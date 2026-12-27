// @vitest-environment happy-dom
import type { Component } from 'svelte';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { findKind, register } from '../../../src/lib/objects/registry';
import {
  MAX_SVG_BYTES,
  buildDiagramObjects,
  extractDiagramSpec,
  extractMermaid,
  extractSvg,
  listPasteImporters,
  registerPasteImporter,
  sanitizeSvg,
  setPasteHost,
  svgDimensions,
  tryImportDiagram,
  type PasteHost
} from '../../../src/lib/ui/diagram-import';

beforeAll(() => {
  // happy-dom@21.0.4 defines `nodeName` on Element.prototype instead of Node.prototype,
  // causing Node.prototype.nodeName's getter (cached by DOMPurify 3.5.2) to return "" for elements.
  const nodeNameDesc = Object.getOwnPropertyDescriptor(Node.prototype, 'nodeName');
  const elNodeNameDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'nodeName');
  if (
    nodeNameDesc?.get &&
    elNodeNameDesc?.get &&
    nodeNameDesc.get.call(document.createElement('div')) === ''
  ) {
    Object.defineProperty(Node.prototype, 'nodeName', {
      configurable: true,
      get() {
        return this instanceof Element ? elNodeNameDesc.get!.call(this) : nodeNameDesc.get!.call(this);
      }
    });
  }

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

  it('blocks adversarial XSS vectors via DOMPurify allowlist', () => {
    const payloads = [
      '<svg width="100" height="100"><foreignObject width="100" height="100"><div xmlns="http://www.w3.org/1999/xhtml">bad</div></foreignObject></svg>',
      '<svg width="100" height="100"><iframe src="https://evil.example"></iframe></svg>',
      '<svg width="100" height="100"><embed src="evil.swf"/></svg>',
      '<svg width="100" height="100"><object data="evil.html"></object></svg>',
      '<svg width="100" height="100"><animate attributeName="href" values="javascript:alert(1)"/></svg>',
      '<svg width="100" height="100"><set attributeName="onmouseover" to="alert(1)"/></svg>',
      '<svg width="100" height="100"><filter id="f"><feImage href="https://evil.example/a.png"/></filter></svg>',
      '<svg width="100" height="100"><image href="https://evil.example/track.png" width="10" height="10"/></svg>',
      '<svg width="100" height="100"><use href="https://evil.example/sprite.svg#x"/></svg>',
      '<svg width="100" height="100"><style>@import url("https://evil.example/x.css");</style><rect width="10" height="10"/></svg>',
      '<svg/onload=alert(1) width="10" height="10"><rect width="10" height="10"/></svg>',
      '<svg width="100" height="100"><a href="vbscript:msgbox(1)"><rect width="10" height="10"/></a></svg>',
      '<svg width="100" height="100"><a href="data:text/html,<script>alert(1)</script>"><rect width="10" height="10"/></a></svg>',
      '<svg width="100" height="100"><a href="&#106;avascript:alert(1)"><rect width="10" height="10"/></a></svg>',
      '<svg width="100" height="100"><a href="https://evil.example/phish"><rect width="10" height="10"/></a></svg>',
      '<svg width="100" height="100"><a xlink:href="https://evil.example/phish"><rect width="10" height="10"/></a></svg>',
      '<svg width="100" height="100"><a href="//evil.example/phish"><rect width="10" height="10"/></a></svg>',
      '<svg width="100" height="100"><rect width="10" height="10" style="fill:url(https://evil.example/x)"/></svg>'
    ];

    for (const dirty of payloads) {
      const clean = sanitizeSvg(dirty);
      expect(clean).not.toMatch(/<(?:script|foreignObject|iframe|embed|object|animate|set|feImage|image|use|style|link|meta)\b/i);
      expect(clean).not.toMatch(/\son[a-z]+\s*=/i);
      expect(clean).not.toMatch(/\bstyle\s*=/i);
      expect(clean).not.toMatch(/(?:javascript|vbscript|data:text\/html|\/\/evil\.example)/i);
      expect(clean.replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/gi, '')).not.toMatch(/https?:\/\//i);
      expect(clean).not.toMatch(/@import/i);
    }
  });

  it('preserves safe internal fragment hrefs and vector primitives', () => {
    const safe =
      '<svg width="100" height="100"><defs><linearGradient id="g"><stop offset="0%"/></linearGradient></defs><a href="#g"><rect width="50" height="50" fill="url(#g)"/></a></svg>';
    const clean = sanitizeSvg(safe);
    expect(clean).toContain('href="#g"');
    expect(clean).toContain('linearGradient');
    expect(clean).toContain('url(#g)');
  });

  it('rejects oversized base64 SVG data URIs over 2 MiB before decoding', () => {
    const oversizedSvg =
      '<svg width="10" height="10">' + 'a'.repeat(MAX_SVG_BYTES + 1024) + '</svg>';
    const uri = 'data:image/svg+xml;base64,' + btoa(oversizedSvg);
    const atobSpy = vi.spyOn(globalThis, 'atob');
    try {
      expect(extractSvg(uri)).toBeNull();
      expect(atobSpy).not.toHaveBeenCalled();
    } finally {
      atobSpy.mockRestore();
    }
    expect(() => sanitizeSvg(oversizedSvg)).toThrow(/too large/i);
  });

  it('rejects oversized percent-encoded SVG data URIs and bare SVGs over 2 MiB', () => {
    const oversizedRaw =
      '<svg width="10" height="10">' + 'x'.repeat(MAX_SVG_BYTES + 64) + '</svg>';
    expect(extractSvg(oversizedRaw)).toBeNull();
    const encoded = 'data:image/svg+xml;utf8,' + encodeURIComponent(oversizedRaw);
    expect(extractSvg(encoded)).toBeNull();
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

  it('warns when no PasteHost is registered and succeeds with an explicit host override', async () => {
    setPasteHost(null);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const specJson = JSON.stringify({
      format: 'math-playground/diagram',
      title: 'Explicit host test',
      items: [{ type: 'note', x: 0, y: 0, content: ['hi'] }]
    });
    const host: PasteHost = {
      pasteObjects: vi.fn(),
      addPictures: vi.fn(async () => {})
    };
    try {
      const withoutHost = await tryImportDiagram(specJson, { x: 10, y: 20 });
      expect(withoutHost).toBe(false);
      expect(warnSpy).toHaveBeenCalledWith(expect.stringMatching(/No PasteHost registered/i));

      warnSpy.mockClear();
      const withHost = await tryImportDiagram(specJson, { x: 10, y: 20 }, undefined, host);
      expect(withHost).toBe(true);
      expect(host.pasteObjects).toHaveBeenCalledTimes(1);
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
      setPasteHost(null);
    }
  });

  it('isolates errors thrown by importer.match() so lower-priority importers still run', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fallbackImport = vi.fn(async () => true);
    const unregBad = registerPasteImporter({
      id: 'test.throwing-match',
      priority: 1000,
      match: () => {
        throw new Error('boom in match');
      },
      import: async () => false
    });
    const unregGood = registerPasteImporter({
      id: 'test.fallback',
      priority: 500,
      match: (text) => text === 'custom-payload',
      import: fallbackImport
    });
    const host: PasteHost = {
      pasteObjects: vi.fn(),
      addPictures: vi.fn(async () => {})
    };
    try {
      const handled = await tryImportDiagram('custom-payload', { x: 0, y: 0 }, undefined, host);
      expect(handled).toBe(true);
      expect(fallbackImport).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('test.throwing-match'),
        expect.any(Error)
      );
    } finally {
      unregBad();
      unregGood();
      warnSpy.mockRestore();
    }
  });
});

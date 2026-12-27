// @vitest-environment happy-dom
import type { Component } from 'svelte';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { board } from '../../../src/lib/board/current.svelte';
import { findKind, register } from '../../../src/lib/objects/registry';
import {
  getSketchConverter,
  listSketchConverters,
  registerSketchConverter,
  type SketchConverter
} from '../../../src/lib/sketch/converters';
import { clearApiKey, getApiKey, hasApiKey, setApiKey } from '../../../src/lib/sketch/keys';
import { placeConvertedOutput } from '../../../src/lib/sketch/place';
import { buildSketchPrompt, parseLatexOutput } from '../../../src/lib/sketch/prompts';
import { parsePrefs, prefs } from '../../../src/lib/theme/prefs.svelte';
import { file, rect } from '../board/make';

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
      }),
      lines: (o) =>
        (o.doc.content ?? []).map((n, i) => ({
          id: String(n.attrs?.id),
          src: String(n.attrs?.src),
          order: i
        })),
      words: (o) => (o.doc.content ?? []).map((n) => String(n.attrs?.src)).join('\n'),
      rename: (o, fresh) => ({
        ...o,
        doc: {
          ...o.doc,
          content: o.doc.content?.map((n) => ({
            ...n,
            attrs: { ...n.attrs, id: fresh(String(n.attrs?.id)) }
          }))
        }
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
      }),
      rename: (o, fresh) => ({
        ...o,
        rows: o.rows.map((r) => ({ ...r, id: fresh(r.id), ref: r.ref && fresh(r.ref) })),
        ...(o.tie ? { tie: { ...o.tie, x: o.tie.x && fresh(o.tie.x) } } : {})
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
  if (!findKind('shape')) {
    register({ type: 'shape', label: 'Shape', icon, resize: 'free' });
  }
});

beforeEach(() => {
  board.open(file([], { id: 'sketch-home' }));
  prefs.resetAll();
  localStorage.clear();
  sessionStorage.clear();
});

afterEach(async () => {
  vi.restoreAllMocks();
  for (const p of ['local', 'openai', 'gemini', 'anthropic'] as const) {
    await clearApiKey(p);
  }
});

describe('buildSketchPrompt', () => {
  it('builds distinct prompts for diagram, latex, and mermaid', () => {
    const diagram = buildSketchPrompt('diagram');
    expect(diagram).toContain('math-board');
    expect(diagram).toContain('"math-playground/diagram"');
    expect(diagram).toContain('"note"');
    expect(diagram).toContain('"plane"');

    const latex = buildSketchPrompt('latex');
    expect(latex.toLowerCase()).toContain('latex');

    const mermaid = buildSketchPrompt('mermaid');
    expect(mermaid).toContain('```mermaid');
  });

  it('appends trimmed optional hint when provided', () => {
    expect(buildSketchPrompt('latex', '  keep matrix notation  ')).toContain('keep matrix notation');
    expect(buildSketchPrompt('latex', '   ')).toBe(buildSketchPrompt('latex'));
  });
});

describe('parseLatexOutput', () => {
  it('returns null on empty or whitespace input', () => {
    expect(parseLatexOutput('')).toBeNull();
    expect(parseLatexOutput('   \n\t  ')).toBeNull();
    expect(parseLatexOutput('```latex\n   \n```')).toBeNull();
  });

  it('strips latex/tex/math fences and extracts block and single-line equations', () => {
    const raw = [
      '```latex',
      '$$E = mc^2$$',
      '\\[a^2 + b^2 = c^2\\]',
      '$f(x) = x^2$',
      '\\sin(x) + \\cos(x)',
      '```'
    ].join('\n');
    const spec = parseLatexOutput(raw);
    expect(spec).not.toBeNull();
    expect(spec!.format).toBe('math-playground/diagram');
    expect(spec!.items).toHaveLength(1);
    const noteItem = spec!.items[0];
    expect(noteItem.type).toBe('note');
    if (noteItem.type === 'note') {
      expect(noteItem.w).toBe(380);
      expect(noteItem.content).toEqual([
        { math: 'E = mc^2' },
        { math: 'a^2 + b^2 = c^2' },
        { math: 'f(x) = x^2' },
        { math: '\\sin(x) + \\cos(x)' }
      ]);
    }
  });
});

describe('placeConvertedOutput', () => {
  it('places diagram beside anchorBounds and reverts add + replace in one undo', async () => {
    const [srcId] = board.add(rect(100, 120, 80, 60));
    const anchorBounds = { x: 100, y: 120, w: 80, h: 60 };
    const raw = [
      '```math-board',
      JSON.stringify({
        format: 'math-playground/diagram',
        idea: 'Derived',
        items: [
          { type: 'note', id: 'n1', x: 10, y: 20, content: [{ math: 'y = x^2' }] },
          { type: 'plane', id: 'p1', x: 420, y: 20, window: [-5, 5, -5, 5], rows: ['x^2'] }
        ],
        threads: [{ from: 'n1', to: 'p1', label: 'plots' }]
      }),
      '```'
    ].join('\n');

    const res = await placeConvertedOutput(raw, 'diagram', anchorBounds, board.id, {
      replaceSourceIds: [srcId]
    });
    expect(res.ok).toBe(true);
    expect(res.count).toBeGreaterThanOrEqual(3);
    expect(board.get(srcId)).toBeUndefined();
    expect(board.tool).toBe('select');

    const nonThreads = [...board.objects.values()].filter((o) => o.type !== 'thread');
    const minX = Math.min(...nonThreads.map((o) => o.x));
    const minY = Math.min(...nonThreads.map((o) => o.y));
    expect(minX).toBeCloseTo(100 + 80 + 48, 4);
    expect(minY).toBeCloseTo(120, 4);

    // Outermost selection: only the wrapping idea should be selected (children & thread skipped).
    expect(board.selection.length).toBeGreaterThan(0);
    for (const selectedId of board.selection) {
      const obj = board.get(selectedId);
      expect(obj?.type).not.toBe('thread');
    }

    // ONE undo restores source object and removes everything added.
    board.undo();
    expect(board.get(srcId)).toBeDefined();
    expect(board.objects.size).toBe(1);
  });

  it('places parsed LaTeX output beside anchorBounds preserving raw LaTeX verbatim', async () => {
    const raw = [
      '$$\\int_0^1 x^2\\,dx = \\frac{1}{3}$$',
      '\\frac{a}{b}',
      '\\frac{1}{2} + \\frac{3}{4}',
      'x \\leq 5'
    ].join('\n');
    const res = await placeConvertedOutput(raw, 'latex', {
      x: 50,
      y: 80,
      w: 100,
      h: 40
    }, board.id);
    expect(res.ok).toBe(true);
    expect(res.count).toBe(1);
    const placed = [...board.objects.values()][0];
    expect(placed.type).toBe('note');
    expect(placed.x).toBe(50 + 100 + 48);
    expect(placed.y).toBe(80);
    if (placed.type === 'note') {
      const srcs = (placed.doc.content ?? []).map((node) => node.attrs?.src);
      expect(srcs).toEqual([
        '\\int_0^1 x^2\\,dx = \\frac{1}{3}',
        '\\frac{a}{b}',
        '\\frac{1}{2} + \\frac{3}{4}',
        'x \\leq 5'
      ]);
    }
  });

  it('aborts without mutating board when board.id !== homeBoardId', async () => {
    const res = await placeConvertedOutput(
      '$$x + 1$$',
      'latex',
      { x: 0, y: 0, w: 100, h: 100 },
      'different-board-id'
    );
    expect(res.ok).toBe(false);
    expect(board.objects.size).toBe(0);
  });
});

describe('SketchConverter registry and AbortSignal propagation', () => {
  it('ships built-in opt-in converters and allows custom registration', () => {
    const ids = listSketchConverters().map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(['local', 'openai', 'gemini', 'anthropic']));

    const custom: SketchConverter = {
      id: 'test-custom',
      label: 'Custom Test',
      async convert(req) {
        return { raw: '$$42$$', format: req.format, provider: 'test-custom' };
      }
    };
    registerSketchConverter(custom);
    expect(getSketchConverter('test-custom')).toBe(custom);
  });

  it('forwards AbortSignal to fetch for built-in converters', async () => {
    await setApiKey('openai', 'sk-test-123');
    await setApiKey('gemini', 'gem-test-123');
    await setApiKey('anthropic', 'ant-test-123');

    const signals: Array<AbortSignal | null | undefined> = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      signals.push(init?.signal);
      const url = String(input);
      if (url.includes('generativelanguage.googleapis.com')) {
        return new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: '$$1$$' }] } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('api.anthropic.com')) {
        return new Response(
          JSON.stringify({ content: [{ type: 'text', text: '$$2$$' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: '$$3$$' } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const image = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
    for (const id of ['local', 'openai', 'gemini', 'anthropic'] as const) {
      const controller = new AbortController();
      const converter = getSketchConverter(id)!;
      const result = await converter.convert({ image, format: 'latex', signal: controller.signal });
      expect(result.provider).toBe(id);
      expect(signals[signals.length - 1]).toBe(controller.signal);
    }
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });

  it('validates local URL protocol before calling fetch', async () => {
    const local = getSketchConverter('local')!;
    const prev = prefs.aiLocalUrl;
    prefs.aiLocalUrl = 'file:///etc/passwd';
    const image = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
    await expect(local.convert({ image, format: 'latex' })).rejects.toThrow(/http/i);
    prefs.aiLocalUrl = prev;
  });
});

describe('API keys stay strictly out of web storage and prefs', () => {
  it('stores and clears keys in memory without touching localStorage or sessionStorage', async () => {
    expect(await hasApiKey('openai')).toBe(false);
    const where = await setApiKey('openai', 'sk-secret-value');
    expect(where).toBe('memory');
    expect(await hasApiKey('openai')).toBe(true);
    expect(await getApiKey('openai')).toBe('sk-secret-value');

    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      expect(localStorage.getItem(k)).not.toContain('sk-secret-value');
    }
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i)!;
      expect(sessionStorage.getItem(k)).not.toContain('sk-secret-value');
    }

    await clearApiKey('openai');
    expect(await hasApiKey('openai')).toBe(false);
    expect(await getApiKey('openai')).toBeNull();
  });

  it('normalizes non-secret AI prefs safely and ignores unknown fields', () => {
    const parsed = parsePrefs(
      JSON.stringify({
        aiProvider: 'bogus',
        aiLocalUrl: 'ftp://example.com',
        aiLocalModel: '   ',
        aiCloudModel: { openai: 'gpt-4.1', gemini: '', anthropic: 123 },
        apiKey: 'should-not-stick'
      })
    );
    expect(parsed.aiProvider).toBe('none');
    expect(parsed.aiLocalUrl).toBe('http://localhost:11434/v1/chat/completions');
    expect(parsed.aiLocalModel).toBe('qwen2.5vl:7b');
    expect(parsed.aiCloudModel.openai).toBe('gpt-4.1');
    expect(parsed.aiCloudModel.gemini).toBe('gemini-2.5-flash');
    expect(parsed.aiCloudModel.anthropic).toBe('claude-sonnet-4-20250514');
    expect('apiKey' in parsed).toBe(false);
  });
});

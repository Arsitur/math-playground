import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, test } from 'vitest';
import {
  collectLazyMermaidChunks,
  isLazyChunk,
  type ChunkLike
} from '../../../scripts/offline/plugin';

const WORKER_SOURCE = readFileSync(new URL('../../../scripts/offline/worker.js', import.meta.url), 'utf8');

describe('offline plugin lazy Mermaid exclusion', () => {
  test('excludes only Mermaid and Mermaid-exclusive transitive chunks', () => {
    const bundle: Record<string, ChunkLike> = {
      'assets/index.js': {
        type: 'chunk',
        isEntry: true,
        imports: ['assets/dompurify.js'],
        dynamicImports: [
          'assets/mermaid-core.js',
          'assets/examples.js',
          'assets/painter.js',
          'assets/qrcode.js'
        ],
        moduleIds: ['/repo/src/main.ts']
      },
      'assets/dompurify.js': {
        type: 'chunk',
        imports: [],
        dynamicImports: [],
        moduleIds: ['/repo/node_modules/dompurify/dist/purify.es.mjs']
      },
      'assets/examples.js': {
        type: 'chunk',
        imports: ['assets/shared-helper.js'],
        dynamicImports: [],
        moduleIds: ['/repo/src/lib/examples/start.ts']
      },
      'assets/painter.js': {
        type: 'chunk',
        imports: ['assets/three.js'],
        dynamicImports: [],
        moduleIds: ['/repo/src/lib/render/painter.ts']
      },
      'assets/three.js': {
        type: 'chunk',
        imports: [],
        dynamicImports: [],
        moduleIds: ['/repo/node_modules/three/build/three.module.js']
      },
      'assets/qrcode.js': {
        type: 'chunk',
        imports: [],
        dynamicImports: [],
        moduleIds: ['/repo/node_modules/qrcode/lib/index.js']
      },
      'assets/shared-helper.js': {
        type: 'chunk',
        imports: [],
        dynamicImports: [],
        moduleIds: ['/repo/src/lib/shared/helper.ts']
      },
      'assets/mermaid-core.js': {
        type: 'chunk',
        imports: ['assets/dompurify.js', 'assets/shared-helper.js'],
        dynamicImports: ['assets/mermaid-flow.js'],
        moduleIds: ['/repo/node_modules/mermaid/dist/mermaid.core.mjs']
      },
      'assets/mermaid-flow.js': {
        type: 'chunk',
        imports: ['assets/d3-layout.js'],
        dynamicImports: [],
        moduleIds: ['/repo/node_modules/mermaid/dist/flowDiagram.mjs']
      },
      'assets/d3-layout.js': {
        type: 'chunk',
        imports: [],
        dynamicImports: [],
        moduleIds: ['/repo/node_modules/d3/src/index.js']
      }
    };

    const lazy = collectLazyMermaidChunks(bundle);

    expect(isLazyChunk('assets/mermaid-core.js', lazy)).toBe(true);
    expect(isLazyChunk('assets/mermaid-flow.js', lazy)).toBe(true);
    expect(isLazyChunk('assets/d3-layout.js', lazy)).toBe(true);

    // Core, dompurify, examples, painter/three, qrcode, and shared helpers remain precached.
    expect(isLazyChunk('assets/index.js', lazy)).toBe(false);
    expect(isLazyChunk('assets/dompurify.js', lazy)).toBe(false);
    expect(isLazyChunk('assets/examples.js', lazy)).toBe(false);
    expect(isLazyChunk('assets/painter.js', lazy)).toBe(false);
    expect(isLazyChunk('assets/three.js', lazy)).toBe(false);
    expect(isLazyChunk('assets/qrcode.js', lazy)).toBe(false);
    expect(isLazyChunk('assets/shared-helper.js', lazy)).toBe(false);
  });
});

function loadWorkerSandbox(files: string[]) {
  const listeners = new Map<string, (event: unknown) => void>();
  const stored = new Map<string, Response>();
  let inFlight = 0;
  let maxInFlight = 0;

  const cache = {
    async match(req: Request | string) {
      const key = typeof req === 'string' ? req : req.url;
      return stored.get(key);
    },
    async put(req: Request | string, res: Response) {
      const key = typeof req === 'string' ? req : req.url;
      stored.set(key, res);
    },
    async add(req: Request | string) {
      const key = typeof req === 'string' ? req : req.url;
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 10));
      inFlight--;
      stored.set(key, new Response(`body:${key}`, { status: 200 }));
    }
  };

  const fetchCalls: string[] = [];
  const fetchMock = async (req: Request | string) => {
    const url = typeof req === 'string' ? req : req.url;
    fetchCalls.push(url);
    if (url.endsWith('/missing.js')) return new Response('not found', { status: 404 });
    return new Response(`fetched:${url}`, { status: 200 });
  };

  const sandbox = {
    URL,
    Request,
    Response,
    Promise,
    Set,
    Map,
    Math,
    Array,
    setTimeout,
    clearTimeout,
    caches: {
      async open() {
        return cache;
      },
      async match(req: Request | string) {
        return cache.match(req);
      },
      async keys() {
        return [];
      },
      async delete() {
        return true;
      }
    },
    fetch: fetchMock,
    self: {
      registration: { scope: 'https://example.test/app/' },
      clients: { async claim() {} },
      addEventListener(type: string, handler: (event: unknown) => void) {
        listeners.set(type, handler);
      }
    }
  };

  const code = WORKER_SOURCE.replace("'%VERSION%'", () => JSON.stringify('testver')).replace(
    "['%FILES%']",
    () => JSON.stringify(files)
  );
  vm.runInNewContext(code, sandbox);

  return {
    listeners,
    stored,
    fetchCalls,
    getMaxInFlight: () => maxInFlight
  };
}

describe('offline service worker', () => {
  test('throttles install precaching to CONCURRENCY = 6', async () => {
    const files = Array.from({ length: 20 }, (_, i) => `assets/chunk-${i}.js`);
    const sw = loadWorkerSandbox(files);

    let pending: Promise<unknown> | undefined;
    sw.listeners.get('install')!({
      waitUntil(promise: Promise<unknown>) {
        pending = promise;
      }
    });
    await pending;

    expect(sw.getMaxInFlight()).toBeLessThanOrEqual(6);
    expect(sw.getMaxInFlight()).toBeGreaterThan(1);
    expect(sw.stored.size).toBe(20);
  });

  test('caches fetched ASSETS responses at runtime only when response.ok', async () => {
    const sw = loadWorkerSandbox(['./']);

    const respondWith = async (url: string): Promise<Response> => {
      let responsePromise: Promise<Response> | undefined;
      sw.listeners.get('fetch')!({
        request: new Request(url, { method: 'GET' }),
        respondWith(promise: Promise<Response>) {
          responsePromise = promise;
        }
      });
      return responsePromise!;
    };

    const lazyUrl = 'https://example.test/app/assets/mermaid-lazy.js';
    const first = await respondWith(lazyUrl);
    expect(first.ok).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sw.stored.has(lazyUrl)).toBe(true);

    // Second fetch should hit cache directly without a network request.
    const second = await respondWith(lazyUrl);
    expect(await second.text()).toContain('fetched:');
    expect(sw.fetchCalls.filter((u) => u === lazyUrl)).toHaveLength(1);

    const missingUrl = 'https://example.test/app/assets/missing.js';
    const missing = await respondWith(missingUrl);
    expect(missing.status).toBe(404);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sw.stored.has(missingUrl)).toBe(false);
  });
});

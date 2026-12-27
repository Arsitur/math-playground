import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

/** Whatever runs the app also reads woff2, and nobody needs maps of the code without a connection. */
const LEFT_OUT = /\.(woff|ttf|map)$/;
const PAGE = 'index.html';

/** Dependencies that belong solely to lazy Mermaid diagram rendering (never core or dompurify). */
const MERMAID_MODULE =
  /[\\/]node_modules[\\/](?:mermaid|@mermaid-js|cytoscape|dagre|dagre-d3-es|d3|elkjs|khroma|stylis|chevrotain|langium|cose-base|layout-base|roughjs)(?:[\\/]|$)/;

const MERMAID_CHUNK_NAME = /(?:^|[\\/])mermaid(?:[-.]|$)/i;

/** Lazy GoodNotes/PDF import chunks (cached on first runtime use, never slowing initial install). */
const PDFJS_CHUNK_NAME = /(?:^|[\\/])pdf(?:js|\.worker)(?:[-.]|$)/i;

export interface ChunkLike {
  type: 'chunk' | 'asset';
  fileName?: string;
  isEntry?: boolean;
  imports?: readonly string[];
  dynamicImports?: readonly string[];
  moduleIds?: readonly string[];
}

/**
 * Returns the subset of chunk file names that are strictly lazy Mermaid chunks and therefore
 * safe to exclude from install-time precaching in `sw.js`.
 *
 * Core entry chunks, their static imports, `examples`, `painter`/`three`, and `qrcode` stay
 * precached so offline browsing and built-in boards continue to work immediately.
 */
export function collectLazyMermaidChunks(bundle: Readonly<Record<string, ChunkLike>>): Set<string> {
  const chunks = new Map<string, ChunkLike>();
  for (const [name, item] of Object.entries(bundle)) {
    if (item.type === 'chunk') chunks.set(name, item);
  }

  const walk = (
    starts: Iterable<string>,
    follow: (chunk: ChunkLike) => readonly string[],
    stopAt?: ReadonlySet<string>
  ): Set<string> => {
    const visited = new Set<string>();
    const queue: string[] = [];
    for (const start of starts) {
      if (!chunks.has(start) || visited.has(start) || stopAt?.has(start)) continue;
      visited.add(start);
      queue.push(start);
    }
    while (queue.length > 0) {
      const current = chunks.get(queue.shift()!)!;
      for (const next of follow(current)) {
        if (!chunks.has(next) || visited.has(next) || stopAt?.has(next)) continue;
        visited.add(next);
        queue.push(next);
      }
    }
    return visited;
  };

  const entries = [...chunks.entries()].filter(([, c]) => c.isEntry).map(([name]) => name);
  const staticReachable = walk(entries, (c) => c.imports ?? []);

  const mermaidSeeds = new Set<string>();
  for (const [name, chunk] of chunks) {
    if (staticReachable.has(name)) continue;
    const isNamedMermaid = MERMAID_CHUNK_NAME.test(name);
    const hasMermaidModule = (chunk.moduleIds ?? []).some((id) => MERMAID_MODULE.test(id));
    if (isNamedMermaid || hasMermaidModule) mermaidSeeds.add(name);
  }

  if (mermaidSeeds.size === 0) return new Set();

  // Keep any non-Mermaid dynamic chunks (examples, painter/three, qrcode) and their dependencies.
  const otherDynamicStarts: string[] = [];
  for (const name of staticReachable) {
    for (const dyn of chunks.get(name)?.dynamicImports ?? []) {
      if (!mermaidSeeds.has(dyn)) otherDynamicStarts.push(dyn);
    }
  }
  const nonMermaidDynamic = walk(
    otherDynamicStarts,
    (c) => [...(c.imports ?? []), ...(c.dynamicImports ?? [])],
    mermaidSeeds
  );

  const lazyMermaid = walk(
    mermaidSeeds,
    (c) => [...(c.imports ?? []), ...(c.dynamicImports ?? [])],
    staticReachable
  );

  for (const keep of nonMermaidDynamic) lazyMermaid.delete(keep);
  for (const keep of staticReachable) lazyMermaid.delete(keep);
  return lazyMermaid;
}

/** True when a bundle entry should be omitted from install-time `sw.js` precaching. */
export function isLazyChunk(name: string, lazyMermaid: ReadonlySet<string>): boolean {
  return lazyMermaid.has(name) || PDFJS_CHUNK_NAME.test(name);
}

/**
 * Writes `sw.js` next to the finished page: the worker that keeps a copy of the app. It has to
 * know every file by its name, and those are only known in the end.
 */
export function offline(): Plugin {
  let publicDir = '';
  return {
    name: 'offline',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      ({ publicDir } = config);
    },
    generateBundle(_, bundle) {
      const files = new Map<string, string | Uint8Array>();
      for (const name of readdirSync(publicDir)) files.set(name, readFileSync(join(publicDir, name)));
      for (const [name, file] of Object.entries(bundle)) {
        files.set(name, file.type === 'chunk' ? file.code : file.source);
      }
      const lazyMermaid = collectLazyMermaidChunks(bundle as unknown as Record<string, ChunkLike>);
      const names = [...files.keys()]
        .filter((name) => !LEFT_OUT.test(name) && !isLazyChunk(name, lazyMermaid))
        .sort();
      if (!names.includes(PAGE)) this.error('The page is missing from what is kept offline.');
      const hash = createHash('sha256');
      for (const name of names) hash.update(name).update(files.get(name)!);
      // the page is asked for as the folder it is in, because some servers send on whoever asks by name
      const addresses = names.map((name) => (name === PAGE ? './' : name));
      const source = readFileSync(new URL('worker.js', import.meta.url), 'utf8')
        .replace("'%VERSION%'", () => JSON.stringify(hash.digest('hex').slice(0, 12)))
        .replace("['%FILES%']", () => JSON.stringify(addresses));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    }
  };
}

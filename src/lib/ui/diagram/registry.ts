import type { Point } from '../../board/types';
import { messageOf } from '../files';
import { toast } from '../toasts.svelte';
import { createBuiltinImporters, type BuiltinPasteImporter } from './builtins';
import type { PasteHost, PasteImporter } from './types';

const customImporters: PasteImporter[] = [];
let activeHost: PasteHost | null = null;

/** Registers a paste host (called eagerly via `initPasteHost()` in `clipboard.ts`). */
export function setPasteHost(host: PasteHost | null): void {
  activeHost = host;
}

/** Returns the currently registered paste host, or `null` if none has been initialized yet. */
export function getPasteHost(): PasteHost | null {
  return activeHost;
}

const BUILTIN_IMPORTERS: readonly BuiltinPasteImporter[] = createBuiltinImporters(getPasteHost);
const BUILTIN_SET: ReadonlySet<PasteImporter> = new Set(BUILTIN_IMPORTERS);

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

/**
 * Tries every registered paste importer in priority order.
 * Accepts an optional explicit `host` override; warns when no host is available.
 * Returns `true` if an importer claimed the content (including when it shows an error toast).
 */
export async function tryImportDiagram(
  text: string,
  at: Point,
  html?: string,
  host?: PasteHost
): Promise<boolean> {
  if (!text.trim() && !html?.trim()) return false;
  const resolvedHost = host ?? activeHost;
  if (!resolvedHost) {
    console.warn(
      '[diagram-import] No PasteHost registered; call initPasteHost() before importing diagrams.'
    );
  }
  for (const importer of listPasteImporters()) {
    let matched = false;
    try {
      matched = importer.match(text, html);
    } catch (problem) {
      console.warn(`[diagram-import] Importer "${importer.id}" threw in match():`, problem);
      continue;
    }
    if (!matched) continue;
    try {
      const handled = BUILTIN_SET.has(importer)
        ? await (importer as BuiltinPasteImporter).import(text, at, html, resolvedHost ?? undefined)
        : await importer.import(text, at, html);
      if (handled) return true;
    } catch (problem) {
      toast({ text: messageOf(problem), tone: 'problem' });
      return true;
    }
  }
  return false;
}

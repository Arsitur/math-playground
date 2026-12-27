import { validatePluginManifest } from './manifest';
import { APP_VERSION, listPlugins, registerPluginAsync } from './registry';
import type { MathPlaygroundPlugin, PluginRecord } from './types';

export const TRUST_KEY = 'math-playground:plugins-trusted';
export const MAX_PLUGIN_FILE_BYTES = 2 * 1024 * 1024;
export const ALLOWED_PLUGIN_EXTENSIONS = ['.js', '.mjs'] as const;

export type PluginLoadResult =
  | { ok: true; record: PluginRecord }
  | { ok: false; error: string };

/** Returns whether the user has explicitly acknowledged the local plugin trust warning. */
export function hasAcceptedPluginTrust(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(TRUST_KEY) === 'true';
  } catch {
    return false;
  }
}

/** Persists the user's explicit acknowledgement of the local plugin trust warning. */
export function acceptPluginTrust(): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(TRUST_KEY, 'true');
  } catch {
    // Ignore storage failures (e.g. private browsing / restricted environments).
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Extracts a plugin candidate from an ES module namespace object.
 * Supports `export default plugin`, `export const plugin = ...`, or named manifest + `setup` exports.
 */
export function extractPluginExport(mod: unknown): MathPlaygroundPlugin | undefined {
  if (!isRecord(mod)) return undefined;

  if (isRecord(mod.default) && typeof mod.default.setup === 'function') {
    return mod.default as unknown as MathPlaygroundPlugin;
  }
  if (isRecord(mod.plugin) && typeof mod.plugin.setup === 'function') {
    return mod.plugin as unknown as MathPlaygroundPlugin;
  }
  if (typeof mod.setup === 'function') {
    return {
      id: mod.id,
      name: mod.name,
      version: mod.version,
      description: mod.description,
      author: mod.author,
      minAppVersion: mod.minAppVersion,
      setup: mod.setup
    } as unknown as MathPlaygroundPlugin;
  }

  return undefined;
}

function hasAllowedExtension(filename: string): boolean {
  const lower = filename.toLowerCase();
  return ALLOWED_PLUGIN_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/**
 * Loads, validates, and registers a local `.js` / `.mjs` plugin file via a temporary blob URL.
 * Always revokes the blob URL in a `finally` block.
 */
export async function loadPluginFromFile(file: File): Promise<PluginLoadResult> {
  if (!hasAllowedExtension(file.name)) {
    return {
      ok: false,
      error: `Unsupported file type for "${file.name}". Expected a .js or .mjs module.`
    };
  }

  if (file.size === 0) {
    return { ok: false, error: `Plugin file "${file.name}" is empty.` };
  }

  if (file.size > MAX_PLUGIN_FILE_BYTES) {
    return {
      ok: false,
      error: `Plugin file "${file.name}" exceeds the ${MAX_PLUGIN_FILE_BYTES / (1024 * 1024)} MiB size limit.`
    };
  }

  let mod: unknown;
  const source = await file.text();
  const blob = new Blob([source], { type: 'text/javascript' });
  const url = URL.createObjectURL(blob);
  try {
    mod = await import(/* @vite-ignore */ url);
  } catch (problem) {
    const message = problem instanceof Error ? problem.message : String(problem);
    return { ok: false, error: `Failed to import "${file.name}": ${message}` };
  } finally {
    URL.revokeObjectURL(url);
  }

  const candidate = extractPluginExport(mod);
  if (!candidate) {
    return {
      ok: false,
      error: `Module "${file.name}" does not export a plugin (expected default export, named "plugin", or named manifest + "setup").`
    };
  }

  const validation = validatePluginManifest(candidate, APP_VERSION);
  if (!validation.ok) {
    return { ok: false, error: validation.error };
  }

  const ok = await registerPluginAsync(candidate);
  const record = listPlugins().find((p) => p.id === validation.manifest.id);
  if (!ok) {
    return {
      ok: false,
      error: record?.error ?? `Plugin "${validation.manifest.id}" could not be registered (duplicate ID or aborted).`
    };
  }

  return {
    ok: true,
    record: record ?? {
      ...validation.manifest,
      enabled: true,
      status: 'enabled'
    }
  };
}

import { Cell } from '../board/cell';
import { Page, type Example } from '../examples/page';
import { registerExampleShelf } from '../examples/shelves';
import { registerCommand, type Command } from '../ui/commands';
import { registerPasteImporter, type PasteImporter } from '../ui/diagram-import';
import { validatePluginManifest } from './manifest';
import type { MathPlaygroundPlugin, PluginAPI, PluginRecord } from './types';

export const APP_VERSION = __APP_VERSION__;

/** Reactive revision counter bumped on every plugin state transition. */
export const pluginsRev = new Cell(0);

interface Entry {
  plugin: MathPlaygroundPlugin;
  record: PluginRecord;
  disposeAll: () => void;
  generation: number;
}

const entries = new Map<string, Entry>();
let nextGeneration = 1;

const bump = (): void => {
  pluginsRev.set(pluginsRev.get() + 1);
};

const toMessage = (problem: unknown): string =>
  problem instanceof Error ? problem.message : String(problem);

const isPromiseLike = (value: unknown): value is PromiseLike<unknown> =>
  (typeof value === 'object' || typeof value === 'function') &&
  value !== null &&
  typeof (value as PromiseLike<unknown>).then === 'function';

function runDisposers(disposers: (() => void)[]): void {
  const snapshot = disposers.splice(0);
  for (const dispose of snapshot.reverse()) {
    try {
      dispose();
    } catch {
      // Keep running remaining disposers during rollback/unload.
    }
  }
}

function makeSafeCommand(pluginId: string, command: Command): Command {
  return {
    ...command,
    run: () => {
      try {
        command.run();
      } catch (problem) {
        console.warn(`[plugin:${pluginId}] command "${command.id}" threw:`, problem);
      }
    },
    when: command.when
      ? () => {
          try {
            return Boolean(command.when!());
          } catch (problem) {
            console.warn(`[plugin:${pluginId}] command "${command.id}".when threw:`, problem);
            return false;
          }
        }
      : undefined
  };
}

function makeSafeImporter(pluginId: string, importer: PasteImporter): PasteImporter {
  return {
    ...importer,
    match: (text, html) => {
      try {
        return Boolean(importer.match(text, html));
      } catch (problem) {
        console.warn(`[plugin:${pluginId}] importer "${importer.id}".match threw:`, problem);
        return false;
      }
    },
    import: async (text, at, html) => {
      try {
        return Boolean(await importer.import(text, at, html));
      } catch (problem) {
        console.warn(`[plugin:${pluginId}] importer "${importer.id}".import threw:`, problem);
        return false;
      }
    }
  };
}

function makeSafeExample(pluginId: string, example: Example): Example {
  return {
    ...example,
    draw: (page) => {
      try {
        example.draw(page);
      } catch (problem) {
        console.warn(`[plugin:${pluginId}] example "${example.id}".draw threw:`, problem);
      }
    }
  };
}

function createScopedApi(pluginId: string): { api: PluginAPI; disposeAll: () => void } {
  let active = true;
  const disposers: (() => void)[] = [];

  const assertActive = (): void => {
    if (!active) throw new Error('Plugin API handle is disposed.');
  };

  const track = (dispose: () => void): (() => void) => {
    disposers.push(dispose);
    return dispose;
  };

  const api: PluginAPI = {
    version: APP_VERSION,
    registerCommand: (command: Command) => {
      assertActive();
      return track(registerCommand(makeSafeCommand(pluginId, command)));
    },
    registerPasteImporter: (importer: PasteImporter) => {
      assertActive();
      return track(registerPasteImporter(makeSafeImporter(pluginId, importer)));
    },
    registerExampleShelf: (title: string, examples: readonly Example[]) => {
      assertActive();
      const safeExamples = examples.map((example) => makeSafeExample(pluginId, example));
      return track(registerExampleShelf(title, safeExamples));
    },
    onDispose: (cleanup: () => void) => {
      assertActive();
      disposers.push(cleanup);
    }
  };

  const disposeAll = (): void => {
    active = false;
    runDisposers(disposers);
  };

  return { api, disposeAll };
}

function activateEntry(entry: Entry): { accepted: boolean; done: Promise<boolean> } {
  const { api, disposeAll } = createScopedApi(entry.record.id);
  const gen = ++nextGeneration;
  entry.generation = gen;
  entry.disposeAll = disposeAll;
  delete entry.record.error;

  let result: void | Promise<void>;
  try {
    result = entry.plugin.setup(api);
  } catch (problem) {
    disposeAll();
    entry.record.status = 'error';
    entry.record.enabled = false;
    entry.record.error = toMessage(problem);
    bump();
    return { accepted: false, done: Promise.resolve(false) };
  }

  if (isPromiseLike(result)) {
    entry.record.status = 'loading';
    entry.record.enabled = false;
    bump();

    const done = Promise.resolve(result).then(
      () => {
        if (entries.get(entry.record.id) !== entry || entry.generation !== gen || entry.record.status !== 'loading') {
          disposeAll();
          return false;
        }
        entry.record.status = 'enabled';
        entry.record.enabled = true;
        delete entry.record.error;
        bump();
        return true;
      },
      (problem) => {
        disposeAll();
        if (entries.get(entry.record.id) === entry && entry.generation === gen && entry.record.status === 'loading') {
          entry.record.status = 'error';
          entry.record.enabled = false;
          entry.record.error = toMessage(problem);
          bump();
        }
        return false;
      }
    );

    return { accepted: true, done };
  }

  entry.record.status = 'enabled';
  entry.record.enabled = true;
  delete entry.record.error;
  bump();
  return { accepted: true, done: Promise.resolve(true) };
}

function startRegistration(plugin: MathPlaygroundPlugin): { accepted: boolean; done: Promise<boolean> } {
  const validation = validatePluginManifest(plugin, APP_VERSION);
  if (!validation.ok) {
    console.warn('[plugin] rejected invalid plugin manifest:', validation.error);
    return { accepted: false, done: Promise.resolve(false) };
  }

  const { manifest } = validation;
  if (entries.has(manifest.id)) {
    return { accepted: false, done: Promise.resolve(false) };
  }

  const entry: Entry = {
    plugin,
    record: {
      ...manifest,
      enabled: false,
      status: 'loading'
    },
    disposeAll: () => {},
    generation: 0
  };
  entries.set(manifest.id, entry);
  return activateEntry(entry);
}

/**
 * Validates, registers, and activates a plugin with full fault isolation.
 * Invalid manifests and duplicate IDs are rejected cleanly without polluting registries.
 * Returns `true` if sync setup succeeded or async setup started; `false` otherwise.
 */
export function registerPlugin(plugin: MathPlaygroundPlugin): boolean {
  return startRegistration(plugin).accepted;
}

/**
 * Validates, registers, and activates a plugin, awaiting async `setup(api)` settlement.
 * Returns `true` only if the plugin reached `enabled` status.
 */
export function registerPluginAsync(plugin: MathPlaygroundPlugin): Promise<boolean> {
  return startRegistration(plugin).done;
}

/**
 * Enables or disables an already-registered plugin.
 * Disabling aborts any mid-flight async setup, locks the old API handle, and runs all disposers.
 */
export function setPluginEnabled(id: string, enabled: boolean): boolean {
  const entry = entries.get(id);
  if (!entry) return false;

  if (!enabled) {
    if (entry.record.status === 'disabled') return true;
    entry.generation = ++nextGeneration;
    entry.disposeAll();
    entry.record.status = 'disabled';
    entry.record.enabled = false;
    delete entry.record.error;
    bump();
    return true;
  }

  if (entry.record.status === 'enabled' || entry.record.status === 'loading') return true;
  return activateEntry(entry).accepted;
}

/** Disables and removes a plugin, aborting any mid-flight setup and running all disposers cleanly. */
export function unregisterPlugin(id: string): boolean {
  const entry = entries.get(id);
  if (!entry) return false;
  entry.generation = ++nextGeneration;
  entry.disposeAll();
  entries.delete(id);
  bump();
  return true;
}

/** Reactive snapshot list of all registered plugins (enabled, disabled, loading, and errored). */
export function listPlugins(): readonly PluginRecord[] {
  pluginsRev.get();
  return [...entries.values()].map((entry) => ({ ...entry.record }));
}

/** Clears all registered plugins and runs every disposer. Intended for unit tests. */
export function resetPluginsForTests(): void {
  for (const entry of entries.values()) {
    entry.generation = ++nextGeneration;
    entry.disposeAll();
  }
  entries.clear();
  bump();
}

/** Public surface attached to `window.MathPlayground` for browser extensions and community scripts. */
export function attachGlobalApi(): void {
  if (typeof window === 'undefined') return;
  (window as unknown as { MathPlayground?: unknown }).MathPlayground = {
    version: APP_VERSION,
    registerPlugin,
    registerPluginAsync,
    setPluginEnabled,
    unregisterPlugin,
    listPlugins,
    registerPasteImporter,
    Page
  };
}

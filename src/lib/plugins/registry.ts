import { Page, type Example } from '../examples/page';
import { registerExampleShelf } from '../examples/shelves';
import { registerCommand, type Command } from '../ui/commands';
import { registerPasteImporter, type PasteImporter } from '../ui/diagram-import';
import type { MathPlaygroundPlugin, PluginAPI, PluginRecord } from './types';

export const APP_VERSION = __APP_VERSION__;

interface Entry {
  record: PluginRecord;
  disposers: (() => void)[];
}

const entries = new Map<string, Entry>();

/**
 * Registers and activates a plugin with full fault isolation.
 * Duplicate IDs are rejected cleanly. Returns `true` if the plugin loaded successfully.
 */
export function registerPlugin(plugin: MathPlaygroundPlugin): boolean {
  if (!plugin.id || entries.has(plugin.id)) return false;
  const disposers: (() => void)[] = [];
  const track = (dispose: () => void): (() => void) => {
    disposers.push(dispose);
    return dispose;
  };

  const api: PluginAPI = {
    version: APP_VERSION,
    registerCommand: (command: Command) => track(registerCommand(command)),
    registerPasteImporter: (importer: PasteImporter) => track(registerPasteImporter(importer)),
    registerExampleShelf: (title: string, examples: readonly Example[]) =>
      track(registerExampleShelf(title, examples)),
    onDispose: (cleanup: () => void) => {
      disposers.push(cleanup);
    }
  };

  try {
    plugin.setup(api);
    entries.set(plugin.id, {
      record: {
        id: plugin.id,
        name: plugin.name,
        version: plugin.version,
        description: plugin.description,
        author: plugin.author,
        enabled: true
      },
      disposers
    });
    return true;
  } catch (problem) {
    // Clean up anything registered before setup() threw so half-loaded plugins leave no residue.
    for (const dispose of disposers.reverse()) {
      try {
        dispose();
      } catch {
        // Ignore cleanup errors during rollback.
      }
    }
    entries.set(plugin.id, {
      record: {
        id: plugin.id,
        name: plugin.name,
        version: plugin.version,
        description: plugin.description,
        author: plugin.author,
        enabled: false,
        error: problem instanceof Error ? problem.message : String(problem)
      },
      disposers: []
    });
    return false;
  }
}

/** Disables and removes a plugin, running all of its registered disposers cleanly. */
export function unregisterPlugin(id: string): boolean {
  const entry = entries.get(id);
  if (!entry) return false;
  for (const dispose of entry.disposers.reverse()) {
    try {
      dispose();
    } catch {
      // Keep running remaining disposers.
    }
  }
  entries.delete(id);
  return true;
}

/** Snapshot list of all registered plugins (enabled and failed). */
export function listPlugins(): readonly PluginRecord[] {
  return [...entries.values()].map((entry) => ({ ...entry.record }));
}

/** Public surface attached to `window.MathPlayground` for browser extensions and community scripts. */
export function attachGlobalApi(): void {
  if (typeof window === 'undefined') return;
  (window as unknown as { MathPlayground?: unknown }).MathPlayground = {
    version: APP_VERSION,
    registerPlugin,
    unregisterPlugin,
    listPlugins,
    registerPasteImporter,
    Page
  };
}

import type { Example } from '../examples/page';
import type { Command } from '../ui/commands';
import type { PasteImporter } from '../ui/diagram-import';

/** What a community or local plugin receives inside `setup(api)`. */
export interface PluginAPI {
  readonly version: string;
  /** Adds a command to the `/` command palette and keyboard shortcuts. */
  registerCommand(command: Command): () => void;
  /** Adds a custom `Ctrl+V` paste importer (e.g. a new diagram format). */
  registerPasteImporter(importer: PasteImporter): () => void;
  /** Adds a shelf of interactive example boards to the Examples page. */
  registerExampleShelf(title: string, examples: readonly Example[]): () => void;
  /** Registers any custom cleanup callback to run when the plugin is unregistered. */
  onDispose(cleanup: () => void): void;
}

/** Public contract for a Math Playground plugin. */
export interface MathPlaygroundPlugin {
  id: string;
  name: string;
  version: string;
  description?: string;
  author?: string;
  setup(api: PluginAPI): void;
}

/** Read-only summary of a registered plugin (or one that failed to load). */
export interface PluginRecord {
  id: string;
  name: string;
  version: string;
  description?: string;
  author?: string;
  enabled: boolean;
  error?: string;
}

import { describe, expect, it } from 'vitest';
import { allShelves, findExample } from '../../../src/lib/examples';
import { listPlugins, registerPlugin, unregisterPlugin } from '../../../src/lib/plugins/registry';
import { findCommand } from '../../../src/lib/ui/commands';
import { listPasteImporters } from '../../../src/lib/ui/diagram-import';

describe('plugin registry', () => {
  it('registers commands, paste importers, and example shelves and cleans them all on unregister', () => {
    const id = 'test.plugin.full';
    let disposed = false;

    const ok = registerPlugin({
      id,
      name: 'Test Plugin',
      version: '0.1.0',
      setup(api) {
        api.registerCommand({ id: 'test.plugin.cmd', label: 'Plugin cmd', run: () => {} });
        api.registerPasteImporter({
          id: 'test.plugin.paste',
          match: () => false,
          import: async () => false
        });
        api.registerExampleShelf('Community test', [
          {
            id: 'community-test-ex',
            title: 'Sample',
            topic: 'Demo',
            about: 'From a plugin',
            face: '1+1',
            draw: () => {}
          }
        ]);
        api.onDispose(() => {
          disposed = true;
        });
      }
    });

    expect(ok).toBe(true);
    expect(listPlugins().find((p) => p.id === id)?.enabled).toBe(true);
    expect(findCommand('test.plugin.cmd')).toBeDefined();
    expect(listPasteImporters().some((i) => i.id === 'test.plugin.paste')).toBe(true);
    expect(allShelves().some((s) => s.title === 'Community test')).toBe(true);
    expect(findExample('community-test-ex')?.title).toBe('Sample');

    // Duplicate registration is rejected.
    expect(
      registerPlugin({ id, name: 'Dup', version: '0.2.0', setup: () => {} })
    ).toBe(false);

    expect(unregisterPlugin(id)).toBe(true);
    expect(disposed).toBe(true);
    expect(findCommand('test.plugin.cmd')).toBeUndefined();
    expect(listPasteImporters().some((i) => i.id === 'test.plugin.paste')).toBe(false);
    expect(allShelves().some((s) => s.title === 'Community test')).toBe(false);
    expect(findExample('community-test-ex')).toBeUndefined();
  });

  it('isolates plugin errors and rolls back partial registrations', () => {
    const id = 'test.plugin.broken';
    const ok = registerPlugin({
      id,
      name: 'Broken',
      version: '0.0.1',
      setup(api) {
        api.registerCommand({ id: 'test.plugin.partial', label: 'Partial', run: () => {} });
        throw new Error('Boom during setup');
      }
    });

    expect(ok).toBe(false);
    const record = listPlugins().find((p) => p.id === id);
    expect(record?.enabled).toBe(false);
    expect(record?.error).toContain('Boom during setup');
    expect(findCommand('test.plugin.partial')).toBeUndefined();

    unregisterPlugin(id);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { allShelves, findExample } from '../../../src/lib/examples';
import { Page } from '../../../src/lib/examples/page';
import { extractPluginExport } from '../../../src/lib/plugins/loader';
import {
  attachGlobalApi,
  listPlugins,
  pluginsRev,
  registerPlugin,
  registerPluginAsync,
  resetPluginsForTests,
  setPluginEnabled,
  unregisterPlugin
} from '../../../src/lib/plugins/registry';
import type { PluginAPI } from '../../../src/lib/plugins/types';
import { findCommand, possible, run } from '../../../src/lib/ui/commands';
import { listPasteImporters } from '../../../src/lib/ui/diagram-import';

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('plugin registry', () => {
  beforeEach(() => {
    resetPluginsForTests();
  });

  it('registers commands, paste importers, and example shelves and cleans them all on unregister', () => {
    const id = 'test.plugin.full';
    let disposed = false;
    const revBefore = pluginsRev.get();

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
    expect(pluginsRev.get()).toBeGreaterThan(revBefore);
    const record = listPlugins().find((p) => p.id === id);
    expect(record?.enabled).toBe(true);
    expect(record?.status).toBe('enabled');
    expect(findCommand('test.plugin.cmd')).toBeDefined();
    expect(listPasteImporters().some((i) => i.id === 'test.plugin.paste')).toBe(true);
    expect(allShelves().some((s) => s.title === 'Community test')).toBe(true);
    expect(findExample('community-test-ex')?.title).toBe('Sample');

    // Duplicate registration is rejected.
    expect(registerPlugin({ id, name: 'Dup', version: '0.2.0', setup: () => {} })).toBe(false);

    expect(unregisterPlugin(id)).toBe(true);
    expect(disposed).toBe(true);
    expect(findCommand('test.plugin.cmd')).toBeUndefined();
    expect(listPasteImporters().some((i) => i.id === 'test.plugin.paste')).toBe(false);
    expect(allShelves().some((s) => s.title === 'Community test')).toBe(false);
    expect(findExample('community-test-ex')).toBeUndefined();
  });

  it('rejects invalid manifests without polluting registries or calling setup()', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const setup = vi.fn();

    expect(
      registerPlugin({
        id: 'INVALID ID',
        name: 'Bad',
        version: 'nope',
        setup
      })
    ).toBe(false);

    expect(setup).not.toHaveBeenCalled();
    expect(listPlugins()).toHaveLength(0);
    warn.mockRestore();
  });

  it('isolates sync setup errors, rolls back partial registrations, and locks disposed API', () => {
    const id = 'test.plugin.broken';
    let capturedApi!: PluginAPI;

    const ok = registerPlugin({
      id,
      name: 'Broken',
      version: '0.0.1',
      setup(api) {
        capturedApi = api;
        api.registerCommand({ id: 'test.plugin.partial', label: 'Partial', run: () => {} });
        throw new Error('Boom during setup');
      }
    });

    expect(ok).toBe(false);
    const record = listPlugins().find((p) => p.id === id);
    expect(record?.enabled).toBe(false);
    expect(record?.status).toBe('error');
    expect(record?.error).toContain('Boom during setup');
    expect(findCommand('test.plugin.partial')).toBeUndefined();

    expect(() =>
      capturedApi.registerCommand({ id: 'test.plugin.late', label: 'Late', run: () => {} })
    ).toThrow('Plugin API handle is disposed.');
    expect(() => capturedApi.onDispose(() => {})).toThrow('Plugin API handle is disposed.');
    expect(findCommand('test.plugin.late')).toBeUndefined();
  });

  it('toggles plugins off and back on cleanly while locking the old API handle', () => {
    const id = 'test.plugin.toggle';
    let oldApi!: PluginAPI;
    let setupCount = 0;

    expect(
      registerPlugin({
        id,
        name: 'Toggle',
        version: '1.0.0',
        setup(api) {
          setupCount++;
          if (setupCount === 1) oldApi = api;
          api.registerCommand({ id: 'test.plugin.toggle.cmd', label: 'Toggle Cmd', run: () => {} });
        }
      })
    ).toBe(true);

    expect(findCommand('test.plugin.toggle.cmd')).toBeDefined();
    expect(setPluginEnabled(id, false)).toBe(true);
    expect(listPlugins().find((p) => p.id === id)).toMatchObject({
      enabled: false,
      status: 'disabled'
    });
    expect(findCommand('test.plugin.toggle.cmd')).toBeUndefined();
    expect(() => oldApi.onDispose(() => {})).toThrow('Plugin API handle is disposed.');

    expect(setPluginEnabled(id, true)).toBe(true);
    expect(listPlugins().find((p) => p.id === id)).toMatchObject({
      enabled: true,
      status: 'enabled'
    });
    expect(findCommand('test.plugin.toggle.cmd')).toBeDefined();
    expect(setupCount).toBe(2);
    expect(setPluginEnabled('does.not.exist', false)).toBe(false);
  });

  it('handles async setup success, rejection rollback, and zero unhandled rejections', async () => {
    const okGate = deferred();
    const okPromise = registerPluginAsync({
      id: 'test.plugin.async.ok',
      name: 'Async OK',
      version: '1.0.0',
      async setup(api) {
        api.registerCommand({ id: 'test.async.cmd', label: 'Async', run: () => {} });
        await okGate.promise;
      }
    });

    expect(listPlugins().find((p) => p.id === 'test.plugin.async.ok')).toMatchObject({
      enabled: false,
      status: 'loading'
    });

    okGate.resolve();
    expect(await okPromise).toBe(true);
    expect(listPlugins().find((p) => p.id === 'test.plugin.async.ok')).toMatchObject({
      enabled: true,
      status: 'enabled'
    });

    const failGate = deferred();
    let failDisposed = false;
    const failPromise = registerPluginAsync({
      id: 'test.plugin.async.fail',
      name: 'Async Fail',
      version: '1.0.0',
      async setup(api) {
        api.registerCommand({ id: 'test.async.fail.cmd', label: 'Fail', run: () => {} });
        api.onDispose(() => {
          failDisposed = true;
        });
        await failGate.promise;
      }
    });

    failGate.reject(new Error('Async kaboom'));
    expect(await failPromise).toBe(false);
    expect(failDisposed).toBe(true);
    expect(findCommand('test.async.fail.cmd')).toBeUndefined();
    expect(listPlugins().find((p) => p.id === 'test.plugin.async.fail')).toMatchObject({
      enabled: false,
      status: 'error',
      error: 'Async kaboom'
    });
  });

  it('aborts mid-flight async setup on disable or unregister and rolls back cleanly', async () => {
    // Abort via setPluginEnabled(false)
    const disableGate = deferred();
    let disableDisposed = false;
    let disableLateError: unknown;
    const disablePromise = registerPluginAsync({
      id: 'test.plugin.async.disable',
      name: 'Async Disable',
      version: '1.0.0',
      async setup(api) {
        api.registerCommand({ id: 'test.async.disable.cmd', label: 'Dis', run: () => {} });
        api.onDispose(() => {
          disableDisposed = true;
        });
        await disableGate.promise;
        try {
          api.registerCommand({ id: 'test.async.disable.late', label: 'Late', run: () => {} });
        } catch (err) {
          disableLateError = err;
        }
      }
    });

    expect(setPluginEnabled('test.plugin.async.disable', false)).toBe(true);
    expect(disableDisposed).toBe(true);
    disableGate.resolve();
    expect(await disablePromise).toBe(false);
    expect(disableLateError).toBeInstanceOf(Error);
    expect(findCommand('test.async.disable.cmd')).toBeUndefined();
    expect(findCommand('test.async.disable.late')).toBeUndefined();
    expect(listPlugins().find((p) => p.id === 'test.plugin.async.disable')).toMatchObject({
      enabled: false,
      status: 'disabled'
    });

    // Abort via unregisterPlugin()
    const unregGate = deferred();
    let unregDisposed = false;
    const unregPromise = registerPluginAsync({
      id: 'test.plugin.async.unreg',
      name: 'Async Unreg',
      version: '1.0.0',
      async setup(api) {
        api.registerCommand({ id: 'test.async.unreg.cmd', label: 'Unreg', run: () => {} });
        api.onDispose(() => {
          unregDisposed = true;
        });
        await unregGate.promise;
      }
    });

    expect(unregisterPlugin('test.plugin.async.unreg')).toBe(true);
    expect(unregDisposed).toBe(true);
    unregGate.reject(new Error('Should be ignored after unregister'));
    expect(await unregPromise).toBe(false);
    expect(listPlugins().find((p) => p.id === 'test.plugin.async.unreg')).toBeUndefined();
  });

  it('wraps plugin runtime callbacks in try/catch for fault isolation', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    registerPlugin({
      id: 'test.plugin.throws',
      name: 'Runtime Thrower',
      version: '1.0.0',
      setup(api) {
        api.registerCommand({
          id: 'test.throw.run',
          label: 'Throw Run',
          run: () => {
            throw new Error('run boom');
          }
        });
        api.registerCommand({
          id: 'test.throw.when',
          label: 'Throw When',
          when: () => {
            throw new Error('when boom');
          },
          run: () => {}
        });
        api.registerPasteImporter({
          id: 'test.throw.importer',
          match: () => {
            throw new Error('match boom');
          },
          import: async () => {
            throw new Error('import boom');
          }
        });
        api.registerExampleShelf('Throwing shelf', [
          {
            id: 'test-throw-example',
            title: 'Boom',
            topic: 'Fault',
            about: 'Throws in draw',
            face: '0',
            draw: () => {
              throw new Error('draw boom');
            }
          }
        ]);
      }
    });

    expect(() => run('test.throw.run')).not.toThrow();
    const whenCmd = findCommand('test.throw.when')!;
    expect(possible(whenCmd)).toBe(false);

    const importer = listPasteImporters().find((i) => i.id === 'test.throw.importer')!;
    expect(importer.match('x')).toBe(false);
    expect(await importer.import('x', { x: 0, y: 0 })).toBe(false);

    const ex = findExample('test-throw-example')!;
    expect(() => ex.draw(new Page())).not.toThrow();

    warn.mockRestore();
  });

  it('extracts plugin exports and attaches extended global API', () => {
    const pluginObj = { id: 'ex.one', name: 'One', version: '1.0.0', setup: () => {} };
    expect(extractPluginExport({ default: pluginObj })).toBe(pluginObj);
    expect(extractPluginExport({ plugin: pluginObj })).toBe(pluginObj);
    expect(extractPluginExport(pluginObj)).toMatchObject({ id: 'ex.one', name: 'One', version: '1.0.0' });
    expect(extractPluginExport({ nope: 123 })).toBeUndefined();
    expect(extractPluginExport(null)).toBeUndefined();

    const prevWindow = (globalThis as { window?: unknown }).window;
    const fakeWindow: { MathPlayground?: Record<string, unknown> } = {};
    (globalThis as { window?: unknown }).window = fakeWindow;
    try {
      attachGlobalApi();
      expect(typeof fakeWindow.MathPlayground?.registerPlugin).toBe('function');
      expect(typeof fakeWindow.MathPlayground?.registerPluginAsync).toBe('function');
      expect(typeof fakeWindow.MathPlayground?.setPluginEnabled).toBe('function');
      expect(typeof fakeWindow.MathPlayground?.unregisterPlugin).toBe('function');
      expect(typeof fakeWindow.MathPlayground?.listPlugins).toBe('function');
    } finally {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  });
});

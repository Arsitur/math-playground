import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  acceptPluginTrust,
  extractPluginExport,
  hasAcceptedPluginTrust,
  loadPluginFromFile,
  MAX_PLUGIN_FILE_BYTES,
  TRUST_KEY
} from '../../../src/lib/plugins/loader';
import { resetPluginsForTests } from '../../../src/lib/plugins/registry';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return [...store.keys()][index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    }
  };
}

describe('plugin loader', () => {
  let prevStorage: unknown;

  beforeEach(() => {
    prevStorage = (globalThis as { localStorage?: unknown }).localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: createMemoryStorage()
    });
    resetPluginsForTests();
  });

  afterEach(() => {
    if (prevStorage === undefined) {
      delete (globalThis as { localStorage?: unknown }).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        writable: true,
        value: prevStorage
      });
    }
    vi.restoreAllMocks();
  });

  it('tracks one-time plugin trust acceptance in localStorage', () => {
    expect(hasAcceptedPluginTrust()).toBe(false);

    acceptPluginTrust();
    expect(localStorage.getItem(TRUST_KEY)).toBe('true');
    expect(hasAcceptedPluginTrust()).toBe(true);
  });

  it('returns false gracefully when localStorage is unavailable or throws', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: {
        getItem() {
          throw new Error('storage blocked');
        },
        setItem() {
          throw new Error('storage blocked');
        }
      }
    });

    expect(hasAcceptedPluginTrust()).toBe(false);
    expect(() => acceptPluginTrust()).not.toThrow();
  });

  it('extracts default export, named plugin export, and named manifest + setup exports', () => {
    const pluginObj = {
      id: 'community.demo',
      name: 'Demo Plugin',
      version: '1.0.0',
      description: 'Adds a demo command.',
      author: 'Community',
      setup: () => {}
    };

    expect(extractPluginExport({ default: pluginObj })).toBe(pluginObj);
    expect(extractPluginExport({ plugin: pluginObj })).toBe(pluginObj);

    const fromNamed = extractPluginExport({
      id: 'community.named',
      name: 'Named Plugin',
      version: '0.2.0',
      description: 'Named exports.',
      author: 'Author',
      minAppVersion: '0.1.0',
      setup: pluginObj.setup
    });
    expect(fromNamed).toMatchObject({
      id: 'community.named',
      name: 'Named Plugin',
      version: '0.2.0',
      description: 'Named exports.',
      author: 'Author',
      minAppVersion: '0.1.0',
      setup: pluginObj.setup
    });
  });

  it('returns undefined for invalid module exports', () => {
    expect(extractPluginExport(null)).toBeUndefined();
    expect(extractPluginExport(undefined)).toBeUndefined();
    expect(extractPluginExport('not-an-object')).toBeUndefined();
    expect(extractPluginExport([])).toBeUndefined();
    expect(extractPluginExport({ default: { id: 'x', name: 'Missing setup', version: '1.0.0' } })).toBeUndefined();
    expect(extractPluginExport({ plugin: { setup: 'not-a-function' } })).toBeUndefined();
    expect(extractPluginExport({ foo: 'bar' })).toBeUndefined();
  });

  it('rejects unsupported file extensions without creating a blob URL', async () => {
    const createObjectURL = vi.spyOn(URL, 'createObjectURL');

    const txt = new File(['export default {}'], 'evil.txt', { type: 'text/plain' });
    const resTxt = await loadPluginFromFile(txt);
    expect(resTxt.ok).toBe(false);
    if (!resTxt.ok) {
      expect(resTxt.error).toContain('Unsupported file type');
      expect(resTxt.error).toContain('.js or .mjs');
    }

    const html = new File(['<script></script>'], 'plugin.html', { type: 'text/html' });
    const resHtml = await loadPluginFromFile(html);
    expect(resHtml.ok).toBe(false);
    if (!resHtml.ok) {
      expect(resHtml.error).toContain('Unsupported file type');
    }

    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it('rejects empty and oversized .js/.mjs files without creating a blob URL', async () => {
    const createObjectURL = vi.spyOn(URL, 'createObjectURL');

    const empty = new File([], 'empty.mjs', { type: 'text/javascript' });
    const resEmpty = await loadPluginFromFile(empty);
    expect(resEmpty.ok).toBe(false);
    if (!resEmpty.ok) {
      expect(resEmpty.error).toContain('empty');
    }

    const bigContent = new Uint8Array(MAX_PLUGIN_FILE_BYTES + 1);
    const oversized = new File([bigContent], 'huge.js', { type: 'text/javascript' });
    const resBig = await loadPluginFromFile(oversized);
    expect(resBig.ok).toBe(false);
    if (!resBig.ok) {
      expect(resBig.error).toContain('size limit');
    }

    expect(createObjectURL).not.toHaveBeenCalled();
  });
});

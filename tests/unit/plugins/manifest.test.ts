import { describe, expect, it } from 'vitest';
import { compareSemverCore, validatePluginManifest } from '../../../src/lib/plugins/manifest';

const basePlugin = () => ({
  id: 'acme.cool-plugin_1',
  name: 'Cool Plugin',
  version: '1.0.0',
  setup: () => {}
});

describe('compareSemverCore', () => {
  it('compares major.minor.patch cores cleanly and ignores prerelease/build tags', () => {
    expect(compareSemverCore('0.1.0', '0.1.0-beta.3')).toBe(0);
    expect(compareSemverCore('0.2.0', '0.1.0-beta.3')).toBe(1);
    expect(compareSemverCore('0.1.0', '0.1.1-alpha.1')).toBe(-1);
    expect(compareSemverCore('1.2.3+build.1', '1.2.3')).toBe(0);
    expect(compareSemverCore('2.0.0', '1.9.9')).toBe(1);
    expect(compareSemverCore('not-semver', '1.0.0')).toBeNull();
  });
});

describe('validatePluginManifest', () => {
  it('accepts a minimal valid plugin and preserves optional metadata', () => {
    const res = validatePluginManifest(
      {
        ...basePlugin(),
        name: '  Trimmed Name  ',
        description: 'Does neat math.',
        author: 'Math Lover',
        minAppVersion: '0.1.0'
      },
      '0.1.2'
    );
    expect(res).toEqual({
      ok: true,
      manifest: {
        id: 'acme.cool-plugin_1',
        name: 'Trimmed Name',
        version: '1.0.0',
        description: 'Does neat math.',
        author: 'Math Lover',
        minAppVersion: '0.1.0'
      }
    });
  });

  it('rejects non-object candidates and missing setup()', () => {
    expect(validatePluginManifest(null).ok).toBe(false);
    expect(validatePluginManifest([]).ok).toBe(false);
    expect(validatePluginManifest('plugin').ok).toBe(false);
    expect(validatePluginManifest({ id: 'ok.id', name: 'No Setup', version: '1.0.0' }).ok).toBe(false);
  });

  it('enforces strict id regex /^[a-z0-9][a-z0-9._-]{1,63}$/', () => {
    for (const badId of ['', 'a', 'A.bad', '.leading', '-leading', '_leading', 'has space', 'a'.repeat(65), 'bad/slash']) {
      expect(validatePluginManifest({ ...basePlugin(), id: badId }).ok).toBe(false);
    }
    expect(validatePluginManifest({ ...basePlugin(), id: 'a1' }).ok).toBe(true);
    expect(validatePluginManifest({ ...basePlugin(), id: 'a'.repeat(64) }).ok).toBe(true);
  });

  it('enforces name length and non-emptiness', () => {
    expect(validatePluginManifest({ ...basePlugin(), name: '' }).ok).toBe(false);
    expect(validatePluginManifest({ ...basePlugin(), name: '   ' }).ok).toBe(false);
    expect(validatePluginManifest({ ...basePlugin(), name: 'x'.repeat(81) }).ok).toBe(false);
    expect(validatePluginManifest({ ...basePlugin(), name: 'x'.repeat(80) }).ok).toBe(true);
  });

  it('enforces strict SemVer on version and minAppVersion', () => {
    for (const bad of ['', '1.0', 'v1.0.0', '01.0.0', '1.0.0-']) {
      expect(validatePluginManifest({ ...basePlugin(), version: bad }).ok).toBe(false);
      expect(validatePluginManifest({ ...basePlugin(), minAppVersion: bad }).ok).toBe(false);
    }
    expect(validatePluginManifest({ ...basePlugin(), version: '0.0.1-alpha.1+exp.sha' }).ok).toBe(true);
  });

  it('checks description <= 240 and author <= 80', () => {
    expect(validatePluginManifest({ ...basePlugin(), description: 'd'.repeat(240) }).ok).toBe(true);
    expect(validatePluginManifest({ ...basePlugin(), description: 'd'.repeat(241) }).ok).toBe(false);
    expect(validatePluginManifest({ ...basePlugin(), description: 42 }).ok).toBe(false);

    expect(validatePluginManifest({ ...basePlugin(), author: 'a'.repeat(80) }).ok).toBe(true);
    expect(validatePluginManifest({ ...basePlugin(), author: 'a'.repeat(81) }).ok).toBe(false);
    expect(validatePluginManifest({ ...basePlugin(), author: {} }).ok).toBe(false);
  });

  it('gates minAppVersion against appVersion core including prerelease app versions', () => {
    expect(validatePluginManifest({ ...basePlugin(), minAppVersion: '0.1.0' }, '0.1.0-beta.3').ok).toBe(true);
    expect(validatePluginManifest({ ...basePlugin(), minAppVersion: '0.2.0' }, '0.1.0-beta.3').ok).toBe(false);
    expect(validatePluginManifest({ ...basePlugin(), minAppVersion: '0.1.2' }, '0.1.2').ok).toBe(true);
    expect(validatePluginManifest({ ...basePlugin(), minAppVersion: '0.1.3' }, '0.1.2').ok).toBe(false);
  });
});

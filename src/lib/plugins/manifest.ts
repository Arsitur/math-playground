/** Metadata required (and optional) on every Math Playground plugin manifest. */
export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  description?: string;
  author?: string;
  minAppVersion?: string;
}

export type ManifestValidationResult =
  | { ok: true; manifest: PluginManifest }
  | { ok: false; error: string };

const ID_RE = /^[a-z0-9][a-z0-9._-]{1,63}$/;
const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

const MAX_NAME_LENGTH = 80;
const MAX_DESCRIPTION_LENGTH = 240;
const MAX_AUTHOR_LENGTH = 80;

function parseSemverCore(version: string): readonly [number, number, number] | null {
  const match = SEMVER_RE.exec(version);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/**
 * Compares the `major.minor.patch` core of two strict SemVer strings.
 * Returns `-1` if `a < b`, `0` if equal, `1` if `a > b`, or `null` if either is invalid.
 */
export function compareSemverCore(a: string, b: string): -1 | 0 | 1 | null {
  const coreA = parseSemverCore(a);
  const coreB = parseSemverCore(b);
  if (!coreA || !coreB) return null;
  for (let i = 0; i < 3; i++) {
    if (coreA[i] < coreB[i]) return -1;
    if (coreA[i] > coreB[i]) return 1;
  }
  return 0;
}

/**
 * Strictly validates a plugin candidate object (manifest fields + `setup` function).
 * When `appVersion` is provided and valid SemVer, rejects plugins whose `minAppVersion`
 * core exceeds the running app version core (so e.g. `0.1.0 <= 0.1.0-beta.3`, `0.2.0 > 0.1.0-beta.3`).
 */
export function validatePluginManifest(
  candidate: unknown,
  appVersion?: string
): ManifestValidationResult {
  if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return { ok: false, error: 'Plugin must be an object with manifest metadata and a setup() function.' };
  }

  const obj = candidate as Record<string, unknown>;

  if (typeof obj.id !== 'string' || !ID_RE.test(obj.id)) {
    return {
      ok: false,
      error:
        'Plugin "id" must be 2–64 characters matching /^[a-z0-9][a-z0-9._-]{1,63}$/.'
    };
  }

  if (typeof obj.name !== 'string') {
    return { ok: false, error: 'Plugin "name" must be a non-empty string.' };
  }
  const name = obj.name.trim();
  if (name.length === 0 || obj.name.length > MAX_NAME_LENGTH) {
    return {
      ok: false,
      error: `Plugin "name" must be non-empty and at most ${MAX_NAME_LENGTH} characters.`
    };
  }

  if (typeof obj.version !== 'string' || !SEMVER_RE.test(obj.version)) {
    return { ok: false, error: 'Plugin "version" must be a valid SemVer string (e.g. "1.0.0").' };
  }

  let description: string | undefined;
  if (obj.description !== undefined) {
    if (typeof obj.description !== 'string' || obj.description.length > MAX_DESCRIPTION_LENGTH) {
      return {
        ok: false,
        error: `Plugin "description" must be a string of at most ${MAX_DESCRIPTION_LENGTH} characters.`
      };
    }
    description = obj.description;
  }

  let author: string | undefined;
  if (obj.author !== undefined) {
    if (typeof obj.author !== 'string' || obj.author.length > MAX_AUTHOR_LENGTH) {
      return {
        ok: false,
        error: `Plugin "author" must be a string of at most ${MAX_AUTHOR_LENGTH} characters.`
      };
    }
    author = obj.author;
  }

  let minAppVersion: string | undefined;
  if (obj.minAppVersion !== undefined) {
    if (typeof obj.minAppVersion !== 'string' || !SEMVER_RE.test(obj.minAppVersion)) {
      return {
        ok: false,
        error: 'Plugin "minAppVersion" must be a valid SemVer string (e.g. "0.1.0").'
      };
    }
    if (appVersion !== undefined) {
      const cmp = compareSemverCore(obj.minAppVersion, appVersion);
      if (cmp === 1) {
        return {
          ok: false,
          error: `Plugin requires Math Playground ${obj.minAppVersion} or newer (running ${appVersion}).`
        };
      }
    }
    minAppVersion = obj.minAppVersion;
  }

  if (typeof obj.setup !== 'function') {
    return { ok: false, error: 'Plugin must provide a setup(api) function.' };
  }

  const manifest: PluginManifest = {
    id: obj.id,
    name,
    version: obj.version
  };
  if (description !== undefined) manifest.description = description;
  if (author !== undefined) manifest.author = author;
  if (minAppVersion !== undefined) manifest.minAppVersion = minAppVersion;

  return { ok: true, manifest };
}

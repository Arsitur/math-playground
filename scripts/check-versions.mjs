import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const MIN_TAURI_VERSION = '0.1.2';

function parseNumericSemver(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareSemver(a, b) {
  const pa = parseNumericSemver(a);
  const pb = parseNumericSemver(b);
  if (!pa || !pb) return NaN;
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] - pb[i];
  }
  return 0;
}

function readCargoPackageVersion(toml) {
  const sectionMatch = /^\[package\]\s*$([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(toml);
  const section = sectionMatch ? sectionMatch[1] : toml;
  const versionMatch = /^version\s*=\s*"([^"]+)"/m.exec(section);
  return versionMatch ? versionMatch[1] : null;
}

function readPreviousTauriVersion() {
  try {
    const raw = execFileSync('git', ['show', 'HEAD~1:src-tauri/tauri.conf.json'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const parsed = JSON.parse(raw);
    return typeof parsed?.version === 'string' ? parsed.version : null;
  } catch {
    return null;
  }
}

const errors = [];

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const pkgVersion = pkg?.version;

const cargoToml = readFileSync(join(root, 'src-tauri', 'Cargo.toml'), 'utf8');
const cargoVersion = readCargoPackageVersion(cargoToml);

const tauriConf = JSON.parse(readFileSync(join(root, 'src-tauri', 'tauri.conf.json'), 'utf8'));
const tauriVersion = tauriConf?.version;

const registrySource = readFileSync(join(root, 'src', 'lib', 'plugins', 'registry.ts'), 'utf8');

if (!pkgVersion || pkgVersion !== cargoVersion) {
  errors.push(
    `package.json version (${String(pkgVersion)}) must match src-tauri/Cargo.toml version (${String(cargoVersion)}).`
  );
}

if (typeof tauriVersion !== 'string' || !parseNumericSemver(tauriVersion)) {
  errors.push(
    `src-tauri/tauri.conf.json version (${String(tauriVersion)}) must match /^\\d+\\.\\d+\\.\\d+$/ for WiX MSI builds.`
  );
} else {
  if (compareSemver(tauriVersion, MIN_TAURI_VERSION) < 0) {
    errors.push(
      `src-tauri/tauri.conf.json version (${tauriVersion}) must be >= ${MIN_TAURI_VERSION}.`
    );
  }
  const previous = readPreviousTauriVersion();
  if (previous && parseNumericSemver(previous) && compareSemver(tauriVersion, previous) < 0) {
    errors.push(
      `src-tauri/tauri.conf.json version (${tauriVersion}) regressed below HEAD~1 (${previous}).`
    );
  }
}

if (/export\s+const\s+APP_VERSION\s*=\s*['"`]/.test(registrySource)) {
  errors.push('src/lib/plugins/registry.ts must not hardcode APP_VERSION as a string literal.');
}
if (!/export\s+const\s+APP_VERSION\s*=\s*__APP_VERSION__\s*;/.test(registrySource)) {
  errors.push('src/lib/plugins/registry.ts must export APP_VERSION = __APP_VERSION__.');
}

if (errors.length > 0) {
  for (const err of errors) console.error(`ERROR: ${err}`);
  process.exit(1);
}

console.log(
  `Versions OK: app=${pkgVersion}, cargo=${cargoVersion}, tauri=${tauriVersion}, APP_VERSION=__APP_VERSION__`
);

const INVALID_CHARS = /[\\/:*?"<>|\u0000-\u001f]/g;
const WINDOWS_RESERVED = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;
const MAX_BASE_CHARS = 72;

/** Keeps only ASCII `[A-Za-z0-9_-]` characters so board ids are safe in filenames and keys. */
export function safeId(id: string): string {
  return id.replace(/[^A-Za-z0-9_-]/g, '');
}

/**
 * Produces a cross-platform safe board base name matching the Rust sanitizer.
 * Uses NFC normalization, strips control/forbidden chars, trims dots/spaces,
 * caps length to 72 Unicode scalar values, and guards Windows reserved device names.
 */
export function safeBoardBaseName(name: string): string {
  let clean = name
    .normalize('NFC')
    .replace(INVALID_CHARS, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[.\s]+$/, '');

  clean = [...clean].slice(0, MAX_BASE_CHARS).join('').replace(/[.\s]+$/, '');
  if (!clean) return 'Board';

  const stem = clean.split('.')[0] ?? '';
  if (WINDOWS_RESERVED.test(stem)) {
    clean = [...`Board ${clean}`].slice(0, MAX_BASE_CHARS).join('').replace(/[.\s]+$/, '');
  }
  return clean || 'Board';
}

/** Canonical on-disk board filename shared with the Tauri Rust backend. */
export function diskFileName(name: string, id: string): string {
  return `${safeBoardBaseName(name)} [${safeId(id)}].board.json`;
}

/** True when `filename` is a canonical board file belonging to `id`. */
export function matchesBoardFile(filename: string, id: string): boolean {
  const cleaned = safeId(id);
  return cleaned.length > 0 && filename.endsWith(` [${cleaned}].board.json`);
}

/** Extracts the embedded board id from a canonical filename, or null if not matched. */
export function extractBoardIdFromFilename(filename: string): string | null {
  const match = / \[([A-Za-z0-9_-]+)\]\.board\.json$/.exec(filename);
  return match ? match[1] : null;
}

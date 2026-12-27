import { describe, expect, it } from 'vitest';
import vectors from '../../fixtures/filename-vectors.json';
import {
  diskFileName,
  extractBoardIdFromFilename,
  matchesBoardFile,
  safeBoardBaseName,
  safeId
} from '../../../src/lib/board/filename';

describe('canonical board filenames', () => {
  it.each(vectors.cases)(
    'sanitizes "$name" [$id] -> "$expected"',
    ({ name, id, expected }) => {
      expect(diskFileName(name, id)).toBe(expected);
    }
  );

  it('keeps only ASCII identifier characters in safeId', () => {
    expect(safeId('a/b..c$d!e-f_g9')).toBe('abcde-f_g9');
    expect(safeId('éü🔒')).toBe('');
  });

  it('caps Windows reserved device name prefixing to 72 scalar characters', () => {
    const longReserved = `CON.${'x'.repeat(80)}`;
    const base = safeBoardBaseName(longReserved);
    expect(base.startsWith('Board CON.')).toBe(true);
    expect([...base].length).toBeLessThanOrEqual(72);
  });

  it('matches canonical board files for the same id only', () => {
    expect(matchesBoardFile('Old Name [b42].board.json', 'b42')).toBe(true);
    expect(matchesBoardFile('New Name [b42].board.json', 'b42')).toBe(true);
    expect(matchesBoardFile('Other [b420].board.json', 'b42')).toBe(false);
    expect(matchesBoardFile('Notes.json', 'b42')).toBe(false);
    expect(matchesBoardFile('Empty [].board.json', '$$$')).toBe(false);
  });

  it('extracts board ids from canonical filenames', () => {
    expect(extractBoardIdFromFilename('My Notes [abc-123_XYZ].board.json')).toBe('abc-123_XYZ');
    expect(extractBoardIdFromFilename('dir/Nested [z9].board.json')).toBe('z9');
    expect(extractBoardIdFromFilename('NoSpace[abc].board.json')).toBeNull();
    expect(extractBoardIdFromFilename('Empty [].board.json')).toBeNull();
    expect(extractBoardIdFromFilename('Plain.board.json')).toBeNull();
  });
});

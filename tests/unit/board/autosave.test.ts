import { describe, expect, it } from 'vitest';
import {
  createSyncQueue,
  diskFileName,
  matchesBoardFile
} from '../../../src/lib/board/autosave';

describe('disk auto-save filenames', () => {
  it('produces cross-platform safe filenames containing the board id', () => {
    expect(diskFileName('Calc: Ch. 1 / Limits?', 'abc_123')).toBe(
      'Calc Ch. 1 Limits [abc_123].board.json'
    );
    expect(diskFileName('', 'id-9')).toBe('Untitled [id-9].board.json');
    expect(diskFileName('...hidden', 'x1')).toBe('hidden [x1].board.json');
  });

  it('matches renamed files belonging to the same board id', () => {
    expect(matchesBoardFile('Old Name [b42].board.json', 'b42')).toBe(true);
    expect(matchesBoardFile('New Name [b42].board.json', 'b42')).toBe(true);
    expect(matchesBoardFile('Other [b420].board.json', 'b42')).toBe(false);
    expect(matchesBoardFile('Notes.json', 'b42')).toBe(false);
  });
});

describe('createSyncQueue', () => {
  it('coalesces overlapping writes per board id without dropping the latest save', async () => {
    const calls: string[] = [];
    let releaseFirst: (() => void) | undefined;

    const enqueue = createSyncQueue(async (id) => {
      calls.push(`start:${id}`);
      if (calls.length === 1) {
        await new Promise<void>((resolve) => {
          releaseFirst = resolve;
        });
      }
      calls.push(`end:${id}`);
    });

    const first = enqueue('b1');
    const second = enqueue('b1');
    const third = enqueue('b1');
    await Promise.resolve();
    expect(calls).toEqual(['start:b1']);

    releaseFirst!();
    await Promise.all([first, second, third]);
    // Runs the initial write plus exactly one follow-up pass containing the latest changes.
    expect(calls).toEqual(['start:b1', 'end:b1', 'start:b1', 'end:b1']);
  });
});

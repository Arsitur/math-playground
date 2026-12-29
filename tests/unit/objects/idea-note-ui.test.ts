import { describe, expect, it } from 'vitest';
import { board } from '../../../src/lib/board/current.svelte';
import { draftOf } from '../../../src/lib/board/create';
import type { BoardFile } from '../../../src/lib/board/types';
import '../../../src/lib/objects/idea';
import { clampNoteSize, NOTE_SIZE_MAX, NOTE_SIZE_MIN } from '../../../src/lib/ui/actions';

describe('idea header defaults & custom note size clamping', () => {
  it('gives click-placed idea headers generous default width', () => {
    const empty: BoardFile = {
      v: 1,
      id: 'b-idea',
      name: 'Idea',
      made: 1,
      changed: 1,
      camera: { x: 0, y: 0, z: 1 },
      objects: []
    };
    board.open(empty);
    const draft = draftOf(board, 'idea', undefined, { x: 100, y: 100 });
    expect(draft).not.toBeNull();
    expect(draft!.type).toBe('idea');
    if (draft!.type === 'idea') {
      expect(draft!.style).toBe('header');
      expect(draft!.w).toBeGreaterThanOrEqual(520);
    }
  });

  it('clamps custom note sizes cleanly within [8, 400]', () => {
    expect(clampNoteSize(2)).toBe(NOTE_SIZE_MIN);
    expect(clampNoteSize(8)).toBe(8);
    expect(clampNoteSize(27.6)).toBe(28);
    expect(clampNoteSize(144)).toBe(144);
    expect(clampNoteSize(9999)).toBe(NOTE_SIZE_MAX);
  });
});

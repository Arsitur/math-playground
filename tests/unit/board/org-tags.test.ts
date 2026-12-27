import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cardKey,
  FORMAT,
  Keeper,
  readFile,
  readWhole,
  writeFile,
  type Card,
  type Word
} from '../../../src/lib/board/persist';
import { BoardStore } from '../../../src/lib/board/store.svelte';
import type { BoardFile } from '../../../src/lib/board/types';
import {
  MAX_TAG_LENGTH,
  MAX_TAGS,
  readPinned,
  readTags,
  sanitizeTags as validateSanitizeTags
} from '../../../src/lib/board/validate';
import { MemoryVault } from '../../../src/lib/board/vault';
import { file, knowKinds, rect } from './make';

const mockState = vi.hoisted(() => ({
  vault: null as unknown as MemoryVault,
  board: {
    id: 'other-open',
    loaded: false,
    name: 'Other',
    finish: vi.fn(),
    file: vi.fn(),
    watch: vi.fn(),
    log: { steps: [] as unknown[] }
  },
  keeper: {
    drop: vi.fn(),
    tell: vi.fn(),
    flush: vi.fn(async () => true)
  },
  openBoard: vi.fn(async (_id: string) => {}),
  newBoard: vi.fn(async () => 'fresh-id')
}));

vi.mock('../../../src/lib/board/current.svelte', () => ({
  get vault() {
    return mockState.vault;
  },
  get board() {
    return mockState.board;
  },
  get keeper() {
    return mockState.keeper;
  },
  openBoard: (id: string) => mockState.openBoard(id),
  newBoard: () => mockState.newBoard()
}));

import {
  duplicateBoard,
  listBoards,
  renameBoard,
  sanitizeTags,
  setBoardTags,
  togglePinBoard
} from '../../../src/lib/board/library';

knowKinds();

function makeBoardFile(overrides: Partial<BoardFile> = {}): BoardFile {
  return {
    v: 1,
    id: 'b1',
    name: 'Board One',
    made: 1000,
    changed: 2000,
    camera: { x: 0, y: 0, z: 1 },
    objects: [],
    ...overrides
  };
}

function makeKeeper(vault: MemoryVault) {
  const board = new BoardStore();
  const told: Word[] = [];
  const keeper = new Keeper(board, {
    vault,
    notes: null,
    channel: {
      postMessage: (word: Word) => told.push(word),
      addEventListener: (() => {}) as unknown as BroadcastChannel['addEventListener']
    }
  });
  return { board, keeper, told };
}

describe('validate pinning & tags', () => {
  it('sanitizes tags: trims, collapses spaces, dedupes case-insensitively, skips invalid', () => {
    const cleaned = validateSanitizeTags([
      '  Linear   Algebra  ',
      'linear algebra',
      '',
      '   ',
      42,
      null,
      undefined,
      'Calculus',
      'CALCULUS'
    ]);
    expect(cleaned).toEqual(['Linear Algebra', 'Calculus']);
    expect(sanitizeTags(['  Foo   Bar ', 'foo bar'])).toEqual(['Foo Bar']);
  });

  it('caps tag length at 24 chars, trims trailing space, and dedupes post-slice collisions', () => {
    const longA = 'Alpha Beta Gamma Delta Epsilon';
    const longB = 'alpha beta gamma delta epsilon-two';
    const cleaned = validateSanitizeTags([longA, longB, '12345678901234567890123 99']);
    expect(cleaned[0].length).toBeLessThanOrEqual(MAX_TAG_LENGTH);
    expect(cleaned[0]).toBe('Alpha Beta Gamma Delta E');
    expect(cleaned).toHaveLength(2);
    expect(cleaned[1]).toBe('12345678901234567890123');
  });

  it('caps total tags at 12', () => {
    const many = Array.from({ length: 20 }, (_, i) => `tag-${i + 1}`);
    const cleaned = sanitizeTags(many);
    expect(cleaned).toHaveLength(MAX_TAGS);
    expect(cleaned[0]).toBe('tag-1');
    expect(cleaned[11]).toBe('tag-12');
  });

  it('readPinned accepts only boolean true and never rejects legacy/invalid values', () => {
    expect(readPinned(true)).toBe(true);
    expect(readPinned(false)).toBeUndefined();
    expect(readPinned(undefined)).toBeUndefined();
    expect(readPinned(null)).toBeUndefined();
    expect(readPinned('true')).toBeUndefined();
    expect(readPinned(1)).toBeUndefined();
  });

  it('readTags returns undefined for missing, non-array, or empty sanitized arrays', () => {
    expect(readTags(undefined)).toBeUndefined();
    expect(readTags(null)).toBeUndefined();
    expect(readTags('math')).toBeUndefined();
    expect(readTags([])).toBeUndefined();
    expect(readTags(['   ', ''])).toBeUndefined();
    expect(readTags(['  Math ', 'math', 'Stats'])).toEqual(['Math', 'Stats']);
  });
});

describe('persist pinning & tags backward compatibility', () => {
  beforeEach(() => void vi.useFakeTimers({ now: 1_000_000 }));
  afterEach(() => void vi.useRealTimers());

  it('round-trips pinned and tags through writeFile and readWhole/readFile', async () => {
    const vault = new MemoryVault();
    await writeFile(
      vault,
      makeBoardFile({ id: 'p1', pinned: true, tags: ['  ODEs ', 'odes', 'Exam Prep'] }),
      'Init'
    );

    const card = (await vault.read([cardKey('p1')])).values[0] as Card;
    expect(card.pinned).toBe(true);
    expect(card.tags).toEqual(['ODEs', 'Exam Prep']);

    const whole = await readWhole(vault, 'p1');
    expect(whole?.file.pinned).toBe(true);
    expect(whole?.file.tags).toEqual(['ODEs', 'Exam Prep']);
  });

  it('reads legacy v1 cards without pinned or tags cleanly', async () => {
    const vault = new MemoryVault();
    await writeFile(vault, makeBoardFile({ id: 'legacy1' }), 'Init');

    const rawCard = (await vault.read([cardKey('legacy1')])).values[0] as Card;
    expect('pinned' in rawCard).toBe(false);
    expect('tags' in rawCard).toBe(false);

    const read = await readFile(vault, 'legacy1');
    expect(read?.v).toBe(FORMAT);
    expect(read?.pinned).toBeUndefined();
    expect(read?.tags).toBeUndefined();
  });

  it('writeFile preserves existing pinned/tags when omitted and clears when explicitly false/empty', async () => {
    const vault = new MemoryVault();
    await writeFile(
      vault,
      makeBoardFile({ id: 'm1', name: 'V1', pinned: true, tags: ['Linear Algebra'] }),
      'Init'
    );

    // Omitting pinned & tags preserves existing values
    await writeFile(vault, makeBoardFile({ id: 'm1', name: 'V2' }), 'Update');
    const kept = await readFile(vault, 'm1');
    expect(kept?.name).toBe('V2');
    expect(kept?.pinned).toBe(true);
    expect(kept?.tags).toEqual(['Linear Algebra']);

    // Explicit false / [] clears them
    await writeFile(
      vault,
      makeBoardFile({ id: 'm1', name: 'V3', pinned: false, tags: [] }),
      'Clear'
    );
    const cleared = await readFile(vault, 'm1');
    expect(cleared?.pinned).toBeUndefined();
    expect(cleared?.tags).toBeUndefined();
    const clearedCard = (await vault.read([cardKey('m1')])).values[0] as Card;
    expect('pinned' in clearedCard).toBe(false);
    expect('tags' in clearedCard).toBe(false);
  });

  it('Keeper preserves pinned/tags from start() and open() across saves', async () => {
    const vault = new MemoryVault();
    const one = makeKeeper(vault);
    one.keeper.start({ ...file(), id: 'k1', pinned: true, tags: ['Analysis', 'Proofs'] });
    one.board.add(rect(1, 2));
    await one.keeper.flush();

    const afterFirst = (await vault.read([cardKey('k1')])).values[0] as Card;
    expect(afterFirst.pinned).toBe(true);
    expect(afterFirst.tags).toEqual(['Analysis', 'Proofs']);

    const two = makeKeeper(vault);
    expect(await two.keeper.open('k1')).toBe(true);
    two.board.add(rect(10, 20));
    two.board.name = 'Edited';
    await two.keeper.flush();

    const afterSecond = (await vault.read([cardKey('k1')])).values[0] as Card;
    expect(afterSecond.name).toBe('Edited');
    expect(afterSecond.pinned).toBe(true);
    expect(afterSecond.tags).toEqual(['Analysis', 'Proofs']);
  });

  it('Keeper preserves external pin/tag updates when saving a dirty open board', async () => {
    const vault = new MemoryVault();
    const one = makeKeeper(vault);
    one.keeper.start({ ...file(), id: 'k2' });
    const [r] = one.board.add(rect(0, 0));
    await one.keeper.flush();

    // Simulate library.ts toggling pin & setting tags while the board is open
    const storedCard = (await vault.read([cardKey('k2')])).values[0] as Card;
    await vault.write({
      put: [
        [
          cardKey('k2'),
          { ...storedCard, pinned: true, tags: ['Saved Externally'], mark: 'external-mark' }
        ]
      ]
    });

    // Now the user edits the open board and saves
    one.board.update(r, { x: 99 });
    expect(await one.keeper.flush()).toBe(true);

    const finalCard = (await vault.read([cardKey('k2')])).values[0] as Card;
    expect(finalCard.pinned).toBe(true);
    expect(finalCard.tags).toEqual(['Saved Externally']);
    expect(one.board.get(r)?.x).toBe(99);
    expect((await readFile(vault, 'k2'))?.objects[0]).toMatchObject({ x: 99 });
  });
});

describe('library pinning & tags', () => {
  beforeEach(() => {
    mockState.vault = new MemoryVault();
    mockState.board.id = 'other-open';
    mockState.board.loaded = false;
    mockState.board.finish.mockClear();
    mockState.board.file.mockReset();
    mockState.board.log = { steps: [] };
    mockState.keeper.drop.mockClear();
    mockState.keeper.tell.mockClear();
    mockState.keeper.flush.mockClear();
  });

  it('listBoards sorts pinned-first, then by changed descending', async () => {
    await writeFile(mockState.vault, makeBoardFile({ id: 'old-pin', name: 'Old Pin', changed: 100, pinned: true }), 'Init');
    await writeFile(mockState.vault, makeBoardFile({ id: 'newest', name: 'Newest', changed: 500 }), 'Init');
    await writeFile(mockState.vault, makeBoardFile({ id: 'new-pin', name: 'New Pin', changed: 300, pinned: true }), 'Init');
    await writeFile(mockState.vault, makeBoardFile({ id: 'mid', name: 'Mid', changed: 250 }), 'Init');

    // Non-boolean truthy pinned in raw storage must not sort as pinned
    const midCard = (await mockState.vault.read([cardKey('mid')])).values[0] as Card;
    await mockState.vault.write({
      put: [[cardKey('mid'), { ...midCard, pinned: 'yes' as unknown as boolean }]]
    });

    const cards = await listBoards();
    expect(cards.map((c) => c.id)).toEqual(['new-pin', 'old-pin', 'newest', 'mid']);
  });

  it('togglePinBoard toggles pinned state without changing modified timestamp and notifies keeper', async () => {
    await writeFile(mockState.vault, makeBoardFile({ id: 't1', changed: 1234 }), 'Init');

    expect(await togglePinBoard('t1')).toBe(true);
    expect(mockState.keeper.tell).toHaveBeenCalledWith({ k: 'listed' });
    const pinnedCard = (await mockState.vault.read([cardKey('t1')])).values[0] as Card;
    expect(pinnedCard.pinned).toBe(true);
    expect(pinnedCard.changed).toBe(1234);
    expect((await readFile(mockState.vault, 't1'))?.pinned).toBe(true);

    mockState.keeper.tell.mockClear();
    expect(await togglePinBoard('t1')).toBe(false);
    expect(mockState.keeper.tell).toHaveBeenCalledWith({ k: 'listed' });
    const unpinnedCard = (await mockState.vault.read([cardKey('t1')])).values[0] as Card;
    expect('pinned' in unpinnedCard).toBe(false);
    expect((await readFile(mockState.vault, 't1'))?.pinned).toBeUndefined();

    expect(await togglePinBoard('missing')).toBe(false);
  });

  it('setBoardTags sanitizes tags, clears empty tags, preserves changed, and notifies keeper', async () => {
    await writeFile(mockState.vault, makeBoardFile({ id: 'g1', changed: 4567 }), 'Init');

    const saved = await setBoardTags('g1', ['  Calc  II ', 'calc ii', '   ', 'Midterm']);
    expect(saved).toEqual(['Calc II', 'Midterm']);
    expect(mockState.keeper.tell).toHaveBeenCalledWith({ k: 'listed' });
    const taggedCard = (await mockState.vault.read([cardKey('g1')])).values[0] as Card;
    expect(taggedCard.tags).toEqual(['Calc II', 'Midterm']);
    expect(taggedCard.changed).toBe(4567);
    expect((await readFile(mockState.vault, 'g1'))?.tags).toEqual(['Calc II', 'Midterm']);

    mockState.keeper.tell.mockClear();
    const cleared = await setBoardTags('g1', ['   ', '']);
    expect(cleared).toEqual([]);
    expect(mockState.keeper.tell).toHaveBeenCalledWith({ k: 'listed' });
    const untaggedCard = (await mockState.vault.read([cardKey('g1')])).values[0] as Card;
    expect('tags' in untaggedCard).toBe(false);

    expect(await setBoardTags('missing', ['a'])).toEqual([]);
  });

  it('flushes before updating meta on the currently open board', async () => {
    await writeFile(mockState.vault, makeBoardFile({ id: 'open1' }), 'Init');
    mockState.board.id = 'open1';
    mockState.board.loaded = true;

    await togglePinBoard('open1');
    await setBoardTags('open1', ['Open']);
    expect(mockState.keeper.flush).toHaveBeenCalledTimes(2);
  });

  it('renameBoard and duplicateBoard preserve pinned and tags', async () => {
    await writeFile(
      mockState.vault,
      makeBoardFile({ id: 'r1', name: 'Original', pinned: true, tags: ['Geometry'] }),
      'Init'
    );

    await renameBoard('r1', 'Renamed');
    const renamed = await readFile(mockState.vault, 'r1');
    expect(renamed?.name).toBe('Renamed');
    expect(renamed?.pinned).toBe(true);
    expect(renamed?.tags).toEqual(['Geometry']);

    const copyId = await duplicateBoard('r1');
    expect(copyId).toBeTruthy();
    const copy = await readFile(mockState.vault, copyId!);
    expect(copy?.name).toBe('Renamed copy');
    expect(copy?.pinned).toBe(true);
    expect(copy?.tags).toEqual(['Geometry']);
  });
});

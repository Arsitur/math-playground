import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { board } from '../../../src/lib/board/current.svelte';
import {
  configureLiveSync,
  flushLiveSyncForTest,
  handleIncomingLiveDelta,
  resetLiveSyncForTest
} from '../../../src/lib/board/live-sync';
import type { BoardFile, InkObject, NoteObject } from '../../../src/lib/board/types';
import { emptyDoc } from '../../../src/lib/objects/note/doc';

const makeFile = (objects: BoardFile['objects'] = []): BoardFile => ({
  v: 1,
  id: 'live-board-1',
  name: 'Calc Live',
  made: 1000,
  changed: 1000,
  camera: { x: 100, y: 200, z: 1.5 },
  objects
});

const makeInk = (id: string, x = 0): InkObject => ({
  id,
  type: 'ink',
  idea: null,
  born: 1000,
  pen: 'pen',
  color: 'blue',
  size: 3,
  x,
  y: 0,
  w: 20,
  h: 10,
  of: [20, 10],
  pts: [0, 0, 0.5, 20, 10, 0.5]
});

const makeNote = (id: string): NoteObject => ({
  id,
  type: 'note',
  idea: null,
  born: 1000,
  doc: emptyDoc('text'),
  size: 22,
  font: 'serif',
  color: 'ink',
  fixed: false,
  x: 50,
  y: 50,
  w: 120,
  h: 32
});

describe('live sync', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetLiveSyncForTest();
    board.open(makeFile([makeNote('note-1')]));
    board.tool = 'select';
    board.select(['note-1']);
  });

  afterEach(() => {
    resetLiveSyncForTest();
    vi.useRealTimers();
  });

  it('applies remote deltas without disturbing camera, selection, active tool, or undo stack', () => {
    const camBefore = { ...board.camera.now };
    const ink = makeInk('remote-ink-1', 120);

    const applied = board.applyRemoteDelta({ upsert: [ink], changed: 2000 });
    expect(applied).toBe(true);
    expect(board.objects.has('remote-ink-1')).toBe(true);
    expect(board.camera.now).toEqual(camBefore);
    expect(board.selection).toEqual(['note-1']);
    expect(board.tool).toBe('select');
    expect(board.canUndo).toBe(false);

    const removed = board.applyRemoteDelta({ remove: ['remote-ink-1'], changed: 2500 });
    expect(removed).toBe(true);
    expect(board.objects.has('remote-ink-1')).toBe(false);
    expect(board.canUndo).toBe(false);
  });

  it('rejects invalid remote objects safely', () => {
    const bad = { id: 'bad-1', type: 'ink', pts: 'not-an-array' };
    expect(board.applyRemoteDelta({ upsert: [bad] })).toBe(false);
    expect(board.objects.has('bad-1')).toBe(false);
  });

  it('coalesces rapid local edits and never echoes back incoming remote deltas', () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true, seq: 1 })));
    const onRemoteBoardChanged = vi.fn();

    configureLiveSync({
      isConnected: () => true,
      isServerRunning: () => false,
      isAuthExpired: () => false,
      getToken: () => 'tok123',
      onAuthExpired: () => {},
      onRemoteBoardChanged,
      fetch: fetchMock
    });

    // Two rapid local adds coalesce into one POST payload.
    board.add(makeInk('local-1', 10));
    board.add(makeInk('local-2', 40));
    expect(fetchMock).not.toHaveBeenCalled();

    flushLiveSyncForTest();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(String(init.body));
    expect(body.op).toBe('patch');
    expect(body.upsert).toHaveLength(2);
    expect(init.headers['X-Sync-Token']).toBe('tok123');

    // Incoming remote delta applies cleanly and does NOT echo back out.
    fetchMock.mockClear();
    handleIncomingLiveDelta({
      op: 'patch',
      boardId: 'live-board-1',
      sender: 'other-device',
      seq: 7,
      changed: 3000,
      upsert: [makeInk('from-ipad', 80)]
    });
    flushLiveSyncForTest();

    expect(board.objects.has('from-ipad')).toBe(true);
    expect(onRemoteBoardChanged).toHaveBeenCalledWith('live-board-1', 3000);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('ignores deltas targeting a different board', () => {
    handleIncomingLiveDelta({
      op: 'patch',
      boardId: 'different-board',
      sender: 'other-device',
      seq: 9,
      upsert: [makeInk('wrong-board-ink')]
    });
    expect(board.objects.has('wrong-board-ink')).toBe(false);
  });
});

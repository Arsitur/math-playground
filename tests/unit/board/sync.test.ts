import { describe, expect, it } from 'vitest';
import { planSyncDiff } from '../../../src/lib/board/sync';

describe('bidirectional LAN sync diff', () => {
  it('pulls missing or newer remote boards and pushes missing or newer local boards', () => {
    const local = [
      { id: 'only-local', name: 'L', changed: 1000 },
      { id: 'local-newer', name: 'LN', changed: 5000 },
      { id: 'remote-newer', name: 'RN', changed: 1000 },
      { id: 'same', name: 'S', changed: 2000 }
    ];
    const remote = [
      { id: 'only-remote', name: 'R', changed: 1000 },
      { id: 'local-newer', name: 'LN', changed: 2000 },
      { id: 'remote-newer', name: 'RN', changed: 4500 },
      { id: 'same', name: 'S', changed: 2050 }
    ];
    const diff = planSyncDiff(local, remote);
    expect(diff.pull.sort()).toEqual(['only-remote', 'remote-newer']);
    expect(diff.push.sort()).toEqual(['local-newer', 'only-local']);
  });
});

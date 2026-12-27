<!-- @component Minimal modal to resolve Wi-Fi sync conflicts between PC and iPad versions. -->
<script lang="ts">
  import { lanSync, resolveConflict } from '../board/sync';
  import Button from './Button.svelte';
  import Dialog from './Dialog.svelte';
  import { toast } from './toasts.svelte';

  let { onclose }: { onclose: () => void } = $props();

  let busyId = $state<string | null>(null);

  $effect(() => {
    if (lanSync.conflicts.length === 0) onclose();
  });

  function formatTime(ms: number): string {
    if (!Number.isFinite(ms) || ms <= 0) return 'Unknown time';
    try {
      return new Date(ms).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return new Date(ms).toISOString();
    }
  }

  async function choose(id: string, name: string, choice: 'keep-pc' | 'keep-ipad' | 'keep-both') {
    if (busyId) return;
    busyId = id;
    try {
      await resolveConflict(id, choice);
      const label =
        choice === 'keep-pc'
          ? `Kept PC version of "${name}".`
          : choice === 'keep-ipad'
            ? `Kept iPad version of "${name}".`
            : `Kept both versions of "${name}".`;
      toast(label);
    } catch (problem) {
      toast({
        text: problem instanceof Error ? problem.message : 'Could not resolve conflict.',
        tone: 'problem'
      });
    } finally {
      busyId = null;
    }
  }
</script>

<Dialog title="Resolve sync conflicts" width={520} {onclose}>
  <p class="intro">
    These boards were edited on both your PC and this device before syncing. Both versions are safe
    — pick which one to keep.
  </p>

  <div class="list">
    {#each lanSync.conflicts as conflict (conflict.id)}
      <div class="card">
        <div class="meta">
          <div class="name">{conflict.name || 'Untitled'}</div>
          <div class="times">
            <span>PC: {formatTime(conflict.remoteChanged)}</span>
            <span class="dot" aria-hidden="true">·</span>
            <span>iPad: {formatTime(conflict.localChanged)}</span>
          </div>
        </div>
        <div class="actions">
          <Button
            disabled={busyId !== null}
            onclick={() => void choose(conflict.id, conflict.name, 'keep-pc')}
          >
            Keep PC
          </Button>
          <Button
            disabled={busyId !== null}
            onclick={() => void choose(conflict.id, conflict.name, 'keep-ipad')}
          >
            Keep iPad
          </Button>
          <Button
            tone="strong"
            disabled={busyId !== null}
            onclick={() => void choose(conflict.id, conflict.name, 'keep-both')}
          >
            Keep both
          </Button>
        </div>
      </div>
    {/each}
  </div>
</Dialog>

<style>
  .intro {
    margin: 2px 0 14px;
    color: var(--muted);
    font-size: 13.5px;
    line-height: 1.5;
  }

  .list {
    display: grid;
    gap: 10px;
  }

  .card {
    display: grid;
    gap: 12px;
    padding: 14px;
    border: 1px solid var(--line);
    border-radius: var(--r-m);
    background: var(--raised);
  }

  .meta {
    min-width: 0;
  }

  .name {
    overflow: hidden;
    color: var(--ink);
    font-size: 14px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .times {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
    margin-top: 4px;
    color: var(--muted);
    font-size: 12.5px;
  }

  .dot {
    color: var(--faint);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    justify-content: flex-end;
  }
</style>

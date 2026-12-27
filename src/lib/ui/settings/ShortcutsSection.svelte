<!-- @component Interactive keyboard shortcut rebinding with conflict detection + iPad gestures. -->
<script lang="ts">
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import type { Color } from '../../board/types';
  import { prefs } from '../../theme/prefs.svelte';
  import { theme } from '../../theme/theme.svelte';
  import {
    allCommands,
    effectiveKeysOf,
    keyComboFromEvent,
    type Command
  } from '../commands';
  import { isIPad, onApple, shown, written } from '../keys';

  const apple = onApple();
  const ipad = isIPad();
  let showKeyboardOnIpad = $state(false);
  let recordingId = $state<string | null>(null);
  let conflictNotice = $state<string | null>(null);

  const TOUCH_GESTURES = [
    { label: 'Undo', keys: [['two-finger tap']] },
    { label: 'Redo', keys: [['three-finger tap']] },
    { label: 'Pan and zoom', keys: [['two fingers']] },
    { label: 'Pan when Pencil is active', keys: [['one finger']] },
    { label: 'Open menu', keys: [['long press']] },
    { label: 'Snap shape cleanly', keys: [['hold at stroke end']] }
  ];

  const rebindableCommands = $derived.by(() =>
    allCommands().filter((c) => !c.quiet && effectiveKeysOf(c).length > 0)
  );

  const customCount = $derived(Object.keys(prefs.shortcuts).length);

  /** Maps each command id to the labels of other non-native commands sharing an active key. */
  const conflictsById = $derived.by(() => {
    const byKey = new Map<string, Command[]>();
    for (const command of rebindableCommands) {
      if (command.native) continue;
      for (const k of effectiveKeysOf(command)) {
        const list = byKey.get(k) ?? [];
        list.push(command);
        byKey.set(k, list);
      }
    }
    const out = new Map<string, string[]>();
    for (const list of byKey.values()) {
      if (list.length < 2) continue;
      for (const command of list) {
        const others = list.filter((o) => o.id !== command.id).map((o) => o.label);
        const existing = out.get(command.id) ?? [];
        for (const label of others) {
          if (!existing.includes(label)) existing.push(label);
        }
        out.set(command.id, existing);
      }
    }
    return out;
  });

  const shortcutGroups = $derived.by(() => {
    const map = new Map<string, Command[]>();
    for (const command of rebindableCommands) {
      const group = command.group ?? 'Other';
      const rows = map.get(group) ?? [];
      rows.push(command);
      map.set(group, rows);
    }
    return [...map];
  });

  function isCustom(id: string): boolean {
    return Object.prototype.hasOwnProperty.call(prefs.shortcuts, id);
  }

  function colorForCommand(id: string): string | null {
    const m = /^color\.([1-9]|10)$/.exec(id);
    if (!m) return null;
    const slot = prefs.colorOrder[Number(m[1]) - 1] as Color | undefined;
    if (!slot) return null;
    const v = prefs.palette[slot] ?? theme.colors[slot];
    return /^#[0-9a-fA-F]{6}$/.test(v ?? '') ? v! : null;
  }

  function toggleRecording(command: Command) {
    if (command.native) return;
    conflictNotice = null;
    recordingId = recordingId === command.id ? null : command.id;
  }

  function resetOne(id: string) {
    prefs.resetShortcut(id);
    conflictNotice = null;
    if (recordingId === id) recordingId = null;
  }

  function resetAll() {
    prefs.resetAllShortcuts();
    conflictNotice = null;
    recordingId = null;
  }

  $effect(() => {
    const activeId = recordingId;
    if (!activeId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        recordingId = null;
        return;
      }
      const combo = keyComboFromEvent(e, apple);
      if (!combo) return;

      const others = rebindableCommands
        .filter((c) => !c.native && c.id !== activeId && effectiveKeysOf(c).includes(combo))
        .map((c) => c.label);

      prefs.setShortcut(activeId, combo);
      recordingId = null;

      if (others.length > 0) {
        const currentLabel = rebindableCommands.find((c) => c.id === activeId)?.label ?? activeId;
        conflictNotice = `"${written(combo, apple)}" is already used by ${others.join(', ')}. Updated "${currentLabel}" anyway — reset or rebind one to avoid clashes.`;
      } else {
        conflictNotice = null;
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  });
</script>

{#if ipad && !showKeyboardOnIpad}
  <div class="row">
    <div class="row-copy">
      <div class="row-label">iPad & Apple Pencil gestures</div>
      <div class="row-desc">Showing touch controls only. Turn on keyboard shortcuts if you use an external keyboard.</div>
    </div>
    <button type="button" class="btn" onclick={() => (showKeyboardOnIpad = true)}>Show keyboard</button>
  </div>
  <div class="shortcuts-list">
    {#each TOUCH_GESTURES as g (g.label)}
      <div class="sc-row">
        <span>{g.label}</span>
        <span class="sc-keys">{#each g.keys[0] as k (k)}<kbd>{k}</kbd>{/each}</span>
      </div>
    {/each}
  </div>
{:else}
  <div class="row">
    <div class="row-copy">
      <div class="row-label">{ipad ? 'External keyboard shortcuts' : 'Keyboard shortcuts'}</div>
      <div class="row-desc">
        Click any shortcut to press a new key combo (Esc cancels).
        {#if ipad}Using Apple symbols (⌘ ⇧ ⌥).{/if}
      </div>
    </div>
    <div class="btn-row" style:margin-top="0">
      {#if ipad}
        <button type="button" class="btn" onclick={() => (showKeyboardOnIpad = false)}>Gestures only</button>
      {/if}
      <button type="button" class="btn" disabled={customCount === 0} onclick={resetAll}>
        <RotateCcw size={14} strokeWidth={1.75} />
        <span>Reset all shortcuts</span>
      </button>
    </div>
  </div>

  {#if conflictNotice}
    <div class="sc-banner" role="alert">{conflictNotice}</div>
  {/if}

  <div class="sc-groups">
    {#each shortcutGroups as [name, commands] (name)}
      <div class="sc-group">
        <h3>{name}</h3>
        {#each commands as command (command.id)}
          {const keys = $derived(effectiveKeysOf(command))}
          {const custom = $derived(isCustom(command.id))}
          {const conflicts = $derived(conflictsById.get(command.id) ?? [])}
          {const dot = $derived(colorForCommand(command.id))}
          {const recording = $derived(recordingId === command.id)}
          <div class="sc-row">
            <div class="sc-label-wrap">
              {#if dot}<span class="sc-color-dot" style:background={dot} aria-hidden="true"></span>{/if}
              <span>{command.label}</span>
              {#if conflicts.length > 0}
                <span class="sc-conflict">Conflicts with {conflicts.join(', ')}</span>
              {/if}
            </div>
            <div class="sc-keys">
              {#if command.native}
                <span class="sc-keys" title="Handled by your browser">
                  {#each keys.slice(0, 2) as combo, i (i)}
                    {#if i > 0}<span class="or">or</span>{/if}
                    {#each shown(combo, apple) as k, ki (ki)}<kbd>{k}</kbd>{/each}
                  {/each}
                </span>
              {:else}
                <button
                  type="button"
                  class={['sc-key-btn', { recording, custom, conflict: conflicts.length > 0 }]}
                  aria-label="Rebind {command.label}"
                  aria-pressed={recording}
                  onclick={() => toggleRecording(command)}
                >
                  {#if recording}
                    Press keys…
                  {:else}
                    {#each keys.slice(0, 2) as combo, i (i)}
                      {#if i > 0}<span class="or">or</span>{/if}
                      {#each shown(combo, apple) as k, ki (ki)}<kbd>{k}</kbd>{/each}
                    {/each}
                  {/if}
                </button>
                {#if custom}
                  <button
                    type="button"
                    class="sc-reset-btn"
                    aria-label="Reset {command.label} shortcut"
                    onclick={() => resetOne(command.id)}
                  >
                    Reset
                  </button>
                {/if}
              {/if}
            </div>
          </div>
        {/each}
      </div>
    {/each}
  </div>
{/if}

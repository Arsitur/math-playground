<!-- @component General preferences, AI paste prompt copy, quick tour, and reset. -->
<script lang="ts">
  import Check from '@lucide/svelte/icons/check';
  import Copy from '@lucide/svelte/icons/copy';
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import { prefs, type ThemeMode } from '../../theme/prefs.svelte';
  import { showExample } from '../actions';
  import { copyText } from '../clipboard';
  import { written } from '../keys';
  import Segmented from '../Segmented.svelte';
  import { toast } from '../toasts.svelte';

  let { onclose }: { onclose: () => void } = $props();

  const THEME_MODES: readonly { value: ThemeMode; label: string }[] = [
    { value: 'night', label: 'Night' },
    { value: 'paper', label: 'Paper' },
    { value: 'system', label: 'System' }
  ];

  const AI_PROMPT =
    'Output a fenced math-board JSON block using format "math-playground/diagram" with items (note, plane, space, maps, table, cells, net, idea) and optional threads connecting their ids. Use { "math": "...", "id": "...", "color": "blue" } inside note content, and reference those line ids in planes with { "ref": "..." }.';

  let copiedPrompt = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  $effect(() => {
    return () => clearTimeout(copyTimer);
  });

  async function copyAiPrompt() {
    const ok = await copyText(AI_PROMPT);
    if (!ok) {
      toast({ text: 'Could not copy prompt automatically.', tone: 'problem' });
      return;
    }
    copiedPrompt = true;
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => (copiedPrompt = false), 1500);
  }

  function openQuickTour() {
    onclose();
    void showExample('quick-tour');
  }
</script>

<div class="row">
  <div class="row-copy">
    <div class="row-label">Theme</div>
    <div class="row-desc">Switch between dark chalk, light paper, or follow your OS.</div>
  </div>
  <Segmented
    label="Theme"
    options={THEME_MODES}
    value={prefs.themeMode}
    onchange={(mode) => prefs.setThemeMode(mode)}
  />
</div>

<div class="block ai-card">
  <div class="row-label">Paste diagrams straight from your AI</div>
  <div class="row-desc">
    Ask Claude, ChatGPT, or Gemini to build a diagram (live math JSON, Mermaid, or SVG), copy it, and press <strong>{written('mod+v')}</strong> anywhere on the board — no drawing by hand required.
  </div>
  <div class="btn-row">
    <button type="button" class="btn" onclick={() => void copyAiPrompt()}>
      {#if copiedPrompt}
        <Check size={14} strokeWidth={2} />
        <span>Prompt copied</span>
      {:else}
        <Copy size={14} strokeWidth={1.75} />
        <span>Copy AI prompt</span>
      {/if}
    </button>
  </div>
</div>

<div class="row">
  <div class="row-copy">
    <div class="row-label">60-second quick tour</div>
    <div class="row-desc">Open a short hands-on board showing the essentials.</div>
  </div>
  <button type="button" class="btn" onclick={openQuickTour}>Open tour</button>
</div>

<div class="row">
  <div class="row-copy">
    <div class="row-label">Reset preferences</div>
    <div class="row-desc">Restore theme, colors, toolbar, and editor defaults. Boards stay untouched.</div>
  </div>
  <button
    type="button"
    class="btn"
    onclick={() => {
      prefs.resetAll();
      toast('Preferences restored to defaults.');
    }}
  >
    <RotateCcw size={14} strokeWidth={1.75} />
    <span>Reset all</span>
  </button>
</div>

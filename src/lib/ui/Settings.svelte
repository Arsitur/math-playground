<!--
@component Minimalist two-column Settings window (auto-saves immediately with a quiet Saved indicator).
-->
<script lang="ts">
  import Check from '@lucide/svelte/icons/check';
  import Keyboard from '@lucide/svelte/icons/keyboard';
  import Palette from '@lucide/svelte/icons/palette';
  import Puzzle from '@lucide/svelte/icons/puzzle';
  import Sliders from '@lucide/svelte/icons/sliders-horizontal';
  import Smartphone from '@lucide/svelte/icons/smartphone';
  import Sparkles from '@lucide/svelte/icons/sparkles';
  import WandSparkles from '@lucide/svelte/icons/wand-sparkles';
  import X from '@lucide/svelte/icons/x';
  import { APP_VERSION } from '../plugins/registry';
  import { prefs } from '../theme/prefs.svelte';
  import Dialog from './Dialog.svelte';
  import IconButton from './IconButton.svelte';
  import AiSection from './settings/AiSection.svelte';
  import AppearanceSection from './settings/AppearanceSection.svelte';
  import CanvasToolbarSection from './settings/CanvasToolbarSection.svelte';
  import ConnectSection from './settings/ConnectSection.svelte';
  import GeneralSection from './settings/GeneralSection.svelte';
  import PluginsSection from './settings/PluginsSection.svelte';
  import ShortcutsSection from './settings/ShortcutsSection.svelte';
  import './settings/settings.css';

  type Section = 'general' | 'appearance' | 'canvas' | 'shortcuts' | 'connect' | 'plugins' | 'ai';

  let { onclose, initialSection = 'general' }: { onclose: () => void; initialSection?: Section } = $props();

  let section = $state<Section>('general');
  $effect(() => {
    section = initialSection;
  });

  // Flash a calm "Saved" indicator whenever any preference changes.
  let showSaved = $state(false);
  let savedTimer: ReturnType<typeof setTimeout> | undefined;
  let lastSeenSave = $state(prefs.savedAt);
  $effect(() => {
    const at = prefs.savedAt;
    if (at > 0 && at !== lastSeenSave) {
      lastSeenSave = at;
      showSaved = true;
      clearTimeout(savedTimer);
      savedTimer = setTimeout(() => (showSaved = false), 1800);
    }
    return () => clearTimeout(savedTimer);
  });

  const NAV = [
    { id: 'general', label: 'General', icon: Sliders },
    { id: 'appearance', label: 'Appearance', icon: Palette },
    { id: 'canvas', label: 'Canvas & toolbar', icon: Sparkles },
    { id: 'shortcuts', label: 'Shortcuts', icon: Keyboard },
    { id: 'connect', label: 'Save & iPad', icon: Smartphone },
    { id: 'plugins', label: 'Plugins', icon: Puzzle },
    { id: 'ai', label: 'AI & Sketch', icon: WandSparkles }
  ] as const;
</script>

<Dialog title="Settings" width={840} bare {onclose}>
  <div class="settings">
    <aside class="nav" aria-label="Settings sections">
      <div class="nav-title">Settings</div>
      {#each NAV as { id, label, icon: Icon } (id)}
        <button
          type="button"
          class={['nav-item', { active: section === id }]}
          aria-current={section === id ? 'page' : undefined}
          onclick={() => (section = id)}
        >
          <Icon size={16} strokeWidth={1.75} />
          <span>{label}</span>
        </button>
      {/each}
      <div class="nav-foot">
        <span class="ver">v{APP_VERSION} · Auto-saved</span>
      </div>
    </aside>

    <div class="pane">
      <header class="pane-head">
        <div class="head-left">
          <h2>{NAV.find((n) => n.id === section)?.label}</h2>
          <span class={['saved-pill', { show: showSaved }]} aria-live="polite">
            <Check size={13} strokeWidth={2.2} />
            <span>Saved</span>
          </span>
        </div>
        <IconButton icon={X} label="Close settings" keys="esc" small onclick={onclose} />
      </header>

      <div class="pane-body">
        {#if section === 'general'}
          <GeneralSection {onclose} />
        {:else if section === 'appearance'}
          <AppearanceSection />
        {:else if section === 'canvas'}
          <CanvasToolbarSection />
        {:else if section === 'shortcuts'}
          <ShortcutsSection />
        {:else if section === 'connect'}
          <ConnectSection {onclose} />
        {:else if section === 'plugins'}
          <PluginsSection />
        {:else if section === 'ai'}
          <AiSection />
        {/if}
      </div>
    </div>
  </div>
</Dialog>

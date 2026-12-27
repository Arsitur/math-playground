<!-- @component Installed community plugins management list and trust-gated local plugin loader. -->
<script lang="ts">
  import ShieldAlert from '@lucide/svelte/icons/shield-alert';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import Upload from '@lucide/svelte/icons/upload';
  import {
    acceptPluginTrust,
    hasAcceptedPluginTrust,
    loadPluginFromFile
  } from '../../plugins/loader';
  import {
    listPlugins,
    pluginsRev,
    setPluginEnabled,
    unregisterPlugin
  } from '../../plugins/registry';
  import type { PluginStatus } from '../../plugins/types';
  import Switch from '../Switch.svelte';
  import { toast } from '../toasts.svelte';

  const STATUS_LABEL: Record<PluginStatus, string> = {
    enabled: 'Enabled',
    disabled: 'Disabled',
    loading: 'Loading',
    error: 'Error'
  };

  const plugins = $derived.by(() => {
    pluginsRev.get();
    return listPlugins();
  });

  let trusted = $state(hasAcceptedPluginTrust());
  let loadingFile = $state(false);
  let fileInput = $state<HTMLInputElement>();

  function enableLocalLoader() {
    acceptPluginTrust();
    trusted = true;
    toast('Local plugin loader enabled.');
  }

  function togglePlugin(id: string, name: string, next: boolean) {
    const ok = setPluginEnabled(id, next);
    if (!ok) {
      const updated = listPlugins().find((item) => item.id === id);
      toast({
        text: updated?.error
          ? `Could not ${next ? 'enable' : 'disable'} "${name}": ${updated.error}`
          : `Could not ${next ? 'enable' : 'disable'} "${name}".`,
        tone: 'problem'
      });
    }
  }

  function removePlugin(id: string, name: string) {
    if (unregisterPlugin(id)) {
      toast(`Removed "${name}".`);
    } else {
      toast({ text: `Could not remove "${name}".`, tone: 'problem' });
    }
  }

  async function onPickPluginFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    loadingFile = true;
    try {
      const result = await loadPluginFromFile(file);
      if (result.ok) {
        toast(`Loaded "${result.record.name}" v${result.record.version}.`);
      } else {
        toast({ text: result.error, tone: 'problem' });
      }
    } catch (problem) {
      const message = problem instanceof Error ? problem.message : String(problem);
      toast({ text: `Failed to load "${file.name}": ${message}`, tone: 'problem' });
    } finally {
      loadingFile = false;
    }
  }
</script>

<div class="block">
  <div class="row-label">Load local plugin (<code>.js</code> / <code>.mjs</code>)</div>
  <div class="row-desc">
    Import an ES module from your computer to test or run a local extension without editing app source code.
  </div>

  {#if !trusted}
    <div class="plugin-trust-warning" role="alert">
      <div class="plugin-trust-head">
        <ShieldAlert size={16} strokeWidth={1.9} />
        <span>Only load plugins from authors you trust</span>
      </div>
      <p>
        Local plugins run in the <strong>same JavaScript realm</strong> as Math Playground and are
        <strong>not sandboxed</strong>. A plugin can read and modify your boards, browser storage,
        and clipboard.
      </p>
      <div class="btn-row">
        <button type="button" class="btn plugin-trust-btn" onclick={enableLocalLoader}>
          I understand — enable local plugin loader
        </button>
      </div>
    </div>
  {:else}
    <div class="btn-row">
      <input
        bind:this={fileInput}
        type="file"
        accept=".js,.mjs,text/javascript"
        hidden
        onchange={(event) => void onPickPluginFile(event)}
      />
      <button
        type="button"
        class="btn"
        disabled={loadingFile}
        onclick={() => fileInput?.click()}
      >
        <Upload size={14} strokeWidth={1.85} />
        <span>{loadingFile ? 'Loading plugin…' : 'Load plugin file'}</span>
      </button>
    </div>
  {/if}
</div>

<div class="block">
  <div class="row-label">Installed plugins</div>
  <div class="row-desc">
    Community extensions can register commands, <code>Ctrl+V</code> diagram importers, and example shelves via <code>window.MathPlayground</code>.
  </div>
  {#if plugins.length === 0}
    <div class="empty-plugins">
      No external plugins loaded yet. Check <code>docs/PLUGINS.md</code> to write your first plugin in under 40 lines.
    </div>
  {:else}
    <div class="plugin-list">
      {#each plugins as p (p.id)}
        <div class="plugin-card">
          <div class="plugin-meta">
            <div class="plugin-title-row">
              <strong>{p.name}</strong>
              <span class="ver">v{p.version}</span>
              <span
                class={[
                  'badge',
                  {
                    ok: p.status === 'enabled',
                    off: p.status === 'disabled',
                    loading: p.status === 'loading'
                  }
                ]}
              >
                {STATUS_LABEL[p.status]}
              </span>
            </div>
            {#if p.author}
              <div class="plugin-author">by {p.author}</div>
            {/if}
            {#if p.description}
              <div class="plugin-desc">{p.description}</div>
            {/if}
            {#if p.error}
              <div class="err">{p.error}</div>
            {/if}
          </div>

          <div class="plugin-actions">
            <div class="plugin-switch">
              <Switch
                label={p.status === 'loading' ? 'Loading' : p.enabled ? 'On' : 'Off'}
                on={p.enabled || p.status === 'loading'}
                onchange={(next) => togglePlugin(p.id, p.name, next)}
              />
            </div>
            <button
              type="button"
              class="btn plugin-remove-btn"
              aria-label={`Remove ${p.name}`}
              onclick={() => removePlugin(p.id, p.name)}
            >
              <Trash2 size={14} strokeWidth={1.75} />
              <span>Remove</span>
            </button>
          </div>
        </div>
      {/each}
    </div>
  {/if}
</div>

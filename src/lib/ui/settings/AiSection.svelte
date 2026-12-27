<!-- @component Opt-in AI & Sketch settings: zero-key default, local endpoints, and BYO-key storage. -->
<script lang="ts">
  import KeyRound from '@lucide/svelte/icons/key-round';
  import ShieldCheck from '@lucide/svelte/icons/shield-check';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import { isTauriApp } from '../../board/autosave';
  import { clearApiKey, hasApiKey, setApiKey } from '../../sketch/keys';
  import {
    DEFAULT_AI_CLOUD_MODELS,
    DEFAULT_AI_LOCAL_MODEL,
    prefs,
    type AiProviderPref
  } from '../../theme/prefs.svelte';
  import { toast } from '../toasts.svelte';

  const PROVIDERS: readonly { value: AiProviderPref; label: string }[] = [
    { value: 'none', label: 'None (copy-prompt)' },
    { value: 'local', label: 'Local Ollama / LM Studio' },
    { value: 'openai', label: 'OpenAI' },
    { value: 'gemini', label: 'Google Gemini' },
    { value: 'anthropic', label: 'Anthropic Claude' }
  ];

  const LOCAL_PRESETS = [
    { label: 'Ollama · :11434', url: 'http://localhost:11434/v1/chat/completions' },
    { label: 'LM Studio · :1234', url: 'http://localhost:1234/v1/chat/completions' }
  ] as const;

  const CLOUD_LABELS: Readonly<Record<'openai' | 'gemini' | 'anthropic', string>> = {
    openai: 'OpenAI',
    gemini: 'Google Gemini',
    anthropic: 'Anthropic Claude'
  };

  const tauri = isTauriApp();

  let localUrlDraft = $state(prefs.aiLocalUrl);
  let localUrlError = $state('');
  let localModelDraft = $state(prefs.aiLocalModel);
  let cloudModelDraft = $state('');
  let secretDraft = $state('');
  let secretSet = $state(false);
  let secretStoreMode = $state<'keychain' | 'memory' | null>(null);
  let secretBusy = $state(false);

  $effect(() => {
    localUrlDraft = prefs.aiLocalUrl;
  });

  $effect(() => {
    localModelDraft = prefs.aiLocalModel;
  });

  $effect(() => {
    const provider = prefs.aiProvider;
    secretDraft = '';
    secretStoreMode = null;
    localUrlError = '';
    if (provider === 'openai' || provider === 'gemini' || provider === 'anthropic') {
      cloudModelDraft = prefs.aiCloudModel[provider];
    }
    if (provider === 'none') {
      secretSet = false;
      return;
    }
    let cancelled = false;
    void hasApiKey(provider)
      .then((exists) => {
        if (!cancelled) secretSet = exists;
      })
      .catch(() => {
        if (!cancelled) secretSet = false;
      });
    return () => {
      cancelled = true;
    };
  });

  const statusLabel = $derived.by(() => {
    if (!secretSet) return 'Not set';
    if (secretStoreMode === 'keychain') return 'Saved in OS keychain';
    if (secretStoreMode === 'memory') return 'Active for this tab';
    return tauri ? 'Saved in OS keychain' : 'Active for this tab';
  });

  function commitLocalUrl() {
    const raw = localUrlDraft.trim();
    if (!raw) {
      localUrlError = 'Enter an http:// or https:// endpoint URL.';
      return;
    }
    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        localUrlError = 'Endpoint URL must start with http:// or https://.';
        return;
      }
      localUrlError = '';
      prefs.update({ aiLocalUrl: raw });
    } catch {
      localUrlError = 'Enter a valid http:// or https:// endpoint URL.';
    }
  }

  function applyLocalPreset(url: string) {
    localUrlDraft = url;
    localUrlError = '';
    prefs.update({ aiLocalUrl: url });
  }

  function commitLocalModel() {
    const clean = localModelDraft.trim();
    if (!clean) {
      localModelDraft = prefs.aiLocalModel;
      return;
    }
    prefs.update({ aiLocalModel: clean });
  }

  function commitCloudModel(provider: 'openai' | 'gemini' | 'anthropic') {
    const clean = cloudModelDraft.trim();
    if (!clean) {
      cloudModelDraft = prefs.aiCloudModel[provider];
      return;
    }
    prefs.update({
      aiCloudModel: {
        ...prefs.aiCloudModel,
        [provider]: clean
      }
    });
  }

  async function saveSecret() {
    const provider = prefs.aiProvider;
    if (provider === 'none' || secretBusy) return;
    const clean = secretDraft.trim();
    if (!clean) return;
    secretBusy = true;
    try {
      const where = await setApiKey(provider, clean);
      secretSet = true;
      secretStoreMode = where;
      secretDraft = '';
      toast(
        where === 'keychain'
          ? 'Saved securely in the OS keychain.'
          : 'Active for this browser tab only.'
      );
    } catch (err) {
      toast({
        text: err instanceof Error ? err.message : 'Could not save key.',
        tone: 'problem'
      });
    } finally {
      secretBusy = false;
    }
  }

  async function removeSecret() {
    const provider = prefs.aiProvider;
    if (provider === 'none' || secretBusy) return;
    secretBusy = true;
    try {
      await clearApiKey(provider);
      secretSet = false;
      secretStoreMode = null;
      secretDraft = '';
      toast(provider === 'local' ? 'Bearer token cleared.' : 'API key cleared.');
    } finally {
      secretBusy = false;
    }
  }
</script>

<div class="block ai-card">
  <div class="privacy-head">
    <ShieldCheck size={16} strokeWidth={1.85} />
    <span class="row-label">Private by default</span>
  </div>
  <div class="row-desc">
    Zero-key copy-prompt handoff is always the default — Math Playground never sends sketches anywhere unless you choose a provider and click Auto-convert.
    {#if tauri}
      On desktop, API keys are stored in your <strong>OS keychain</strong> (<code>keyring</code>).
    {:else}
      In the browser, API keys stay strictly in <strong>tab-only memory</strong> and are never written to <code>localStorage</code> or <code>sessionStorage</code>.
    {/if}
  </div>
</div>

<div class="row">
  <div class="row-copy">
    <label class="row-label" for="ai-provider">Sketch conversion provider</label>
    <div class="row-desc">
      Leave on <strong>None</strong> to copy prompts into any AI chat, or enable an opt-in vision adapter.
    </div>
  </div>
  <select
    id="ai-provider"
    class="ai-select"
    value={prefs.aiProvider}
    onchange={(e) => prefs.update({ aiProvider: e.currentTarget.value as AiProviderPref })}
  >
    {#each PROVIDERS as p (p.value)}
      <option value={p.value}>{p.label}</option>
    {/each}
  </select>
</div>

{#if prefs.aiProvider === 'local'}
  <div class="block">
    <label class="row-label" for="ai-local-url">Local endpoint URL</label>
    <div class="row-desc">
      OpenAI-compatible chat completions endpoint running on your machine or LAN.
    </div>
    <div class="btn-row">
      {#each LOCAL_PRESETS as preset (preset.url)}
        <button
          type="button"
          class={['btn', { activeBtn: prefs.aiLocalUrl === preset.url }]}
          onclick={() => applyLocalPreset(preset.url)}
        >
          {preset.label}
        </button>
      {/each}
    </div>
    <div class="ai-field-row">
      <input
        id="ai-local-url"
        class="ai-input"
        type="url"
        bind:value={localUrlDraft}
        onblur={commitLocalUrl}
        onkeydown={(e) => e.key === 'Enter' && commitLocalUrl()}
        placeholder="http://localhost:11434/v1/chat/completions"
      />
      <button type="button" class="btn" onclick={commitLocalUrl}>Save URL</button>
    </div>
    {#if localUrlError}
      <div class="err" role="alert">{localUrlError}</div>
    {/if}
  </div>

  <div class="block">
    <label class="row-label" for="ai-local-model">Vision model name</label>
    <div class="row-desc">Must support image inputs (for example <code>{DEFAULT_AI_LOCAL_MODEL}</code>).</div>
    <div class="ai-field-row">
      <input
        id="ai-local-model"
        class="ai-input"
        type="text"
        bind:value={localModelDraft}
        onblur={commitLocalModel}
        onkeydown={(e) => e.key === 'Enter' && commitLocalModel()}
        placeholder={DEFAULT_AI_LOCAL_MODEL}
      />
      <button type="button" class="btn" onclick={commitLocalModel}>Save model</button>
    </div>
  </div>

  <div class="block">
    <div class="key-head">
      <label class="row-label" for="ai-local-token">Optional bearer token</label>
      <span class={['badge', secretSet ? 'ok' : 'off']}>{statusLabel}</span>
    </div>
    <div class="row-desc">
      Leave blank for unauthenticated local servers. Stored in OS keychain on desktop or tab-only memory on web.
    </div>
    <div class="ai-field-row">
      <input
        id="ai-local-token"
        class="ai-input"
        type="password"
        autocomplete="off"
        bind:value={secretDraft}
        onkeydown={(e) => e.key === 'Enter' && void saveSecret()}
        placeholder="Optional bearer token…"
      />
      <button
        type="button"
        class="btn"
        disabled={!secretDraft.trim() || secretBusy}
        onclick={() => void saveSecret()}
      >
        <KeyRound size={14} strokeWidth={1.75} />
        <span>Save key</span>
      </button>
      <button
        type="button"
        class="btn"
        disabled={!secretSet || secretBusy}
        onclick={() => void removeSecret()}
      >
        <Trash2 size={14} strokeWidth={1.75} />
        <span>Clear key</span>
      </button>
    </div>
  </div>
{:else if prefs.aiProvider !== 'none'}
  {const cloudId = $derived(prefs.aiProvider)}
  <div class="block">
    <label class="row-label" for="ai-cloud-model">{CLOUD_LABELS[cloudId]} model</label>
    <div class="row-desc">Default: <code>{DEFAULT_AI_CLOUD_MODELS[cloudId]}</code></div>
    <div class="ai-field-row">
      <input
        id="ai-cloud-model"
        class="ai-input"
        type="text"
        bind:value={cloudModelDraft}
        onblur={() => commitCloudModel(cloudId)}
        onkeydown={(e) => e.key === 'Enter' && commitCloudModel(cloudId)}
        placeholder={DEFAULT_AI_CLOUD_MODELS[cloudId]}
      />
      <button type="button" class="btn" onclick={() => commitCloudModel(cloudId)}>
        Save model
      </button>
    </div>
  </div>

  <div class="block">
    <div class="key-head">
      <label class="row-label" for="ai-cloud-key">{CLOUD_LABELS[cloudId]} API key</label>
      <span class={['badge', secretSet ? 'ok' : 'off']}>{statusLabel}</span>
    </div>
    <div class="row-desc">
      {#if tauri}
        Stored in your OS keychain (never saved in browser storage or board files).
      {:else}
        Held in tab-only memory and cleared automatically when you close or reload this tab.
      {/if}
    </div>
    <div class="ai-field-row">
      <input
        id="ai-cloud-key"
        class="ai-input"
        type="password"
        autocomplete="off"
        bind:value={secretDraft}
        onkeydown={(e) => e.key === 'Enter' && void saveSecret()}
        placeholder="Paste API key…"
      />
      <button
        type="button"
        class="btn"
        disabled={!secretDraft.trim() || secretBusy}
        onclick={() => void saveSecret()}
      >
        <KeyRound size={14} strokeWidth={1.75} />
        <span>Save key</span>
      </button>
      <button
        type="button"
        class="btn"
        disabled={!secretSet || secretBusy}
        onclick={() => void removeSecret()}
      >
        <Trash2 size={14} strokeWidth={1.75} />
        <span>Clear key</span>
      </button>
    </div>
  </div>
{/if}

<style>
  .privacy-head {
    display: flex;
    gap: 8px;
    align-items: center;
    margin-bottom: 4px;
    color: var(--ink);
  }

  .key-head {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 10px;
    align-items: center;
    justify-content: space-between;
  }

  .key-head .badge.ok {
    color: color-mix(in srgb, var(--c-green) 78%, var(--ink));
  }

  .ai-select,
  .ai-input {
    box-sizing: border-box;
    min-height: 34px;
    padding: 0 10px;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-m);
    background: var(--paper);
    color: var(--ink);
    font: 13px/1.4 var(--font-ui);
  }

  .ai-select {
    min-width: 210px;
    cursor: pointer;
  }

  .ai-input {
    flex: 1 1 220px;
    min-width: 0;
  }

  .ai-select:focus,
  .ai-input:focus {
    outline: none;
    border-color: var(--accent);
  }

  .ai-field-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    margin-top: 10px;
  }

  @media (pointer: coarse) {
    .ai-select,
    .ai-input {
      min-height: 44px;
      font-size: 14.5px;
    }
  }
</style>

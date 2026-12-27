<!--
@component Convert a lassoed or selected sketch into live Math Playground items, LaTeX, or Mermaid.
Zero-key copy-prompt handoff is always available; opt-in local/BYO-key auto-convert appears when configured.
-->
<script lang="ts">
  import Check from '@lucide/svelte/icons/check';
  import ClipboardPaste from '@lucide/svelte/icons/clipboard-paste';
  import Copy from '@lucide/svelte/icons/copy';
  import Download from '@lucide/svelte/icons/download';
  import ImageIcon from '@lucide/svelte/icons/image';
  import LoaderCircle from '@lucide/svelte/icons/loader-circle';
  import SettingsIcon from '@lucide/svelte/icons/settings';
  import Sparkles from '@lucide/svelte/icons/sparkles';
  import X from '@lucide/svelte/icons/x';
  import { getSketchConverter } from '../sketch/converters';
  import { hasApiKey } from '../sketch/keys';
  import { placeConvertedOutput } from '../sketch/place';
  import { buildSketchPrompt, type SketchFormat } from '../sketch/prompts';
  import { prefs } from '../theme/prefs.svelte';
  import Button from './Button.svelte';
  import { copyText } from './clipboard';
  import Dialog from './Dialog.svelte';
  import Segmented from './Segmented.svelte';
  import { shell, type LassoSession } from './shell.svelte';
  import Switch from './Switch.svelte';
  import { toast } from './toasts.svelte';

  let { session, onclose }: { session: LassoSession; onclose: () => void } = $props();

  const FORMAT_OPTIONS: readonly { value: SketchFormat; label: string }[] = [
    { value: 'diagram', label: 'Diagram (live)' },
    { value: 'latex', label: 'LaTeX math' },
    { value: 'mermaid', label: 'Mermaid' }
  ];

  let format = $state<SketchFormat>('diagram');
  let hint = $state('');
  let reply = $state('');
  let replaceSource = $state(false);
  let placing = $state(false);
  let placeError = $state('');

  let copiedPrompt = $state(false);
  let copiedImage = $state(false);
  let copyPromptTimer: ReturnType<typeof setTimeout> | undefined;
  let copyImageTimer: ReturnType<typeof setTimeout> | undefined;

  let keyConfigured = $state(false);
  let converting = $state(false);
  let convertStatus = $state('');
  let convertError = $state('');
  let abortController: AbortController | null = null;

  const prompt = $derived(buildSketchPrompt(format, hint));
  const itemCount = $derived(session.objectIds.length);
  const converter = $derived(
    prefs.aiProvider === 'none' ? undefined : getSketchConverter(prefs.aiProvider)
  );
  const localUrlValid = $derived.by(() => {
    const raw = prefs.aiLocalUrl.trim();
    if (!raw) return false;
    try {
      const parsed = new URL(raw);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  });
  const canAutoConvert = $derived(
    Boolean(
      prefs.aiProvider !== 'none' &&
        converter &&
        (prefs.aiProvider === 'local' ? localUrlValid : keyConfigured)
    )
  );

  $effect(() => {
    const provider = prefs.aiProvider;
    if (provider === 'none' || provider === 'local') {
      keyConfigured = false;
      return;
    }
    let cancelled = false;
    void hasApiKey(provider)
      .then((exists) => {
        if (!cancelled) keyConfigured = exists;
      })
      .catch(() => {
        if (!cancelled) keyConfigured = false;
      });
    return () => {
      cancelled = true;
    };
  });

  $effect(() => {
    return () => {
      abortController?.abort();
      clearTimeout(copyPromptTimer);
      clearTimeout(copyImageTimer);
    };
  });

  function closeDialog() {
    abortController?.abort();
    onclose();
  }

  function openAiSettings() {
    abortController?.abort();
    onclose();
    shell.settingsTab = 'ai';
    shell.settings = true;
  }

  async function copyPrompt() {
    const ok = await copyText(prompt);
    if (!ok) {
      toast({ text: 'Could not copy prompt automatically.', tone: 'problem' });
      return;
    }
    copiedPrompt = true;
    clearTimeout(copyPromptTimer);
    copyPromptTimer = setTimeout(() => (copiedPrompt = false), 1500);
  }

  async function copyImage() {
    try {
      const blob = await session.toBlob();
      if (!blob) {
        toast({ text: 'Could not prepare PNG image. Use Download PNG instead.', tone: 'problem' });
        return;
      }
      if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
        toast('Image copy is unavailable here. Use Download PNG instead.');
        return;
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      copiedImage = true;
      clearTimeout(copyImageTimer);
      copyImageTimer = setTimeout(() => (copiedImage = false), 1500);
    } catch {
      toast('Image copy is unavailable (common on plain-HTTP iPad). Use Download PNG instead.');
    }
  }

  function downloadPng() {
    const link = document.createElement('a');
    link.href = session.dataUrl;
    link.download = 'sketch.png';
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  async function pasteReply() {
    try {
      if (!navigator.clipboard?.readText) {
        toast('Paste directly into the reply box with Ctrl+V, ⌘V, or long-press Paste.');
        return;
      }
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        toast('Clipboard text is empty.');
        return;
      }
      reply = text;
      placeError = '';
    } catch {
      toast('Clipboard read is blocked here. Paste directly into the reply box.');
    }
  }

  async function runAutoConvert() {
    if (!converter || converting) return;
    convertError = '';
    placeError = '';
    convertStatus = `Converting with ${converter.label}…`;

    const controller = new AbortController();
    abortController = controller;
    converting = true;

    try {
      const blob = await session.toBlob();
      if (controller.signal.aborted) return;
      if (!blob) {
        throw new Error('Could not export the sketch crop as a PNG.');
      }
      const result = await converter.convert({
        image: blob,
        format,
        hint: hint.trim() || undefined,
        signal: controller.signal
      });
      if (controller.signal.aborted) return;
      if (!result.raw.trim()) {
        throw new Error(`${converter.label} returned an empty response.`);
      }
      reply = result.raw;
      convertStatus = `Converted with ${converter.label}. Review and place beside sketch.`;
      toast('Sketch converted — review and click Place beside sketch.');
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        convertStatus = 'Conversion cancelled.';
      } else {
        convertStatus = '';
        const message = err instanceof Error ? err.message : 'Auto-conversion failed.';
        convertError = message;
        toast({ text: message, tone: 'problem' });
      }
    } finally {
      if (abortController === controller) {
        abortController = null;
        converting = false;
      }
    }
  }

  function cancelConvert() {
    abortController?.abort();
  }

  async function place() {
    if (placing) return;
    placeError = '';
    placing = true;
    try {
      const result = await placeConvertedOutput(
        reply,
        format,
        session.bounds,
        session.homeBoardId,
        { replaceSourceIds: replaceSource ? session.objectIds : undefined }
      );
      if (!result.ok) {
        placeError = result.reason ?? 'Could not place converted output.';
        return;
      }
      const count = result.count ?? 0;
      toast(
        replaceSource
          ? `Replaced sketch with ${count} ${count === 1 ? 'item' : 'items'}.`
          : `Placed ${count} ${count === 1 ? 'item' : 'items'} beside sketch.`
      );
      closeDialog();
    } finally {
      placing = false;
    }
  }
</script>

<Dialog title="Convert sketch" width={560} onclose={closeDialog}>
  <div class="lasso-dialog">
    <figure class="preview-card">
      <div class="preview-frame">
        <img src={session.dataUrl} alt="Cropped handwritten sketch preview" />
      </div>
      <figcaption class="preview-caption">
        {session.width}×{session.height} px · {itemCount} {itemCount === 1 ? 'item' : 'items'}
      </figcaption>
    </figure>

    <div class="field">
      <span class="field-label">Target format</span>
      <Segmented
        label="Target format"
        options={FORMAT_OPTIONS}
        value={format}
        onchange={(next) => {
          format = next;
          placeError = '';
        }}
      />
    </div>

    <div class="field">
      <label class="field-label" for="lasso-hint">Optional hint</label>
      <input
        id="lasso-hint"
        class="text-input"
        type="text"
        bind:value={hint}
        placeholder="e.g. 2D graph of y = x², clean equation, flowchart…"
      />
    </div>

    <div class="handoff-box">
      <div class="handoff-head">
        <span class="field-label">Copy prompt &amp; sketch</span>
        <span class="hint-text">Works offline with any AI chat — no API key needed</span>
      </div>
      <div class="handoff-actions">
        <Button icon={copiedPrompt ? Check : Copy} onclick={() => void copyPrompt()}>
          {copiedPrompt ? 'Copied' : 'Copy prompt'}
        </Button>
        <Button icon={copiedImage ? Check : ImageIcon} onclick={() => void copyImage()}>
          {copiedImage ? 'Copied' : 'Copy image'}
        </Button>
        <Button icon={Download} onclick={downloadPng}>Download PNG</Button>
      </div>
    </div>

    {#if canAutoConvert && converter}
      <div class="auto-box">
        <div class="auto-row">
          {#if converting}
            <span class="status-line" aria-live="polite">
              <LoaderCircle size={15} class="spin" />
              <span>{convertStatus || `Converting with ${converter.label}…`}</span>
            </span>
            <Button icon={X} onclick={cancelConvert}>Cancel</Button>
          {:else}
            <Button icon={Sparkles} onclick={() => void runAutoConvert()}>
              Auto-convert with {converter.label}
            </Button>
            {#if convertStatus}
              <span class="status-line done" aria-live="polite">{convertStatus}</span>
            {/if}
          {/if}
        </div>
        {#if convertError}
          <p class="error-text" role="alert">{convertError}</p>
        {/if}
      </div>
    {/if}

    <div class="field">
      <div class="reply-head">
        <label class="field-label" for="lasso-reply">AI reply</label>
        <Button tone="quiet" icon={ClipboardPaste} onclick={() => void pasteReply()}>Paste</Button>
      </div>
      <textarea
        id="lasso-reply"
        class="reply-input"
        rows="5"
        bind:value={reply}
        oninput={() => {
          if (placeError) placeError = '';
        }}
        placeholder="Paste AI reply here (math-playground/diagram JSON, LaTeX, or Mermaid)..."
      ></textarea>
      {#if placeError}
        <p class="error-text" role="alert">{placeError}</p>
      {/if}
    </div>

    <div class="replace-toggle">
      <Switch
        label="Replace original strokes"
        on={replaceSource}
        onchange={(next) => (replaceSource = next)}
      />
    </div>
  </div>

  {#snippet actions()}
    <div class="footer-row">
      <button type="button" class="settings-link" onclick={openAiSettings}>
        <SettingsIcon size={14} strokeWidth={1.75} />
        <span>Configure local / BYO-key AI…</span>
      </button>
      <div class="footer-buttons">
        <Button tone="quiet" onclick={closeDialog}>Cancel</Button>
        <Button tone="strong" disabled={!reply.trim() || placing} onclick={() => void place()}>
          {placing ? 'Placing…' : 'Place beside sketch'}
        </Button>
      </div>
    </div>
  {/snippet}
</Dialog>

<style>
  .lasso-dialog {
    display: grid;
    gap: 14px;
    margin-top: 6px;
  }

  .preview-card {
    margin: 0;
    display: grid;
    gap: 6px;
  }

  .preview-frame {
    padding: 8px;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-m);
    background: #ffffff;
  }

  .preview-frame img {
    display: block;
    max-width: 100%;
    max-height: 180px;
    margin: 0 auto;
    object-fit: contain;
  }

  .preview-caption {
    color: var(--muted);
    font-size: 12px;
    text-align: right;
  }

  .field {
    display: grid;
    gap: 6px;
  }

  .field-label {
    color: var(--ink);
    font-size: 13px;
    font-weight: 500;
  }

  .hint-text {
    color: var(--muted);
    font-size: 12px;
  }

  .text-input,
  .reply-input {
    width: 100%;
    box-sizing: border-box;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-m);
    background: var(--paper);
    color: var(--ink);
    font: 13.5px/1.45 var(--font-ui);
    padding: 8px 10px;
    transition: border-color var(--fast);
  }

  .text-input:focus,
  .reply-input:focus {
    outline: none;
    border-color: var(--accent);
  }

  .reply-input {
    resize: vertical;
    min-height: 104px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12.5px;
  }

  .handoff-box,
  .auto-box {
    display: grid;
    gap: 8px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: var(--r-m);
    background: color-mix(in srgb, var(--raised) 55%, var(--surface));
  }

  .handoff-head,
  .reply-head {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 12px;
    align-items: center;
    justify-content: space-between;
  }

  .handoff-actions,
  .auto-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }

  .status-line {
    display: inline-flex;
    gap: 7px;
    align-items: center;
    color: var(--ink);
    font-size: 12.5px;
  }

  .status-line.done {
    color: color-mix(in srgb, var(--c-green) 78%, var(--ink));
  }

  .status-line :global(.spin) {
    animation: spin 900ms linear infinite;
  }

  .error-text {
    margin: 0;
    color: var(--c-red);
    font-size: 12.5px;
    line-height: 1.4;
    word-break: break-word;
  }

  .replace-toggle {
    display: flex;
    align-items: center;
  }

  .replace-toggle :global([role='switch']) {
    width: 100%;
    color: var(--ink);
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
  }

  .footer-row {
    display: flex;
    flex: 1 1 auto;
    flex-wrap: wrap;
    gap: 10px 14px;
    align-items: center;
    justify-content: space-between;
  }

  .footer-buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    margin-left: auto;
  }

  .settings-link {
    display: inline-flex;
    gap: 6px;
    align-items: center;
    padding: 4px 2px;
    border: 0;
    background: none;
    color: var(--muted);
    font-size: 12.5px;
    cursor: pointer;
    transition: color var(--fast);
  }

  @media (hover: hover) {
    .settings-link:hover {
      color: var(--ink);
    }
  }

  @media (pointer: coarse) {
    .text-input,
    .settings-link,
    .replace-toggle :global([role='switch']),
    .lasso-dialog :global([role='radio']) {
      min-height: 44px;
    }
  }

  @keyframes spin {
    to {
      rotate: 360deg;
    }
  }
</style>

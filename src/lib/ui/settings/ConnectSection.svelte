<!-- @component Automatic backup folder, disk delay, iPad pairing QR code (lazy-loaded), and LAN sync. -->
<script lang="ts">
  import Check from '@lucide/svelte/icons/check';
  import Copy from '@lucide/svelte/icons/copy';
  import Download from '@lucide/svelte/icons/download';
  import Folder from '@lucide/svelte/icons/folder';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import Wifi from '@lucide/svelte/icons/wifi';
  import { chooseSaveFolder, diskSync, isTauriApp, openSaveFolder } from '../../board/autosave';
  import { liveSync } from '../../board/live-sync';
  import {
    allowFirewallAccess,
    checkFirewallStatus,
    connectToLanUrl,
    lanSync,
    pairWithCode,
    regenerateSyncToken,
    startSyncServer,
    stopSyncServer,
    syncNow
  } from '../../board/sync';
  import { prefs } from '../../theme/prefs.svelte';
  import { attempt } from '../actions';
  import { copyText } from '../clipboard';
  import { run } from '../commands';
  import Segmented from '../Segmented.svelte';
  import { shell } from '../shell.svelte';
  import { toast } from '../toasts.svelte';

  let { onclose }: { onclose: () => void } = $props();

  const DISK_DELAYS = [
    { value: 1000, label: '1s' },
    { value: 3000, label: '3s' },
    { value: 5000, label: '5s' },
    { value: 10000, label: '10s' }
  ] as const;

  // Universal iPad / Tablet QR Connect (no hardcoded personal IP).
  const FALLBACK_WEB_URL = 'https://arsitur.github.io/math-playground/';
  const dynamicWebUrl =
    typeof window !== 'undefined' &&
    /^https?:/i.test(window.location.href) &&
    !/^https?:\/\/tauri\.localhost(?:[:/]|$)/i.test(window.location.href)
      ? window.location.origin + window.location.pathname
      : FALLBACK_WEB_URL;

  const qrTarget = $derived(
    isTauriApp() && lanSync.serverRunning && lanSync.serverUrl
      ? lanSync.serverUrl
      : dynamicWebUrl
  );
  const isTouchDevice =
    typeof navigator !== 'undefined' &&
    (/iPad|iPhone|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
  let qrSvg = $state('');
  let copiedUrl = $state(false);
  let pairInput = $state('');
  let pinInput = $state('');
  let pairing = $state(false);
  let fixingFirewall = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  $effect(() => {
    if (isTauriApp()) void checkFirewallStatus();
  });

  async function fixFirewall() {
    if (fixingFirewall) return;
    fixingFirewall = true;
    try {
      const ok = await allowFirewallAccess();
      if (ok) {
        toast('Windows Firewall updated — iPads can now connect on port 5180–5195.');
      } else if (lanSync.error) {
        toast({ text: lanSync.error, tone: 'problem' });
      }
    } finally {
      fixingFirewall = false;
    }
  }

  const formattedPairCode = $derived(
    lanSync.pairCode && lanSync.pairCode.length === 6
      ? `${lanSync.pairCode.slice(0, 3)} ${lanSync.pairCode.slice(3)}`
      : null
  );

  async function submitPin() {
    if (!pinInput.trim() || pairing) return;
    pairing = true;
    try {
      const ok = await pairWithCode(pinInput);
      if (ok) {
        pinInput = '';
        toast('Paired! This device stays connected across PC restarts.');
      } else if (lanSync.error) {
        toast({ text: lanSync.error, tone: 'problem' });
      }
    } finally {
      pairing = false;
    }
  }

  async function pairWithPc() {
    if (!pairInput.trim() || pairing) return;
    pairing = true;
    try {
      const ok = await connectToLanUrl(pairInput);
      if (ok) {
        pairInput = '';
        toast('Paired with your PC — live sync is active.');
      } else if (lanSync.error) {
        toast({ text: lanSync.error, tone: 'problem' });
      }
    } finally {
      pairing = false;
    }
  }

  $effect(() => {
    return () => clearTimeout(copyTimer);
  });

  $effect(() => {
    const url = qrTarget;
    let cancelled = false;
    void import('qrcode')
      .then(({ default: QRCode }) =>
        QRCode.toString(url, {
          type: 'svg',
          margin: 1,
          width: 168,
          color: { dark: '#0f172a', light: '#ffffff' }
        })
      )
      .then((svg) => {
        if (!cancelled) qrSvg = svg;
      })
      .catch(() => {
        if (!cancelled) qrSvg = '';
      });
    return () => {
      cancelled = true;
    };
  });

  async function copyUrl() {
    const ok = await copyText(qrTarget);
    if (!ok) {
      toast({ text: 'Copy failed — select the link manually.', tone: 'problem' });
      return;
    }
    copiedUrl = true;
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => (copiedUrl = false), 1500);
  }

  async function toggleLanServer() {
    if (lanSync.serverRunning) {
      await stopSyncServer();
      toast('iPad Wi-Fi sync stopped.');
    } else {
      const info = await startSyncServer();
      if (info?.running) {
        toast(`iPad Wi-Fi sync running at ${info.url}`);
      } else if (lanSync.error) {
        toast({ text: lanSync.error, tone: 'problem' });
      }
    }
  }

  async function rotatePairingToken() {
    const info = await regenerateSyncToken();
    if (info?.running) {
      toast('New pairing token generated. Rescan the QR code on your iPad.');
    } else if (lanSync.error) {
      toast({ text: lanSync.error, tone: 'problem' });
    }
  }

  function openConflicts() {
    onclose();
    shell.syncConflicts = true;
  }
</script>

<div class="block">
  <div class="row-label">Automatic backup folder</div>
  <div class="row-desc">
    {#if diskSync.folder}
      Mirroring boards automatically to <code>{diskSync.folder}</code>.
    {:else}
      Boards auto-save silently in browser storage. Choose a folder to mirror portable <code>.board.json</code> backups too.
    {/if}
  </div>
  <div class="btn-row">
    {#if diskSync.canChooseFolder}
      <button
        type="button"
        class="btn"
        onclick={() =>
          void attempt(async () => {
            if (await chooseSaveFolder()) {
              toast(`Auto-saving boards to ${diskSync.folder ?? 'selected folder'}.`);
            }
          })}
      >
        <Folder size={14} strokeWidth={1.75} />
        <span>{diskSync.folder ? 'Change folder' : 'Choose folder'}</span>
      </button>
    {/if}
    {#if isTauriApp() && diskSync.folder}
      <button type="button" class="btn" onclick={() => void attempt(openSaveFolder)}>
        Open folder
      </button>
    {/if}
    <button type="button" class="btn" onclick={() => run('boards.export')}>
      <Download size={14} strokeWidth={1.75} />
      <span>Export all boards</span>
    </button>
  </div>
</div>

<div class="row">
  <div class="row-copy">
    <div class="row-label">Disk backup delay</div>
    <div class="row-desc">Wait after your last edit before writing backup files to disk (browser saves silently).</div>
  </div>
  <Segmented
    label="Disk backup delay"
    options={DISK_DELAYS}
    value={prefs.diskSyncDelayMs}
    onchange={(diskSyncDelayMs) => prefs.update({ diskSyncDelayMs })}
  />
</div>

<div class="row">
  <div class="row-copy">
    <div class="row-label">Follow synced edits</div>
    <div class="row-desc">Automatically pan and zoom to follow where you are writing or editing on your paired device.</div>
  </div>
  <Segmented
    label="Follow synced edits"
    options={[
      { value: 'on', label: 'On' },
      { value: 'off', label: 'Off' }
    ]}
    value={prefs.syncFollowCamera ? 'on' : 'off'}
    onchange={(v) => prefs.update({ syncFollowCamera: v === 'on' })}
  />
</div>

<div class="block qr-card">
  <div class="qr-left">
    <div class="row-label">iPad / tablet pairing & Wi-Fi sync</div>
    <div class="row-desc">
      {#if isTauriApp()}
        {lanSync.serverRunning
          ? 'Live instant sync active — strokes & edits stream between PC and iPad in real time.'
          : 'Turn on local Wi-Fi sync to pair any iPad on the same network. Windows may ask once to allow LAN access.'}
      {:else if lanSync.authExpired}
        {lanSync.error ?? 'Pairing token expired or invalid — rescan the QR code on your PC.'}
      {:else if lanSync.connected && liveSync.connected}
        Live instant sync active — strokes & edits stream with your computer in real time.
      {:else if lanSync.connected}
        Connected to your computer over Wi-Fi. Boards sync automatically while visible.
      {:else}
        Scan with any iPad or tablet camera, then tap <strong>Share → Add to Home Screen</strong> for a full-screen offline app.
      {/if}
    </div>

    <div class="btn-row">
      {#if isTauriApp()}
        <button
          type="button"
          class={['btn', { activeBtn: lanSync.serverRunning }]}
          onclick={() => void toggleLanServer()}
        >
          <Wifi size={14} strokeWidth={1.75} />
          <span>{lanSync.serverRunning ? 'Stop Wi-Fi sync' : 'Enable Wi-Fi sync'}</span>
        </button>
        {#if lanSync.serverRunning}
          <button
            type="button"
            class="btn"
            onclick={() => void rotatePairingToken()}
          >
            <RotateCcw size={14} strokeWidth={1.75} />
            <span>Regenerate token</span>
          </button>
        {/if}
      {:else if lanSync.connected}
        <button
          type="button"
          class="btn"
          disabled={lanSync.syncing || lanSync.authExpired}
          onclick={() => void syncNow().then((ok) => ok && toast('Boards synced with your PC.'))}
        >
          <RefreshCw size={14} strokeWidth={1.75} />
          <span>{lanSync.syncing ? 'Syncing…' : 'Sync now'}</span>
        </button>
      {/if}
      {#if lanSync.conflicts.length > 0}
        <button
          type="button"
          class="btn conflictBtn"
          onclick={openConflicts}
        >
          <span>
            {lanSync.conflicts.length === 1
              ? 'Resolve conflict (1)'
              : `Resolve conflicts (${lanSync.conflicts.length})`}
          </span>
        </button>
      {/if}
    </div>

    {#if isTauriApp() && lanSync.serverRunning && formattedPairCode}
      <div class="pin-card">
        <span class="pin-label">6-digit pairing code</span>
        <strong class="pin-code">{formattedPairCode}</strong>
        <span class="pin-hint">Enter once on your iPad Home Screen app — stays paired across PC restarts.</span>
      </div>
    {/if}

    {#if isTauriApp() && lanSync.firewallSupported && lanSync.firewallAllowed === false}
      <div class="firewall-card" role="status" aria-live="polite">
        <span class="firewall-text">Windows Firewall may block iPads on port 5180–5195.</span>
        <button
          type="button"
          class="btn"
          disabled={fixingFirewall}
          onclick={() => void fixFirewall()}
        >
          {fixingFirewall ? 'Waiting for approval…' : 'Allow in Windows Firewall'}
        </button>
      </div>
    {/if}

    {#if !isTauriApp() && lanSync.connected && lanSync.authExpired}
      <form
        class="pair-row"
        onsubmit={(e) => {
          e.preventDefault();
          void submitPin();
        }}
      >
        <input
          class="pair-input pin-input"
          type="text"
          inputmode="numeric"
          maxlength="16"
          bind:value={pinInput}
          placeholder="123 456"
          aria-label="6-digit pairing code from PC"
          autocomplete="one-time-code"
        />
        <button type="submit" class="btn activeBtn" disabled={pairing || pinInput.replace(/\D/g, '').length !== 6}>
          {pairing ? 'Pairing…' : 'Pair'}
        </button>
      </form>
    {/if}

    <div class="url-box">
      <code>{qrTarget}</code>
      <button type="button" class="btn-ghost" onclick={() => void copyUrl()}>
        {#if copiedUrl}
          <Check size={14} strokeWidth={2} />
          <span>Copied</span>
        {:else}
          <Copy size={14} strokeWidth={1.75} />
          <span>Copy</span>
        {/if}
      </button>
    </div>

    {#if isTouchDevice && !lanSync.serverRunning}
      <form
        class="pair-row"
        onsubmit={(e) => {
          e.preventDefault();
          void pairWithPc();
        }}
      >
        <input
          class="pair-input"
          type="url"
          bind:value={pairInput}
          placeholder="Paste PC sync link (http://192.168.x.x:5180/#sync=...)"
          aria-label="PC sync pairing link"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
        />
        <button type="submit" class="btn" disabled={pairing || !pairInput.trim()}>
          {pairing ? 'Pairing…' : 'Connect'}
        </button>
      </form>
    {/if}
  </div>
  <div class="qr-frame" aria-label="QR code to open on iPad">
    {#if qrSvg}
      {@html qrSvg}
    {/if}
  </div>
</div>

<style>
  .pair-row {
    display: flex;
    gap: 6px;
    margin-top: 8px;
  }

  .pair-input {
    flex: 1;
    min-width: 0;
    height: 36px;
    padding: 0 10px;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-s);
    background: var(--raised);
    color: var(--ink);
    font-size: 13px;
  }

  .pair-input:focus {
    outline: 1.5px solid var(--accent);
    outline-offset: 0;
  }

  .pin-card {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 8px 10px;
    margin-bottom: 8px;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-s);
    background: var(--raised);
  }

  .pin-label {
    color: var(--muted);
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }

  .pin-code {
    color: var(--ink);
    font-size: 22px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.12em;
  }

  .pin-hint {
    color: var(--muted);
    font-size: 12px;
  }

  .firewall-card {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    padding: 8px 10px;
    margin-bottom: 8px;
    border: 1px solid var(--line-strong);
    border-radius: var(--r-s);
    background: var(--raised);
  }

  .firewall-text {
    color: var(--muted);
    font-size: 12.5px;
  }

  .pin-input {
    font-size: 18px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.14em;
    text-align: center;
  }

  @media (pointer: coarse) {
    .pair-input,
    .pin-input {
      min-height: 44px;
      font-size: 16px;
    }
  }
</style>

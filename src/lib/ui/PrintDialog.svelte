<!-- @component Modal to configure light-paper PDF printing and export. -->
<script lang="ts">
  import Printer from '@lucide/svelte/icons/printer';
  import { tick } from 'svelte';
  import { board } from '../board/current.svelte';
  import { boundsOf } from '../board/geometry';
  import Button from './Button.svelte';
  import Dialog from './Dialog.svelte';
  import {
    MAX_PRINT_PAGES,
    planPrintPages,
    triggerBoardPrint,
    type PaperSize,
    type PrintMode,
    type PrintOrientation
  } from './print';
  import Segmented from './Segmented.svelte';

  let { onclose }: { onclose: () => void } = $props();

  let mode = $state<PrintMode>('view');
  let paper = $state<PaperSize>('a4');
  let orientation = $state<PrintOrientation>('landscape');

  const modeOptions: readonly { value: PrintMode; label: string }[] = [
    { value: 'view', label: 'Current view' },
    { value: 'tiled', label: 'Auto-tiled pages' }
  ];
  const paperOptions: readonly { value: PaperSize; label: string }[] = [
    { value: 'a4', label: 'A4' },
    { value: 'letter', label: 'Letter' }
  ];
  const orientationOptions: readonly { value: PrintOrientation; label: string }[] = [
    { value: 'landscape', label: 'Landscape' },
    { value: 'portrait', label: 'Portrait' }
  ];

  const bounds = $derived.by(() => {
    const objects = board.order
      .map((id) => board.objects.get(id))
      .filter((o) => o !== undefined && o.type !== 'thread');
    return boundsOf(objects);
  });

  const plan = $derived(planPrintPages(bounds, paper, orientation));

  const previewLabel = $derived.by(() => {
    if (mode === 'view') return '1 page (current view)';
    const count = plan.pages.length;
    return `${count} ${count === 1 ? 'page' : 'pages'} (${plan.cols}×${plan.rows})`;
  });

  function printBoard() {
    const opts = { mode, paper, orientation, bounds };
    onclose();
    void tick().then(() => triggerBoardPrint(opts));
  }
</script>

<Dialog title="Print / Export PDF" width={420} {onclose}>
  <div class="fields">
    <div class="field">
      <span class="label">Mode</span>
      <Segmented
        label="Print mode"
        options={modeOptions}
        value={mode}
        onchange={(value) => (mode = value)}
      />
    </div>

    <div class="field">
      <span class="label">Paper</span>
      <Segmented
        label="Paper size"
        options={paperOptions}
        value={paper}
        onchange={(value) => (paper = value)}
      />
    </div>

    <div class="field">
      <span class="label">Orientation</span>
      <Segmented
        label="Orientation"
        options={orientationOptions}
        value={orientation}
        onchange={(value) => (orientation = value)}
      />
    </div>
  </div>

  <div class="preview">
    <span class="preview-count">{previewLabel}</span>
    {#if mode === 'tiled' && plan.capped}
      <span class="preview-note">Scaled to fit the {MAX_PRINT_PAGES}-page limit.</span>
    {:else}
      <span class="preview-note">Uses light paper with dark ink and hides floating UI.</span>
    {/if}
  </div>

  {#snippet actions()}
    <Button onclick={onclose}>Cancel</Button>
    <Button tone="strong" icon={Printer} onclick={printBoard}>Print / Save PDF</Button>
  {/snippet}
</Dialog>

<style>
  .fields {
    display: grid;
    gap: 14px;
    margin-top: 4px;
  }

  .field {
    display: grid;
    gap: 6px;
  }

  .label {
    color: var(--muted);
    font-size: 12.5px;
    font-weight: 500;
  }

  .preview {
    display: grid;
    gap: 3px;
    margin-top: 16px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: var(--r-m);
    background: var(--raised);
  }

  .preview-count {
    color: var(--ink);
    font-size: 13.5px;
    font-weight: 600;
  }

  .preview-note {
    color: var(--muted);
    font-size: 12.5px;
    line-height: 1.4;
  }
</style>

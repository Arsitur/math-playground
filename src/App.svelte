<script lang="ts">
  import { onMount } from 'svelte';
  import Board from './lib/board/Board.svelte';
  import { flushDiskSync, initAutoSave, syncBoardToDisk } from './lib/board/autosave';
  import { board, keeper, newBoard, openBoard } from './lib/board/current.svelte';
  import { initPencilBridge } from './lib/board/pencil-bridge';
  import { initLanSync, lanSync, setSyncConflictHandler } from './lib/board/sync';
  import { isTauriApp } from './lib/board/autosave';
  import type { Point } from './lib/board/types';
  import { isTyping } from './lib/board/typing';
  import { exampleHere } from './lib/examples/open';
  import { loadUserExamples } from './lib/examples/user';
  import {
    importGoodNotesAsNewBoard,
    importGoodNotesToBoard,
    isGoodNotesOrPdfFile
  } from './lib/import/goodnotes';
  import { attempt, openFile, registerKinds, showBoard, showExample, showPage } from './lib/ui/actions';
  import { lastBoard, linkTo, pointAt, pointedAt, type Place } from './lib/ui/address';
  import { addPictures, initPasteHost, listenToClipboard, pasteText } from './lib/ui/clipboard';
  import { tryImportDiagram } from './lib/ui/diagram-import';
  import { run } from './lib/ui/commands';
  import ConfirmDelete from './lib/ui/ConfirmDelete.svelte';
  import EmptyHint from './lib/ui/EmptyHint.svelte';
  import History from './lib/ui/History.svelte';
  import { keepInks, recallInks } from './lib/ui/inks';
  import LassoDialog from './lib/ui/LassoDialog.svelte';
  import Library from './lib/ui/Library.svelte';
  import LostHint from './lib/ui/LostHint.svelte';
  import Menu from './lib/ui/Menu.svelte';
  import Palette from './lib/ui/Palette.svelte';
  import PrintDialog from './lib/ui/PrintDialog.svelte';
  import { boardItems, selectionItems } from './lib/ui/selection-items';
  import SelectionBar from './lib/ui/SelectionBar.svelte';
  import { shell } from './lib/ui/shell.svelte';
  import Shortcuts from './lib/ui/Shortcuts.svelte';
  import SyncConflictDialog from './lib/ui/SyncConflictDialog.svelte';
  import { listenToKeyboard } from './lib/ui/keyboard';
  import { besideTools } from './lib/ui/room';
  import { listenToKeys } from './lib/ui/shortcuts';
  import SidePanel from './lib/ui/SidePanel.svelte';
  import { anythingOpen } from './lib/ui/stack';
  import Trail from './lib/trail/Trail.svelte';
  import Toast from './lib/ui/Toast.svelte';
  import { toast } from './lib/ui/toasts.svelte';
  import Toolbar from './lib/ui/Toolbar.svelte';
  import Tooltip from './lib/ui/Tooltip.svelte';
  import TopLeft from './lib/ui/TopLeft.svelte';
  import Zoom from './lib/ui/Zoom.svelte';

  registerKinds();
  recallInks();

  /** Writing takes its size from its letters, so they had better be there before it is. */
  async function letters() {
    const late = new Promise((then) => setTimeout(then, 400));
    await Promise.race([document.fonts.load('500 22px "CMU Serif"'), late]).catch(() => {});
  }

  async function start() {
    const wanted = pointedAt();
    await letters();
    if (wanted?.k === 'example') {
      await showExample(wanted.id);
      if (board.loaded) return;
    }
    const id = wanted?.k === 'board' ? wanted.id : lastBoard();
    try {
      await (id ? openBoard(id) : newBoard());
    } catch {
      await newBoard();
      toast({
        text: 'This browser does not let the page store anything. Export your board to keep it.',
        tone: 'problem'
      });
    }
    if (wanted && wanted.k !== 'board') showPage(wanted.k === 'boards' ? 'boards' : 'examples');
  }

  /** The board itself, whatever covers it. An example stays an example until saved to Boards. */
  const open = $derived.by((): Place => {
    const example = (keeper.untouched || keeper.sandbox) ? exampleHere() : null;
    return example ? { k: 'example', id: example } : { k: 'board', id: board.id };
  });
  const here = $derived<Place>(shell.page ? { k: shell.page } : open);

  $effect(() => {
    if (!board.loaded) return;
    const at = pointedAt();
    // somebody changed the example: that is still the same page, with an address of its own now
    pointAt(here, here.k === 'board' && at?.k === 'example' && at.id === exampleHere());
  });

  /** The address changed: a link was followed, or the person went back. */
  function moved() {
    const at = pointedAt();
    if (at && at.id === undefined) showPage(at.k);
    else if (!at || linkTo(at) === linkTo(open)) showPage(null);
    else {
      const shown = at.k === 'example' ? showExample(at.id) : showBoard(at.id);
      // what cannot be opened does not stay in the address
      void shown.then((isLast) => isLast && pointAt(here, true));
    }
  }

  $effect(() => {
    document.title = `${board.name || 'Untitled'} – Math playground`;
  });
  $effect(() => keepInks());

  let warned = false;
  $effect(() => {
    const { status, problem } = keeper;
    if (status === 'saved') warned = false;
    // every new try would bring it up again
    if (status !== 'failed' || !problem || warned) return;
    warned = true;
    toast({ text: problem, tone: 'problem', action: { label: 'Export', run: () => run('board.export') } });
  });

  let promptedPair = false;
  $effect(() => {
    if (isTauriApp() || !lanSync.connected || !lanSync.authExpired || promptedPair) return;
    promptedPair = true;
    toast({
      text: 'Enter the 6-digit pairing code from your PC.',
      action: {
        label: 'Pair',
        run: () => {
          shell.settingsTab = 'connect';
          shell.settings = true;
        }
      }
    });
  });

  onMount(() => {
    initPasteHost();
    let mounted = true;
    let stopSync: (() => void) | null = null;
    setSyncConflictHandler((conflict) => {
      toast({
        text: `Sync conflict on "${conflict.name || 'Untitled'}" — both versions kept.`,
        tone: 'problem',
        action: { label: 'Resolve', run: () => (shell.syncConflicts = true) }
      });
    });
    void initAutoSave().then(async () => {
      const stop = await initLanSync();
      if (mounted) stopSync = stop;
      else stop();
    });
    void loadUserExamples();
    keeper.onSaved = (id) => void syncBoardToDisk(id);
    void start();
    keeper.onDeleted = () =>
      void attempt(async () => {
        keeper.drop();
        await newBoard();
        showPage('boards');
        toast('This board was deleted in another window.');
      });
    const stops = [
      listenToKeys(),
      listenToKeyboard(),
      listenToClipboard(() => anythingOpen() || shell.page !== null),
      initPencilBridge()
    ];
    return () => {
      mounted = false;
      stopSync?.();
      setSyncConflictHandler(null);
      keeper.onSaved = null;
      stops.forEach((stop) => stop());
    };
  });

  /** The page may never come back from being hidden, above all on an iPad. */
  const leave = () => {
    keeper.hide();
    flushDiskSync();
  };

  let dropping = $state(false);
  /** Something of the page itself is being dragged, words in a note for example. */
  let own = false;

  const carries = (e: DragEvent, ...types: string[]) =>
    e.dataTransfer?.types.some((t) => types.includes(t)) ?? false;

  function dragOver(e: DragEvent) {
    if (own || e.defaultPrevented || !carries(e, 'Files', 'text/plain')) return;
    if (isTyping(e.target) && !carries(e, 'Files')) return;
    e.preventDefault();
    dropping = !shell.page && carries(e, 'Files');
  }

  async function drop(e: DragEvent) {
    dropping = false;
    if (own || e.defaultPrevented || !e.dataTransfer || !carries(e, 'Files', 'text/plain')) return;
    if (isTyping(e.target) && !carries(e, 'Files')) return;
    e.preventDefault();
    const at = board.camera.toBoard({ x: e.clientX, y: e.clientY });
    const files = [...e.dataTransfer.files];
    const text = e.dataTransfer.getData('text/plain');
    const isDiagramFile = (f: File) =>
      f.type === 'image/svg+xml' || /\.(?:svg|mmd|mermaid)$/i.test(f.name);
    const diagrams = files.filter(isDiagramFile);
    const goodnotes = files.filter(isGoodNotesOrPdfFile);
    const pictures = files.filter(
      (f) => f.type.startsWith('image/') && !isDiagramFile(f) && !isGoodNotesOrPdfFile(f)
    );
    const others = files.filter(
      (f) => !f.type.startsWith('image/') && !isDiagramFile(f) && !isGoodNotesOrPdfFile(f)
    );
    await attempt(async () => {
      if (diagrams.length > 0 && !shell.page) {
        for (const file of diagrams) await tryImportDiagram(await file.text(), at);
      }
      if (goodnotes.length > 0) {
        for (const file of goodnotes) {
          if (shell.page) {
            if (await importGoodNotesAsNewBoard(file)) showPage(null);
          } else {
            await importGoodNotesToBoard(file, at);
          }
        }
      }
      if (pictures.length > 0 && !shell.page) await addPictures(pictures, at);
      if (others.length > 0) await openFile(others[0]);
      else if (files.length === 0 && text && !shell.page) {
        if (!(await tryImportDiagram(text, at))) await pasteText(text, at);
      }
    });
  }

  const menuItems = (at: Point) =>
    board.selection.length > 0 ? selectionItems() : boardItems(board.camera.toBoard(at));
</script>

<svelte:window
  onpopstate={moved}
  onpagehide={leave}
  onbeforeunload={(e) => keeper.status === 'failed' && e.preventDefault()}
  ondragstart={() => (own = true)}
  ondragend={() => (own = false)}
  ondragover={dragOver}
  ondragleave={() => (dropping = false)}
  ondrop={(e) => void drop(e)}
/>
<svelte:document onvisibilitychange={() => document.hidden && leave()} />

<div class="desk" inert={shell.page !== null}>
  <Board onmenu={(at) => (shell.menu = at)} />
  <EmptyHint />
  <LostHint />
  <SelectionBar />
  <SidePanel />
  <Trail />
  <TopLeft />
  <History />
  {#if besideTools.current}<Zoom />{/if}
  {#if board.past === null}<Toolbar />{/if}
  {#if dropping}<div class="drop"></div>{/if}
</div>

{#if shell.menu}
  <Menu
    items={menuItems(shell.menu)}
    anchor={shell.menu}
    label="Board"
    onclose={() => (shell.menu = null)}
  />
{/if}
{#if shell.page}<Library page={shell.page} />{/if}
{#if shell.palette}<Palette onclose={() => (shell.palette = false)} />{/if}
{#if shell.shortcuts}<Shortcuts onclose={() => (shell.shortcuts = false)} />{/if}
{#if shell.printing}<PrintDialog onclose={() => (shell.printing = false)} />{/if}
{#if shell.settings}
  {#await import('./lib/ui/Settings.svelte') then { default: Settings }}
    <Settings
      initialSection={shell.settingsTab}
      onclose={() => {
        shell.settings = false;
        shell.settingsTab = 'general';
      }}
    />
  {/await}
{/if}
{#if shell.syncConflicts}<SyncConflictDialog onclose={() => (shell.syncConflicts = false)} />{/if}
{#if shell.lasso}<LassoDialog session={shell.lasso} onclose={() => (shell.lasso = null)} />{/if}
{#if shell.deleting}<ConfirmDelete {...shell.deleting} />{/if}
<Toast />
<Tooltip />

<style>
  .desk {
    position: absolute;
    inset: 0;
  }

  .drop {
    position: fixed;
    inset: 8px;
    z-index: 30;
    border: 2px dashed var(--accent);
    border-radius: var(--r-l);
    pointer-events: none;
  }
</style>

<script lang="ts">
  import { onMount } from 'svelte';
  import Board from './lib/board/Board.svelte';
  import { board, keeper, newBoard, openBoard } from './lib/board/current.svelte';
  import type { Point } from './lib/board/types';
  import { isTyping } from './lib/board/typing';
  import { attempt, openFile, registerKinds } from './lib/ui/actions';
  import { BOARDS, lastBoard, pointAt, pointedAt } from './lib/ui/address';
  import Boards from './lib/ui/Boards.svelte';
  import { addPictures, listenToClipboard, pasteText } from './lib/ui/clipboard';
  import { run } from './lib/ui/commands';
  import ConfirmDelete from './lib/ui/ConfirmDelete.svelte';
  import EmptyHint from './lib/ui/EmptyHint.svelte';
  import History from './lib/ui/History.svelte';
  import { keepInks, recallInks } from './lib/ui/inks';
  import Menu from './lib/ui/Menu.svelte';
  import Palette from './lib/ui/Palette.svelte';
  import { boardItems, selectionItems } from './lib/ui/selection-items';
  import SelectionBar from './lib/ui/SelectionBar.svelte';
  import { shell } from './lib/ui/shell.svelte';
  import Shortcuts from './lib/ui/Shortcuts.svelte';
  import { listenToKeyboard } from './lib/ui/keyboard';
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
    const id = wanted === null || wanted === BOARDS ? lastBoard() : wanted;
    await letters();
    try {
      await (id ? openBoard(id) : newBoard());
    } catch {
      await newBoard();
      toast({
        text: 'This browser does not let the page store anything. Export your board to keep it.',
        tone: 'problem'
      });
    }
    if (wanted === BOARDS) shell.boards = true;
  }

  /** The address changed: a link was followed, or the person went back. */
  function moved() {
    const id = pointedAt();
    if (id === BOARDS) shell.boards = true;
    else if (id && id !== board.id) {
      shell.boards = false;
      void attempt(() => openBoard(id));
    } else shell.boards = false;
  }

  $effect(() => {
    if (board.loaded) pointAt(shell.boards ? BOARDS : board.id);
  });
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

  onMount(() => {
    void start();
    keeper.onDeleted = () =>
      void attempt(async () => {
        keeper.drop();
        await newBoard();
        shell.boards = true;
        toast('This board was deleted in another window.');
      });
    const stops = [
      listenToKeys(),
      listenToKeyboard(),
      listenToClipboard(() => anythingOpen() || shell.boards)
    ];
    return () => stops.forEach((stop) => stop());
  });

  /** The page may never come back from being hidden, above all on an iPad. */
  const leave = () => keeper.hide();

  let dropping = $state(false);
  /** Something of the page itself is being dragged, words in a note for example. */
  let own = false;

  const carries = (e: DragEvent, ...types: string[]) =>
    e.dataTransfer?.types.some((t) => types.includes(t)) ?? false;

  function dragOver(e: DragEvent) {
    if (own || e.defaultPrevented || !carries(e, 'Files', 'text/plain')) return;
    if (isTyping(e.target) && !carries(e, 'Files')) return;
    e.preventDefault();
    dropping = !shell.boards && carries(e, 'Files');
  }

  async function drop(e: DragEvent) {
    dropping = false;
    if (own || e.defaultPrevented || !e.dataTransfer || !carries(e, 'Files', 'text/plain')) return;
    if (isTyping(e.target) && !carries(e, 'Files')) return;
    e.preventDefault();
    const at = board.camera.toBoard({ x: e.clientX, y: e.clientY });
    const files = [...e.dataTransfer.files];
    const text = e.dataTransfer.getData('text/plain');
    const pictures = files.filter((f) => f.type.startsWith('image/'));
    const others = files.filter((f) => !f.type.startsWith('image/'));
    await attempt(async () => {
      if (pictures.length > 0 && !shell.boards) await addPictures(pictures, at);
      if (others.length > 0) await openFile(others[0]);
      else if (files.length === 0 && text && !shell.boards) pasteText(text, at);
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

<div class="desk" inert={shell.boards}>
  <Board onmenu={(at) => (shell.menu = at)} />
  <EmptyHint />
  <SelectionBar />
  <SidePanel />
  <Trail />
  <TopLeft />
  <History />
  <div class="wide"><Zoom /></div>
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
{#if shell.boards}<Boards />{/if}
{#if shell.palette}<Palette onclose={() => (shell.palette = false)} />{/if}
{#if shell.shortcuts}<Shortcuts onclose={() => (shell.shortcuts = false)} />{/if}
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

  /* fingers pinch; the buttons would only take up room */
  @media (max-width: 860px) {
    .wide {
      display: none;
    }
  }
</style>

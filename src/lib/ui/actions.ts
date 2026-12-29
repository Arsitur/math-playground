import ArrowIcon from '@lucide/svelte/icons/move-up-right';
import Boards from '@lucide/svelte/icons/layout-grid';
import CopyIcon from '@lucide/svelte/icons/copy';
import Cut from '@lucide/svelte/icons/scissors';
import Dices from '@lucide/svelte/icons/dices';
import Download from '@lucide/svelte/icons/download';
import Duplicate from '@lucide/svelte/icons/copy-plus';
import Ellipse from '@lucide/svelte/icons/circle';
import Examples from '@lucide/svelte/icons/shapes';
import Eraser from '@lucide/svelte/icons/eraser';
import Fit from '@lucide/svelte/icons/maximize';
import FitSelection from '@lucide/svelte/icons/scan';
import Frame from '@lucide/svelte/icons/frame';
import Front from '@lucide/svelte/icons/bring-to-front';
import Back from '@lucide/svelte/icons/send-to-back';
import Hand from '@lucide/svelte/icons/hand';
import Hundred from '@lucide/svelte/icons/search';
import ImageIcon from '@lucide/svelte/icons/image-plus';
import Keyboard from '@lucide/svelte/icons/keyboard';
import Lasso from '@lucide/svelte/icons/lasso';
import Line from '@lucide/svelte/icons/slash';
import Marker from '@lucide/svelte/icons/highlighter';
import MathIcon from '@lucide/svelte/icons/sigma';
import Moon from '@lucide/svelte/icons/moon';
import Paste from '@lucide/svelte/icons/clipboard-paste';
import Pen from '@lucide/svelte/icons/pen-line';
import Plus from '@lucide/svelte/icons/plus';
import Printer from '@lucide/svelte/icons/printer';
import Rect from '@lucide/svelte/icons/square';
import Redo from '@lucide/svelte/icons/redo-2';
import Search from '@lucide/svelte/icons/command';
import Select from '@lucide/svelte/icons/mouse-pointer-2';
import SelectAll from '@lucide/svelte/icons/square-dashed-mouse-pointer';
import Text from '@lucide/svelte/icons/type';
import Trash from '@lucide/svelte/icons/trash-2';
import Undo from '@lucide/svelte/icons/undo-2';
import Unwrap from '@lucide/svelte/icons/ungroup';
import Upload from '@lucide/svelte/icons/upload';
import WandSparkles from '@lucide/svelte/icons/wand-sparkles';
import ZoomIn from '@lucide/svelte/icons/zoom-in';
import ZoomOut from '@lucide/svelte/icons/zoom-out';
import SettingsIcon from '@lucide/svelte/icons/settings';
import { chooseSaveFolder, diskSync, isTauriApp, openSaveFolder } from '../board/autosave';
import { board, live, newBoard, openBoard } from '../board/current.svelte';
import { boundsOf } from '../board/geometry';
import { duplicateBoard, exportBoard, exportBoards, importBoards } from '../board/library';
import type { ToolName } from '../board/store.svelte';
import { surface } from '../board/surface';
import { COLORS, type BoardObject, type Color, type ObjectType } from '../board/types';
import { openExample } from '../examples/open';
import {
  importGoodNotesAsNewBoard,
  importGoodNotesToBoard,
  isGoodNotesOrPdfFile
} from '../import/goodnotes';
import { inkBounds } from '../objects/ink/stroke';
import { allKinds, findKind } from '../objects/registry';
import type { LassoTarget } from '../sketch/lasso-geometry';
import { renderSketchSnapshot } from '../sketch/snapshot';
import { theme } from '../theme/theme.svelte';
import { prefs } from '../theme/prefs.svelte';
import { addPictures, canPaste, copy, cut, duplicate, paste } from './clipboard';
import { registerCommand, run, type Command } from './commands';
import { download, messageOf, pickFiles } from './files';
import { openLassoSession, shell } from './shell.svelte';
import { toast, toasts } from './toasts.svelte';

const present = () => board.past === null;
const any = () => board.selection.length > 0;
/** Something is selected that can be changed. */
const chosen = () => any() && present();
const only = (): BoardObject | undefined =>
  board.selection.length === 1 ? board.get(board.selection[0]) : undefined;

/** Says what went wrong instead of failing silently. */
export async function attempt(work: () => unknown): Promise<void> {
  try {
    await work();
  } catch (problem) {
    toast({ text: messageOf(problem), tone: 'problem' });
  }
}

/** Deleting a lot at once is easy to do by accident, so it can be taken back right there. */
export function removeSelection(): void {
  const ids = board.selection;
  if (ids.length === 0) return;
  const before = board.objects.size;
  board.leave();
  board.remove(ids);
  const gone = before - board.objects.size;
  if (gone < 5) return;
  const id = toast({
    text: `Deleted ${gone} things.`,
    action: { label: 'Undo', run: () => board.undo() }
  });
  // after anything else, undo would take back that instead
  const stop = board.watch((news) => {
    if (news.k !== 'step' && news.k !== 'open') return;
    toasts.close(id);
    stop();
  });
}

function nudge(dx: number, dy: number): void {
  const { selection } = board;
  if (selection.length === 0) return;
  const gesture = board.gesture('Move', { joins: 'nudge' });
  for (const id of new Set([...selection, ...heldBy(selection)])) {
    const o = board.objects.get(id);
    if (o && o.type !== 'thread') gesture.update(id, { x: o.x + dx, y: o.y + dy });
  }
  gesture.commit();
}

/** Everything the ideas among these hold, however deep. */
function heldBy(ids: readonly string[]): string[] {
  const all: string[] = [];
  let level = new Set(ids);
  while (level.size > 0) {
    const next = [...board.objects.values()].filter((o) => o.idea !== null && level.has(o.idea));
    all.push(...next.map((o) => o.id));
    level = new Set(next.map((o) => o.id));
  }
  return all;
}

/** Colours what is selected, and whatever is written or drawn next. */
export function pickColor(color: Color): void {
  // an editor may want it for the words that are selected in it
  const typing = document.activeElement;
  if (board.inside !== null && typing) {
    const event = new CustomEvent('boardcolor', { detail: color, bubbles: true, cancelable: true });
    if (!typing.dispatchEvent(event)) return;
  }
  const painted = board.selection
    .map((id) => board.objects.get(id))
    .filter((o): o is BoardObject => o !== undefined && 'color' in o && o.color !== color);
  if (painted.length > 0) {
    const gesture = board.gesture('Recolour');
    for (const o of painted) gesture.update(o.id, { color });
    gesture.commit();
  }
  board.pen.color = color;
}

/** The colour of the selection, or null when there are several. Without one, that of the tool. */
export function currentColor(): Color | null {
  const colors = new Set<Color>();
  for (const id of board.selection) {
    const o = board.get(id);
    if (o && 'color' in o) colors.add(o.color);
  }
  if (colors.size === 0) return board.pen.color;
  return colors.size === 1 ? [...colors][0] : null;
}

/** The widths each tool offers. */
export const SIZES: Readonly<Record<'pen' | 'marker' | 'eraser' | 'shape', readonly number[]>> = {
  pen: [1.75, 3, 5, 9],
  marker: [12, 22, 36],
  eraser: [10, 18, 30, 48],
  shape: [1.5, 2, 4, 7]
};
export const PEN_THICKNESS_STEPS: readonly number[] = [
  1, 1.5, 1.75, 2.25, 3, 4, 5, 6.5, 9, 12, 16, 22
];
export const MARKER_THICKNESS_STEPS: readonly number[] = [8, 12, 16, 22, 28, 36, 48];
export const ERASER_THICKNESS_STEPS: readonly number[] = [6, 10, 14, 18, 24, 30, 40, 48, 64];

/** Moves the active pen, marker, or eraser thickness one step up or down its smooth ladder. */
export function stepInkSize(direction: 1 | -1): number | null {
  const tool = board.tool;
  if (tool !== 'pen' && tool !== 'marker' && tool !== 'eraser') return null;
  const inkKey: 'pen' | 'marker' | 'eraser' =
    tool === 'marker' ? 'marker' : tool === 'eraser' ? 'eraser' : 'pen';
  const steps =
    inkKey === 'marker'
      ? MARKER_THICKNESS_STEPS
      : inkKey === 'eraser'
        ? ERASER_THICKNESS_STEPS
        : PEN_THICKNESS_STEPS;
  const current = board.inks[inkKey].size;
  const next =
    direction > 0
      ? (steps.find((s) => s > current + 0.01) ?? steps[steps.length - 1])
      : ([...steps].reverse().find((s) => s < current - 0.01) ?? steps[0]);
  board.inks[inkKey].size = next;
  return next;
}

export const NOTE_SIZE_MIN = 8;
export const NOTE_SIZE_MAX = 400;
export const clampNoteSize = (value: number): number =>
  Math.min(NOTE_SIZE_MAX, Math.max(NOTE_SIZE_MIN, Math.round(value)));

export const NOTE_SIZES: readonly { size: number; label: string }[] = [
  { size: 16, label: 'Small' },
  { size: 22, label: 'Normal' },
  { size: 32, label: 'Large' },
  { size: 48, label: 'Huge' }
];

const selectedSketchTargets = (): LassoTarget[] =>
  board.selection
    .map((id) => board.objects.get(id))
    .filter((o): o is LassoTarget => o !== undefined && (o.type === 'ink' || o.type === 'shape'))
    .sort((a, b) => board.orderIndex(a.id) - board.orderIndex(b.id));

const choose = (tool: ToolName) => () => {
  board.tool = tool;
};

const tools: Command[] = [
  { id: 'tool.select', label: 'Select', keys: 'v', icon: Select, run: choose('select') },
  { id: 'tool.hand', label: 'Move around', keys: 'h', icon: Hand, run: choose('hand') },
  { id: 'tool.pen', label: 'Pen', keys: ['q', 'p'], icon: Pen, run: choose('pen') },
  { id: 'tool.marker', label: 'Marker', keys: 'y', icon: Marker, run: choose('marker') },
  { id: 'tool.eraser', label: 'Eraser', keys: 'e', icon: Eraser, run: choose('eraser') },
  {
    id: 'pen.thicker',
    label: 'Thicker brush / eraser',
    hint: 'increase pen, marker, or eraser size',
    keys: 'up',
    quiet: true,
    when: () =>
      present() &&
      (board.tool === 'pen' || board.tool === 'marker' || board.tool === 'eraser') &&
      board.selection.length === 0,
    run: () => void stepInkSize(1)
  },
  {
    id: 'pen.thinner',
    label: 'Thinner brush / eraser',
    hint: 'decrease pen, marker, or eraser size',
    keys: 'down',
    quiet: true,
    when: () =>
      present() &&
      (board.tool === 'pen' || board.tool === 'marker' || board.tool === 'eraser') &&
      board.selection.length === 0,
    run: () => void stepInkSize(-1)
  },
  { id: 'tool.lasso', label: 'Lasso sketch', keys: 'w', icon: Lasso, run: choose('lasso') },
  {
    id: 'sketch.convert',
    label: 'Convert sketch to diagram',
    icon: WandSparkles,
    menu: 'selection' as const,
    quiet: true,
    when: () => present() && selectedSketchTargets().length > 0,
    run: () =>
      void attempt(() => {
        const targets = selectedSketchTargets();
        if (targets.length === 0) return;
        const box = boundsOf(
          targets.map((o) => (o.type === 'ink' ? inkBounds(o) : { x: o.x, y: o.y, w: o.w, h: o.h }))
        );
        if (!box) return;
        const snap = renderSketchSnapshot(targets, box);
        openLassoSession({
          homeBoardId: board.id,
          bounds: snap.bounds,
          objectIds: targets.map((o) => o.id),
          dataUrl: snap.dataUrl,
          width: snap.width,
          height: snap.height,
          toBlob: snap.toBlob
        });
      })
  },
  {
    id: 'tool.text',
    label: 'Text',
    keys: 't',
    icon: Text,
    run: choose('place:note/text'),
    when: () => findKind('note')?.create !== undefined
  },
  {
    id: 'tool.math',
    label: 'Math',
    keys: 'm',
    icon: MathIcon,
    run: choose('place:note/math'),
    when: () => findKind('note')?.create !== undefined
  },
  { id: 'tool.line', label: 'Line', keys: 'l', icon: Line, run: choose('line') },
  { id: 'tool.arrow', label: 'Arrow', keys: 'a', icon: ArrowIcon, run: choose('arrow') },
  { id: 'tool.rect', label: 'Rectangle', keys: 'r', icon: Rect, run: choose('rect') },
  { id: 'tool.ellipse', label: 'Ellipse', keys: 'o', icon: Ellipse, run: choose('ellipse') },
  {
    id: 'idea',
    label: 'Idea',
    hint: 'frame around the selection',
    keys: 'i',
    icon: Frame,
    // with something selected, the idea goes around it
    run: () => {
      if (!any()) {
        board.tool = 'place:idea';
        return;
      }
      const id = board.wrap(board.selection);
      if (id) surface()?.now(() => board.enter(id));
    }
  },
  {
    id: 'wrap',
    label: 'Wrap in an idea',
    icon: Frame,
    keys: 'i',
    // the shortcut belongs to `idea`, which does the same when something is selected
    native: true,
    quiet: true,
    run: () => void run('idea'),
    when: chosen,
    menu: 'selection' as const
  },
  {
    id: 'picture',
    label: 'Picture',
    hint: 'from a file',
    icon: ImageIcon,
    run: () => void pickFiles('image/*', true).then((files) => addPictures(files))
  }
].map((c) => ({ group: 'Tools', when: present, ...c }));

const edit: Command[] = [
  { id: 'undo', label: 'Undo', keys: 'mod+z', icon: Undo, run: () => board.undo(), when: () => board.canUndo },
  {
    id: 'redo',
    label: 'Redo',
    keys: ['mod+shift+z', 'mod+y'],
    icon: Redo,
    run: () => board.redo(),
    when: () => board.canRedo
  },
  { id: 'cut', label: 'Cut', keys: 'mod+x', icon: Cut, native: true, run: cut, when: chosen },
  { id: 'copy', label: 'Copy', keys: 'mod+c', icon: CopyIcon, native: true, run: copy, when: any },
  {
    id: 'paste',
    label: 'Paste',
    keys: 'mod+v',
    icon: Paste,
    native: true,
    run: () => void paste(),
    when: () => present() && canPaste()
  },
  { id: 'duplicate', label: 'Duplicate', keys: 'mod+d', icon: Duplicate, run: duplicate, when: chosen },
  {
    id: 'delete',
    label: 'Delete',
    keys: 'delete',
    icon: Trash,
    danger: true,
    run: removeSelection,
    when: chosen
  },
  {
    id: 'select-all',
    label: 'Select everything',
    keys: 'mod+a',
    icon: SelectAll,
    run: () => {
      board.tool = 'select';
      board.select(board.order.filter((id) => board.objects.get(id)?.type !== 'thread'));
    },
    when: () => present() && board.order.length > 0
  },
  {
    id: 'front',
    label: 'Bring to front',
    keys: 'mod+]',
    icon: Front,
    run: () => board.arrange(board.selection, 'front'),
    when: chosen
  },
  {
    id: 'back',
    label: 'Send to back',
    keys: 'mod+[',
    icon: Back,
    run: () => board.arrange(board.selection, 'back'),
    when: chosen
  },
  {
    id: 'unwrap',
    label: 'Unwrap',
    hint: 'keep what is in it',
    icon: Unwrap,
    run: () => board.unwrap(board.selection[0]),
    when: () => present() && only()?.type === 'idea',
    menu: 'selection' as const
  },
  {
    id: 'enter',
    label: 'Go inside',
    keys: 'enter',
    quiet: true,
    run: () => {
      const object = only();
      if (object) surface()?.now(() => board.enter(object.id));
    },
    when: () => {
      const object = only();
      if (!object || board.inside !== null || !present()) return false;
      return findKind(object.type)?.inside === true;
    }
  },
  ...(
    [
      ['up', 0, -1],
      ['down', 0, 1],
      ['left', -1, 0],
      ['right', 1, 0]
    ] as const
  ).flatMap(([key, x, y]) => [
    { id: `nudge.${key}`, label: `Move ${key}`, keys: key, quiet: true, run: () => nudge(x, y), when: chosen },
    {
      id: `push.${key}`,
      label: `Move ${key} by ten`,
      keys: `shift+${key}`,
      quiet: true,
      run: () => nudge(x * 10, y * 10),
      when: chosen
    }
  ])
].map((c) => ({ group: 'Edit', ...c }));

/** Shows a box, or everything on the board. */
export function showAll(ids: readonly string[] = board.order): void {
  const objects = ids.map((id) => board.objects.get(id)).filter((o) => o !== undefined);
  const box = boundsOf(objects.filter((o) => o.type !== 'thread'));
  if (box) board.camera.show(box, ids === board.order ? 1 : 2);
}

/** Flies to the most recently added non-thread object (or fits everything as a fallback). */
export function jumpToLast(): void {
  let latest: BoardObject | null = null;
  for (const o of board.objects.values()) {
    if (o.type === 'thread') continue;
    if (!latest || o.born > latest.born) latest = o;
  }
  if (!latest) return showAll();
  board.camera.show(latest, 1.2);
}

const view: Command[] = [
  {
    id: 'fit',
    label: 'Fit everything',
    keys: 'shift+1',
    icon: Fit,
    run: () => showAll(),
    when: () => board.order.length > 0,
    menu: 'board' as const
  },
  {
    id: 'fit-selection',
    label: 'Fit selection',
    keys: 'shift+2',
    icon: FitSelection,
    run: () => showAll(board.selection),
    when: any
  },
  {
    id: 'jump-last',
    label: 'Jump to last item',
    hint: 'fly back to what you added most recently',
    keys: 'shift+3',
    icon: FitSelection,
    run: jumpToLast,
    when: () => board.order.length > 0,
    menu: 'board' as const
  },
  { id: 'zoom-100', label: 'Zoom to 100%', keys: 'mod+0', icon: Hundred, run: () => board.camera.flyZoom(1) },
  {
    id: 'zoom-in',
    label: 'Zoom in',
    keys: ['mod+=', 'mod++'],
    icon: ZoomIn,
    run: () => board.camera.flyZoom(nextZoom(1))
  },
  {
    id: 'zoom-out',
    label: 'Zoom out',
    keys: 'mod+-',
    icon: ZoomOut,
    run: () => board.camera.flyZoom(nextZoom(-1))
  },
  {
    id: 'theme',
    label: 'Switch between night and paper',
    icon: Moon,
    run: () => theme.toggle()
  },
  {
    id: 'palette',
    label: 'Find anything',
    keys: ['/', 'mod+k'],
    icon: Search,
    quiet: true,
    run: () => (shell.palette = true)
  },
  {
    id: 'shortcuts',
    label: 'Keyboard shortcuts',
    keys: '?',
    icon: Keyboard,
    run: () => (shell.shortcuts = true)
  },
  {
    id: 'settings',
    label: 'Settings',
    hint: 'theme, custom colors, canvas, iPad connect',
    keys: 'mod+,',
    icon: SettingsIcon,
    run: () => (shell.settings = true)
  }
].map((c) => ({ group: 'View', ...c }));

const colorCommands: Command[] = Array.from({ length: 10 }, (_, i) => ({
  id: `color.${i + 1}`,
  label: `Color ${i + 1}`,
  hint: 'pick toolbar color slot',
  group: 'Colors',
  keys: String((i + 1) % 10),
  when: present,
  run: () => {
    const color = prefs.colorOrder[i];
    if (color) pickColor(color);
  }
}));

const math: Command[] = [
  {
    id: 'roll',
    label: 'Roll again',
    hint: 'new random numbers everywhere',
    group: 'Math',
    keys: 'n',
    icon: Dices,
    run: () => live.roll(),
    when: () => live.isRandom
  }
];

const STOPS = [0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16];

/** The next round zoom in a direction. */
function nextZoom(direction: 1 | -1): number {
  const { z } = board.camera;
  const further = STOPS.filter((s) => (direction > 0 ? s > z * 1.01 : s < z * 0.99));
  return (direction > 0 ? further[0] : further.at(-1)) ?? z;
}

/** Opens a file with a board in it, or stores all of a collection, and says how that went. */
export async function openFile(file: Blob): Promise<void> {
  const { boards, several, known, left } = await importBoards(file);
  const said: string[] = [];
  if (several) {
    showPage('boards');
    said.push(`Imported ${counted(boards.length, 'board')}.`);
    if (known > 0) said.push(`${known} ${known === 1 ? 'was' : 'were'} here already.`);
  } else {
    await openBoard(boards[0].id);
    showPage(null);
    said.push(`Opened "${boards[0].name}".`);
  }
  if (left.boards > 0) said.push(`${counted(left.boards, 'board')} could not be read.`);
  if (left.things > 0) said.push(`${counted(left.things, 'thing')} could not be read.`);
  if (left.pasts > 0) {
    said.push(several ? `${counted(left.pasts, 'board')} lost the past.` : 'Its past could not be read.');
  }
  toast(said.join(' '));
}

const counted = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

/** Counts what was asked for, so that of several things in quick succession the last one wins. */
let asked = 0;

/** Covers the board with one of the pages, or uncovers it. */
export function showPage(page: typeof shell.page): void {
  asked++;
  shell.page = page;
}

/** Opens something and uncovers it. False when something else was asked for in the meantime. */
async function show(open: () => Promise<unknown>): Promise<boolean> {
  const turn = ++asked;
  await attempt(async () => {
    await open();
    if (turn === asked) shell.page = null;
  });
  return turn === asked;
}

export const showBoard = (id: string): Promise<boolean> =>
  show(async () => id !== board.id && openBoard(id));

/** Opens an example as a new board. */
export const showExample = (id: string): Promise<boolean> => show(() => openExample(id));

export async function saveAsFile(id: string): Promise<void> {
  const { content, name } = await exportBoard(id);
  download(content, name);
}

async function saveAll(): Promise<void> {
  const { content, name, count } = await exportBoards();
  download(content, name);
  toast(`${counted(count, 'board')} in one file, with ${count === 1 ? 'its' : 'their'} past.`);
}

const boards: Command[] = [
  { id: 'boards', label: 'All boards', icon: Boards, run: () => showPage('boards') },
  {
    id: 'examples',
    label: 'Examples',
    hint: 'boards to take apart',
    icon: Examples,
    run: () => showPage('examples')
  },
  {
    id: 'board.new',
    label: 'New board',
    icon: Plus,
    run: () => void show(() => newBoard())
  },
  {
    id: 'board.rename',
    label: 'Rename board',
    icon: Text,
    run: () => (shell.naming = true)
  },
  {
    id: 'board.duplicate',
    label: 'Duplicate board',
    icon: Duplicate,
    run: () =>
      void attempt(async () => {
        const id = await duplicateBoard(board.id);
        if (id) await openBoard(id);
      })
  },
  {
    id: 'board.export',
    label: 'Export board',
    hint: 'as a file, with its past',
    icon: Download,
    run: () => void attempt(() => saveAsFile(board.id))
  },
  {
    id: 'board.print',
    label: 'Print / Export PDF',
    hint: 'light paper, without floating UI',
    keys: 'mod+p',
    icon: Printer,
    run: () => (shell.printing = true)
  },
  {
    id: 'boards.saveFolder',
    label: 'Choose auto-save folder',
    hint: 'mirror every board to a folder on disk',
    icon: Download,
    when: () => diskSync.canChooseFolder,
    run: () =>
      void attempt(async () => {
        if (await chooseSaveFolder()) {
          toast(`Auto-saving boards to ${diskSync.folder ?? 'selected folder'}.`);
        }
      })
  },
  {
    id: 'boards.openFolder',
    label: 'Open auto-save folder',
    hint: 'show backed up board files',
    icon: Boards,
    when: () => isTauriApp() && diskSync.folder !== null,
    run: () => void attempt(openSaveFolder)
  },
  {
    id: 'boards.export',
    label: 'Export all boards',
    hint: 'as one file, to keep somewhere safe',
    icon: Download,
    run: () => void attempt(saveAll)
  },
  {
    id: 'board.import',
    label: 'Import boards',
    hint: 'from a file with one or many, or GoodNotes/PDF',
    icon: Upload,
    run: () =>
      void attempt(async () => {
        const [file] = await pickFiles('.json,application/json,.goodnotes,.pdf,application/pdf');
        if (!file) return;
        if (isGoodNotesOrPdfFile(file)) {
          if (await importGoodNotesAsNewBoard(file)) showPage(null);
        } else {
          await openFile(file);
        }
      })
  },
  {
    id: 'board.importGoodNotes',
    label: 'Import GoodNotes / PDF',
    hint: '.goodnotes archive or exported PDF onto this board',
    icon: Upload,
    run: () =>
      void attempt(async () => {
        const [file] = await pickFiles('.goodnotes,.pdf,application/pdf');
        if (!file) return;
        if (shell.page) {
          if (await importGoodNotesAsNewBoard(file)) showPage(null);
        } else {
          await importGoodNotesToBoard(file);
        }
      })
  },
  {
    id: 'board.delete',
    label: 'Delete board',
    icon: Trash,
    danger: true,
    run: () => (shell.deleting = { id: board.id, name: board.name })
  }
].map((c) => ({ group: 'Board', ...c }));

registerCommand(...tools, ...edit, ...colorCommands, ...math, ...view, ...boards);

/** Kinds with a place of their own in the toolbar; everything else is under the plus. */
const KNOWN = new Set<ObjectType>(['note', 'idea', 'shape']);
const KEYS: Partial<Record<ObjectType, string>> = { plane: 'g' };

/** Kinds of objects that other parts of the app bring along become commands as well. */
export function registerKinds(): void {
  for (const kind of allKinds()) {
    if (!kind.create || KNOWN.has(kind.type)) continue;
    registerCommand({
      id: `tool.${kind.type}`,
      label: kind.label,
      icon: kind.icon,
      group: 'Tools',
      keys: KEYS[kind.type],
      run: choose(`place:${kind.type}`),
      when: present
    });
  }
}

/** Tools for the plus menu, by the ids of their commands. */
export const MORE: readonly string[] = [
  'tool.line',
  'tool.arrow',
  'tool.rect',
  'tool.ellipse',
  'idea',
  'picture'
];

export const isColor = (value: unknown): value is Color => COLORS.includes(value as Color);

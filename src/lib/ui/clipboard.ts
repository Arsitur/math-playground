import { copiesOf, gathered, pack, unpack, wordsOf } from '../board/copies';
import { put } from '../board/create';
import { board } from '../board/current.svelte';
import { boundsOf, centreOf } from '../board/geometry';
import { takeIn } from '../board/pictures';
import { surface } from '../board/surface';
import type { BoardObject, Point } from '../board/types';
import { isTyping } from '../board/typing';
import { messageOf } from './files';
import { setPasteHost, tryImportDiagram } from './diagram-import';
import { toast } from './toasts.svelte';

/** Our own kind of clipboard content, which survives between tabs of the same browser. */
const TYPE = 'application/x-math-playground';

/**
 * The last thing copied here. Menus cannot always read the clipboard, and some browsers drop
 * content of a kind they do not know; as long as the words still match, this is what was meant.
 */
let memory: { packed: string; words: string } | null = null;
/** Pasting again in the same place would hide the copy behind the first one. */
let last: { at: Point; packed: string; times: number } | null = null;

const chosen = (): BoardObject[] => gathered(board.selection, board.order, board.objects);

/** Copies the selection from a menu. */
export function copy(): void {
  const objects = chosen();
  if (objects.length === 0) return;
  memory = { packed: pack(objects), words: wordsOf(objects) };
  // raises a `copy` event, which fills the real clipboard as well
  document.execCommand('copy');
}

/** Copies plain text to the clipboard, falling back for plain-HTTP contexts. Never throws. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // clipboard.writeText requires https; an iPad on the home network uses the old copy event
  }
  try {
    return copyByHand(text);
  } catch {
    return false;
  }
}

/** Puts numbers on the clipboard, as text, and says how that went. */
export async function copyNumbers(text: string): Promise<void> {
  if (!(await copyText(text))) {
    toast({ text: 'This browser does not let the page copy.', tone: 'problem' });
    return;
  }
  toast({ text: 'The numbers are on the clipboard.' });
}

/** Does as if somebody had pressed the keys for copying, and gives them these words. */
function copyByHand(text: string): boolean {
  const stop = new AbortController();
  const how = { capture: true, signal: stop.signal };
  let done = false;
  // Safari only copies when something is selected, or when it is told that there is something
  document.addEventListener('beforecopy', (e) => e.preventDefault(), how);
  document.addEventListener(
    'copy',
    (e) => {
      e.stopImmediatePropagation();
      e.preventDefault();
      e.clipboardData?.setData('text/plain', text);
      done = e.clipboardData !== null;
    },
    how
  );
  try {
    document.execCommand('copy');
  } finally {
    stop.abort();
  }
  return done;
}

export function cut(): void {
  copy();
  board.remove(board.selection, 'Cut');
}

/** Where to put things that come without a place: under the mouse, or in the middle. */
function target(): Point {
  const { camera } = board;
  const mouse = surface()?.input.mouse;
  return mouse ? camera.toBoard(mouse) : centreOf(camera.view);
}

/** Puts copies of what was copied on the board, centred on a point, and selects them. */
export function pasteObjects(objects: readonly BoardObject[], at: Point): void {
  const box = boundsOf(objects.filter((o) => o.type !== 'thread'));
  if (!box) return;
  const middle = centreOf(box);
  const drafts = copiesOf(objects, { x: at.x - middle.x, y: at.y - middle.y });
  board.tool = 'select';
  const ids = board.add(drafts, { keep: true, label: 'Paste' });
  board.select(outermost(ids));
}

/** What an idea holds comes along with it and does not need to be selected as well. */
const outermost = (ids: readonly string[]): string[] => {
  const all = new Set(ids);
  return ids.filter((id) => {
    const o = board.objects.get(id);
    return o !== undefined && o.type !== 'thread' && !(o.idea !== null && all.has(o.idea));
  });
};

function pastePacked(packed: string, where?: Point): boolean {
  const objects = unpack(packed);
  if (!objects) return false;
  const at = where ?? target();
  const again = last?.packed === packed && last.at.x === at.x && last.at.y === at.y;
  last = { at, packed, times: again ? last!.times + 1 : 0 };
  const shift = last.times * 24;
  pasteObjects(objects, { x: at.x + shift, y: at.y + shift });
  return true;
}

/** New writing on the board, by way of the editor so that it is read like anything typed. */
export async function pasteText(text: string, at: Point = target()): Promise<void> {
  const words = text.replace(/\r\n?/g, '\n').trimEnd();
  if (!words.trim()) return;
  if (words.length > 100_000) {
    toast({ text: 'This text is too long for one note.', tone: 'problem' });
    return;
  }
  let note: string | null = null;
  surface()?.now(() => (note = put(board, 'note', 'text', at)));
  // an editor may take the keyboard only when everything else is on the page
  await Promise.resolve();
  const editor = document.activeElement;
  if (note === null || board.inside !== note || !isTyping(editor) || !editor) return;
  const data = new DataTransfer();
  data.setData('text/plain', words);
  const event = new ClipboardEvent('paste', {
    clipboardData: data,
    bubbles: true,
    cancelable: true
  });
  // an editor that does not handle pasting by itself leaves it to the browser
  if (editor.dispatchEvent(event)) document.execCommand('insertText', false, words);
  board.leave();
}

/** Puts pictures on the board next to each other. */
export async function addPictures(files: readonly Blob[], at: Point = target()): Promise<void> {
  const home = board.id;
  let x = at.x;
  const ids: string[] = [];
  for (const file of files) {
    try {
      const picture = await takeIn(file);
      // the person has gone on to another board while the picture was being read
      if (board.id !== home) return;
      const [w, h] = picture.of;
      const { view } = board.camera;
      // as large as it is, but never larger than most of the screen
      const k = Math.min(1, (view.w * 0.6) / w, (view.h * 0.6) / h);
      const size = { w: w * k, h: h * k };
      const left = files.length === 1 ? x - size.w / 2 : x;
      ids.push(
        ...board.add(
          { type: 'image', ...picture, ...size, x: left, y: at.y - size.h / 2 },
          { label: 'Add picture' }
        )
      );
      x += size.w + 24;
    } catch (problem) {
      toast({ text: messageOf(problem), tone: 'problem' });
    }
  }
  if (ids.length === 0) return;
  board.tool = 'select';
  board.select(ids);
}

const isDiagramFile = (file: File): boolean =>
  file.type === 'image/svg+xml' || /\.(?:svg|mmd|mermaid)$/i.test(file.name);

const pictures = (files: Iterable<File>): File[] =>
  [...files].filter((f) => f.type.startsWith('image/') && !isDiagramFile(f));

/** Pastes from a menu, where the browser may not let us look at the real clipboard. */
export async function paste(at?: Point): Promise<void> {
  try {
    const items = (await navigator.clipboard?.read?.()) ?? [];
    for (const item of items) {
      if (item.types.includes('image/svg+xml')) {
        const svg = await (await item.getType('image/svg+xml')).text();
        if (await tryImportDiagram(svg, at ?? target())) return;
      }
      const type = item.types.find((t) => t.startsWith('image/'));
      if (type) return await addPictures([await item.getType(type)], at);
      if (!item.types.includes('text/plain')) continue;
      const text = await (await item.getType('text/plain')).text();
      if (memory && text === memory.words) break;
      const html = item.types.includes('text/html')
        ? await (await item.getType('text/html')).text()
        : undefined;
      if (await tryImportDiagram(text, at ?? target(), html)) return;
      if (text.trim()) return pasteText(text, at);
    }
  } catch {
    // not allowed, or not there at all without https: what was copied here still works
  }
  if (memory && pastePacked(memory.packed, at)) return;
  toast('Nothing to paste. To paste from another app, use the keyboard.');
}

/** Offers the last copy again: whether "Paste" makes sense in a menu. */
export const canPaste = (): boolean =>
  memory !== null || typeof navigator.clipboard?.read === 'function';

/** The offset of the last copies, so that duplicating again carries a pattern on. */
let pattern: { copies: readonly string[]; from: ReadonlyMap<string, Point> } | null = null;

/** Copies the selection next to itself. Moving the copy and doing it again repeats the move. */
export function duplicate(): void {
  const objects = chosen();
  if (objects.length === 0) return;
  const step = repeated() ?? { x: 24, y: 24 };
  const drafts = copiesOf(objects, step);
  const ids = board.add(drafts, { keep: true, label: 'Duplicate' });
  const from = new Map(ids.map((id, i) => [id, { x: objects[i].x, y: objects[i].y }]));
  const copies = outermost(ids);
  board.select(copies);
  pattern = { copies, from };
}

/** How far the last copies have been moved away from their originals, if they all moved alike. */
function repeated(): Point | null {
  if (!pattern) return null;
  const { copies, from } = pattern;
  const same =
    copies.length === board.selection.length && copies.every((id) => board.selection.includes(id));
  if (!same) return null;
  let step: Point | null = null;
  for (const id of copies) {
    const now = board.objects.get(id);
    const then = from.get(id);
    if (!now || !then) return null;
    const d = { x: now.x - then.x, y: now.y - then.y };
    if (step && (Math.abs(step.x - d.x) > 0.01 || Math.abs(step.y - d.y) > 0.01)) return null;
    step = d;
  }
  return step && (step.x !== 0 || step.y !== 0) ? step : null;
}

/** True when a piece of ordinary text on the page is selected, which is then what gets copied. */
const textSelected = (): boolean => {
  const selection = getSelection();
  return selection !== null && !selection.isCollapsed && selection.toString() !== '';
};

/** Registers board paste actions with the diagram importer pipeline. */
export function initPasteHost(): void {
  setPasteHost({ pasteObjects, addPictures });
}

/** Connects the clipboard to the board. `quiet` says when something else has the keyboard. */
export function listenToClipboard(quiet: () => boolean): () => void {
  initPasteHost();
  const stop = new AbortController();
  const { signal } = stop;
  const ours = (e: Event) => !quiet() && !isTyping(e.target) && !textSelected();
  const fill = (e: ClipboardEvent): boolean => {
    if (!ours(e) || !e.clipboardData) return false;
    const objects = chosen();
    if (objects.length === 0) return false;
    memory = { packed: pack(objects), words: wordsOf(objects) };
    e.clipboardData.setData('text/plain', memory.words);
    e.clipboardData.setData(TYPE, memory.packed);
    e.preventDefault();
    return true;
  };
  const on = <K extends keyof DocumentEventMap>(type: K, run: (e: DocumentEventMap[K]) => void) =>
    document.addEventListener(type, run, { signal });

  on('copy', (e) => void fill(e));
  on('cut', (e) => {
    if (fill(e)) board.remove(board.selection, 'Cut');
  });
  on('paste', (e) => {
    const data = e.clipboardData;
    if (quiet() || isTyping(e.target) || !data) return;
    e.preventDefault();
    const packed = data.getData(TYPE);
    if (packed && pastePacked(packed)) return;
    const allFiles = [...data.files];
    const diagrams = allFiles.filter(isDiagramFile);
    if (diagrams.length > 0) {
      const at = target();
      void (async () => {
        for (const file of diagrams) {
          const text = await file.text();
          await tryImportDiagram(text, at);
        }
      })();
      return;
    }
    const files = pictures(allFiles);
    if (files.length > 0) {
      void addPictures(files);
      return;
    }
    const text = data.getData('text/plain');
    const html = data.getData('text/html');
    if (memory && text === memory.words && pastePacked(memory.packed)) return;
    void (async () => {
      if (await tryImportDiagram(text, target(), html)) return;
      await pasteText(text);
    })();
  });
  // Safari only copies without selected text when it is told that there is something to copy
  for (const type of ['beforecopy', 'beforecut', 'beforepaste']) {
    document.addEventListener(
      type,
      (e) => {
        if (ours(e) && (type === 'beforepaste' || board.selection.length > 0)) e.preventDefault();
      },
      { signal }
    );
  }
  return () => stop.abort();
}

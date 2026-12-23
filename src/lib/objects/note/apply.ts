import { EditorState, TextSelection, type Command } from 'prosemirror-state';
import { board } from '../../board/current.svelte';
import type { NoteDoc, NoteObject } from '../../board/types';
import { formatOf, type Format } from './commands';
import { fromJson, toJson } from './schema';
import { writing } from './writing.svelte';

/** All of a note, selected, for when nobody is writing in it. */
function wholeOf(doc: NoteDoc): EditorState {
  const node = fromJson(doc);
  const selection = TextSelection.between(node.resolve(0), node.resolve(node.content.size));
  return EditorState.create({ doc: node, selection });
}

const editorOf = (object: NoteObject) => (writing.now?.id === object.id ? writing.now : null);

/** Does something to the words that are selected in a note, or to all of them. */
export function apply(object: NoteObject, label: string, command: Command): void {
  const editor = editorOf(object);
  if (editor) return editor.run(label, command);
  let state = wholeOf(object.doc);
  command(state, (tr) => (state = state.apply(tr)));
  const doc = toJson(state.doc) as NoteDoc;
  if (doc !== object.doc) board.update<NoteObject>(object.id, { doc }, label);
}

/** What the words that `apply` would change are like now. */
export const formatNow = (object: NoteObject): Format =>
  formatOf(editorOf(object)?.state ?? wholeOf(object.doc));

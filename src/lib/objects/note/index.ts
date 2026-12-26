import Type from '@lucide/svelte/icons/type';
import { prefs } from '../../theme/prefs.svelte';
import { register } from '../registry';
import Bar from './Bar.svelte';
import { emptyDoc, linesOf, renameIds, withLine, wordsOf } from './doc';
import Note from './Note.svelte';

const SIZE = 22;
/** One line, as `Note.svelte` sets it. The note measures itself as soon as it is on the page. */
const LINE = 1.45;

register<'note'>({
  type: 'note',
  label: 'Note',
  icon: Type,
  view: Note,
  bar: Bar,
  resize: 'width',
  min: { w: 24, h: 0 },
  reaches: true,
  inside: true,
  /** `how` says what to start with: `text`, or `math`. */
  create(at, init, how) {
    const size = init?.size ?? prefs.defaultNoteSize ?? SIZE;
    return {
      type: 'note',
      doc: emptyDoc(how === 'math' ? 'math' : 'text'),
      size,
      font: init?.font ?? prefs.defaultFont ?? 'serif',
      color: 'ink',
      fixed: false,
      x: at.x,
      y: at.y,
      w: Math.round(size * 0.6),
      h: Math.round(size * LINE),
      ...init
    };
  },
  lines: ({ doc }) => linesOf(doc),
  setLine: ({ doc }, line, src) => ({ doc: withLine(doc, line, src) }),
  rename: (note, fresh) => ({ ...note, doc: renameIds(note.doc, fresh) }),
  words: ({ doc }) => wordsOf(doc)
});

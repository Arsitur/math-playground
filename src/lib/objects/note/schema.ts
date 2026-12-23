import { Node, Schema, type DOMOutputSpec, type MarkSpec, type NodeSpec } from 'prosemirror-model';
import { newId } from '../../board/ids';
import type { NoteDoc, NoteNode } from '../../board/types';
import { emptyDoc } from './doc';
import { inkStyle, isColor, markerStyle } from './ink';

/**
 * What can be written in a note. The names and attributes are saved as they are, so a change here
 * needs a migration in `board/persist.ts`.
 */

const math = (inline: boolean): NodeSpec => {
  const tag = inline ? 'span' : 'div';
  const from = (src: string | null | undefined, rest: object = {}) =>
    src?.trim() ? { id: newId(), src: src.trim(), color: null, range: null, ...rest } : false;
  return {
    inline,
    group: inline ? 'inline' : 'block',
    atom: true,
    draggable: false,
    // a formula is not bold or struck out, and has a colour of its own
    marks: '',
    attrs: {
      id: { default: '' },
      src: { default: '' },
      color: { default: null },
      range: { default: null }
    },
    toDOM: ({ attrs }): DOMOutputSpec => [
      tag,
      { 'data-math': attrs.src, 'data-id': attrs.id, 'data-color': attrs.color },
      inline ? `$${attrs.src}$` : `$$${attrs.src}$$`
    ],
    parseDOM: [
      {
        tag: `${tag}[data-math]`,
        getAttrs: (el) => {
          const color = el.getAttribute('data-color');
          const id = el.getAttribute('data-id');
          return from(el.getAttribute('data-math'), {
            ...(isColor(color) ? { color } : {}),
            ...(id ? { id } : {})
          });
        }
      },
      // formulas on web pages: KaTeX, and pictures with their LaTeX next to them
      {
        tag: inline ? 'span.katex' : 'span.katex-display',
        priority: inline ? 50 : 60,
        getAttrs: (el: HTMLElement) =>
          from(el.querySelector('annotation[encoding="application/x-tex"]')?.textContent)
      },
      ...(inline
        ? [
            {
              tag: 'math[alttext], .mwe-math-element',
              getAttrs: (el: HTMLElement) => {
                const math = el.hasAttribute('alttext') ? el : el.querySelector('math[alttext]');
                const latex = math?.getAttribute('alttext');
                return from(latex?.replace(/^\{\\displaystyle ([\s\S]*)\}$/, '$1'));
              }
            }
          ]
        : [])
    ]
  };
};

const nodes = {
  doc: { content: 'block+' },
  paragraph: {
    content: 'inline*',
    group: 'block',
    parseDOM: [{ tag: 'p' }],
    toDOM: (): DOMOutputSpec => ['p', 0]
  },
  heading: {
    attrs: { level: { default: 1 } },
    content: 'inline*',
    group: 'block',
    defining: true,
    parseDOM: [
      { tag: 'h1', attrs: { level: 1 } },
      ...[2, 3, 4, 5, 6].map((n) => ({ tag: `h${n}`, attrs: { level: 2 } }))
    ],
    toDOM: ({ attrs }): DOMOutputSpec => [attrs.level === 1 ? 'h1' : 'h2', 0]
  },
  bullet_list: {
    content: 'list_item+',
    group: 'block',
    parseDOM: [{ tag: 'ul' }],
    toDOM: (): DOMOutputSpec => ['ul', 0]
  },
  ordered_list: {
    content: 'list_item+',
    group: 'block',
    parseDOM: [{ tag: 'ol' }],
    toDOM: (): DOMOutputSpec => ['ol', 0]
  },
  list_item: {
    content: 'block+',
    defining: true,
    parseDOM: [{ tag: 'li' }],
    toDOM: (): DOMOutputSpec => ['li', 0]
  },
  math: math(false),
  imath: math(true),
  hard_break: {
    inline: true,
    group: 'inline',
    selectable: false,
    parseDOM: [{ tag: 'br' }],
    toDOM: (): DOMOutputSpec => ['br']
  },
  text: { group: 'inline' }
} satisfies Record<string, NodeSpec>;

const plain = (tag: string, parseDOM: MarkSpec['parseDOM']): MarkSpec => ({
  parseDOM,
  toDOM: () => [tag, 0]
});

const marks = {
  color: {
    attrs: { name: {} },
    parseDOM: [
      {
        tag: 'span[data-ink]',
        getAttrs: (el) => {
          const name = el.getAttribute('data-ink');
          return isColor(name) ? { name } : false;
        }
      }
    ],
    toDOM: ({ attrs }) => ['span', { 'data-ink': attrs.name, style: inkStyle(attrs.name) }, 0]
  },
  mark: {
    attrs: { name: { default: 'yellow' } },
    parseDOM: [
      {
        tag: 'mark',
        getAttrs: (el) => {
          const name = el.getAttribute('data-marker');
          return { name: isColor(name) ? name : 'yellow' };
        }
      }
    ],
    toDOM: ({ attrs }) => ['mark', { 'data-marker': attrs.name, style: markerStyle(attrs.name) }, 0]
  },
  strong: plain('strong', [
    { tag: 'strong' },
    // Google Docs wraps everything it copies in one of these
    { tag: 'b', getAttrs: (el) => (el.style.fontWeight === 'normal' ? false : null) },
    {
      style: 'font-weight',
      getAttrs: (value) => /^(bold(er)?|[6-9]\d{2})$/.test(value) && null
    }
  ]),
  em: plain('em', [{ tag: 'em' }, { tag: 'i' }, { style: 'font-style=italic' }]),
  underline: plain('u', [{ tag: 'u' }, { style: 'text-decoration=underline' }]),
  strike: plain('s', [{ tag: 's' }, { tag: 'del' }, { style: 'text-decoration=line-through' }])
} satisfies Record<string, MarkSpec>;

export type MarkName = keyof typeof marks;

export const schema = new Schema({ nodes, marks });

const jsons = new WeakMap<Node, NoteNode>();

/** A document as it is saved. Parts that did not change are the same objects as before. */
export function toJson(node: Node): NoteNode {
  let json = jsons.get(node);
  if (json) return json;
  json = { type: node.type.name };
  if (Object.keys(node.attrs).length > 0) json.attrs = node.attrs;
  if (node.isText) json.text = node.text;
  if (node.childCount > 0) json.content = node.children.map(toJson);
  if (node.marks.length > 0) {
    json.marks = node.marks.map(({ type, attrs }) =>
      Object.keys(attrs).length > 0 ? { type: type.name, attrs } : { type: type.name }
    );
  }
  jsons.set(node, json);
  return json;
}

/** Reads a saved document. What this version does not know is left out, the words in it are not. */
export function fromJson(doc: NoteDoc): Node {
  try {
    const node = schema.nodeFromJSON(doc);
    node.check();
    remember(node, doc);
    return node;
  } catch {
    return fitted(doc);
  }
}

/** So that writing an unchanged part gives back the very same objects. */
function remember(node: Node, json: NoteNode): void {
  if (json.type === node.type.name && (json.content?.length ?? 0) === node.childCount) {
    jsons.set(node, json);
    node.forEach((child, _, i) => remember(child, json.content![i]));
  }
}

/** Keeps what fits: known blocks, text with known marks, formulas. */
function fitted(doc: NoteDoc): Node {
  const inline = (from: NoteNode): Node[] => {
    if (from.text !== undefined) {
      const marks = (from.marks ?? []).flatMap((m) => {
        const type = Object.hasOwn(schema.marks, m.type) ? schema.marks[m.type] : undefined;
        const colored = m.type === 'color' || m.type === 'mark';
        return type && (!colored || isColor(m.attrs?.name)) ? [type.create(m.attrs)] : [];
      });
      return from.text ? [schema.text(from.text, marks)] : [];
    }
    if (from.type === 'imath' || from.type === 'math') return [schema.nodes.imath.create(from.attrs)];
    if (from.type === 'hard_break') return [schema.nodes.hard_break.create()];
    return (from.content ?? []).flatMap(inline);
  };
  const blocks = (doc.content ?? []).map((block): Node => {
    if (block.type === 'math') return schema.nodes.math.create(block.attrs);
    const type = block.type === 'heading' ? schema.nodes.heading : schema.nodes.paragraph;
    return type.create(block.type === 'heading' ? block.attrs : null, inline(block));
  });
  return blocks.length > 0
    ? schema.nodes.doc.create(null, blocks)
    : schema.nodeFromJSON(emptyDoc('text'));
}

import { Fragment, Slice, type Mark, type Node } from 'prosemirror-model';
import { newId } from '../../board/ids';
import { readLine } from '../../ui/math/scribe';
import { schema } from './schema';

/**
 * Reads text from elsewhere: LaTeX between dollars (or `\(…\)`, `\[…\]`) becomes math, and lines
 * that start like a heading or a list become one. Everything else stays the text it is.
 */

const { nodes, marks } = schema;

/** `$$…$$` and `\[…\]`, which can go over several lines. */
const BLOCK = /\$\$([^$]+?)\$\$|\\\[([\s\S]+?)\\\]/g;
/** `$…$` and `\(…\)`. `$5 and $10` is money: no space inside the dollars, no digit after them. */
const INLINE = /\$(?=\S)([^$\n]*?[^\s\\])\$(?!\d)|\\\(([\s\S]+?)\\\)/g;
const BOLD = /\*\*(?=\S)([^*\n]*?\S)\*\*/g;

/** Plain text, line by line. */
export function sliceOfText(text: string): Slice {
  const blocks: Node[] = [];
  const clean = text.replace(/\r\n?/g, '\n').replace(/[\u200b\ufeff]/g, '');
  let end = 0;
  const lines = (part: string) => blocks.push(...blocksOf(part));
  for (const found of clean.matchAll(BLOCK)) {
    const before = clean.slice(end, found.index).replace(/\n[ \t]*$/, '');
    if (before.trim()) lines(before);
    blocks.push(formula(found[1] ?? found[2], 'math'));
    end = found.index + found[0].length;
  }
  const rest = clean.slice(end);
  if (end === 0) lines(rest);
  else if (rest.trim()) lines(rest.replace(/^[ \t]*\n/, ''));
  const open = (block: Node | undefined) => (block?.type === nodes.paragraph ? 1 : 0);
  return new Slice(Fragment.from(blocks), open(blocks[0]), open(blocks.at(-1)));
}

function blocksOf(text: string): Node[] {
  const blocks: Node[] = [];
  let items: Node[] = [];
  let kind: 'bullet_list' | 'ordered_list' = 'bullet_list';
  const close = () => {
    if (items.length > 0) blocks.push(nodes[kind].create(null, items));
    items = [];
  };
  for (const line of text.split('\n')) {
    const item = /^\s*(?:([-*•])|\d{1,3}[.)])\s+(?=\S)/.exec(line);
    if (item) {
      const next = item[1] ? 'bullet_list' : 'ordered_list';
      if (next !== kind) close();
      kind = next;
      const words = nodes.paragraph.create(null, inline(line.slice(item[0].length)));
      items.push(nodes.list_item.create(null, words));
      continue;
    }
    close();
    const title = /^(#{1,6})\s+(?=\S)/.exec(line);
    const content = inline(title ? line.slice(title[0].length) : line);
    blocks.push(
      title
        ? nodes.heading.create({ level: title[1].length === 1 ? 1 : 2 }, content)
        : nodes.paragraph.create(null, content)
    );
  }
  close();
  return blocks;
}

/** One line of text with the formulas and the bold words in it. */
function inline(text: string, around: readonly Mark[] = []): Node[] {
  return split(text, INLINE).flatMap((part) => {
    if (typeof part !== 'string') return [formula(part[1] ?? part[2], 'imath', around)];
    return split(part, BOLD).flatMap((words) => {
      const bold = typeof words !== 'string';
      const content = bold ? words[1] : words;
      const all = bold ? marks.strong.create().addToSet(around) : around;
      return content ? [schema.text(content, all)] : [];
    });
  });
}

/** Cuts text at every match: what is between them stays text. */
function split(text: string, pattern: RegExp): (string | RegExpExecArray)[] {
  const parts: (string | RegExpExecArray)[] = [];
  let end = 0;
  for (const found of text.matchAll(pattern)) {
    parts.push(text.slice(end, found.index), found);
    end = found.index + found[0].length;
  }
  parts.push(text.slice(end));
  return parts;
}

function formula(source: string, type: 'math' | 'imath', around: readonly Mark[] = []): Node {
  const plain = source.trim();
  // `x^2+1/2` between dollars is how people write; `\frac12` is LaTeX already
  const src = /[\\{]/.test(plain) ? plain.replace(/\s+/g, ' ') : readLine(plain);
  return nodes[type].create({ id: newId(), src }, null, around);
}

/** Finds the dollars in text that came with formatting. */
export function withFormulas(slice: Slice): Slice {
  const read = (fragment: Fragment): Fragment => {
    const made: Node[] = [];
    fragment.forEach((node) => {
      if (!node.isText) made.push(node.copy(read(node.content)));
      else if (!/\$|\\\(/.test(node.text ?? '')) made.push(node);
      else {
        made.push(
          ...split(node.text ?? '', INLINE).flatMap((part) => {
            if (typeof part !== 'string') return [formula(part[1] ?? part[2], 'imath', node.marks)];
            return part ? [schema.text(part, node.marks)] : [];
          })
        );
      }
    });
    return Fragment.from(made);
  };
  return new Slice(read(slice.content), slice.openStart, slice.openEnd);
}

/** Gives formulas new ids where theirs are in use already, as they are after copying. */
export function renewed(slice: Slice, taken: (id: string) => boolean): Slice {
  const seen = new Set<string>();
  const renew = (fragment: Fragment): Fragment => {
    const made: Node[] = [];
    fragment.forEach((node) => {
      const id = node.attrs.id as string | undefined;
      if (id === undefined) return void made.push(node.isText ? node : node.copy(renew(node.content)));
      const keep = id !== '' && !seen.has(id) && !taken(id);
      seen.add(id);
      made.push(keep ? node : node.type.create({ ...node.attrs, id: newId() }, null, node.marks));
    });
    return Fragment.from(made);
  };
  return new Slice(renew(slice.content), slice.openStart, slice.openEnd);
}

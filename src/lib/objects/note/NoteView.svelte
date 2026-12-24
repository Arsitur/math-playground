<!--
  @component A note that nobody is writing in. Draws the document by itself, without the editor,
  so that hundreds of them cost little; its formulas are alive all the same. The elements are the
  same ones, in the same order, as in `NoteEditor`.
-->
<script lang="ts">
  import type { NoteDoc, NoteNode } from '../../board/types';
  import MathLine from '../../ui/math/MathLine.svelte';
  import type { Range } from '../../ui/math/numbers';
  import { hintFor, pieces, shownOf, type MathAttrs, type Piece } from './doc';
  import { inkStyle, markerStyle } from './ink';

  interface Props {
    doc: NoteDoc;
    /** The note is selected: its numbers show their sliders. */
    active: boolean;
    /** How wide it is, in letters, when somebody has decided that. */
    width: number | undefined;
    onadd: (line: string, latex: string) => void;
    onrange: (line: string, range: Range) => void;
    /** A number was clicked, not dragged. */
    ontap: (e: PointerEvent) => void;
  }
  let { doc, active, width, onadd, onrange, ontap }: Props = $props();

  const blocks = $derived(shownOf(doc));
  const hint = $derived(hintFor(doc));
  const endsWithBreak = (words: readonly NoteNode[] | undefined) =>
    words?.at(-1)?.type === 'hard_break';
</script>

<!-- spaces between these tags would be spaces in the note -->
{#snippet formula(node: NoteNode, display: boolean)}
  {const a = $derived(node.attrs as unknown as MathAttrs)}
  <MathLine
    id={a.id}
    src={a.src}
    color={a.color}
    range={a.range}
    {display}
    {active}
    {width}
    editable={false}
    onadd={(latex) => onadd(a.id, latex)}
    onrange={(range) => onrange(a.id, range)}
    {ontap}
  />
{/snippet}

{#snippet words(list: readonly Piece[])}{#each list as piece, i (i)}{#if 'mark' in piece}{@render marked(piece)}{:else if piece.node.text !== undefined}{piece.node.text}{:else if piece.node.type === 'imath'}<span class="imath">{@render formula(piece.node, false)}</span>{:else}<br />{/if}{/each}{/snippet}

{#snippet marked({ mark, inside }: Extract<Piece, { mark: unknown }>)}{#if mark.type === 'color'}<span style={inkStyle(mark.attrs?.name)}>{@render words(inside)}</span>{:else if mark.type === 'mark'}<mark style={markerStyle(mark.attrs?.name)}>{@render words(inside)}</mark>{:else if mark.type === 'strong'}<strong>{@render words(inside)}</strong>{:else if mark.type === 'em'}<em>{@render words(inside)}</em>{:else if mark.type === 'underline'}<u>{@render words(inside)}</u>{:else}<s>{@render words(inside)}</s>{/if}{/snippet}

{#snippet line(content: NoteNode[] | undefined)}{#if content}{@render words(pieces(content))}{/if}{#if !content || endsWithBreak(content)}<br />{/if}{/snippet}

{#snippet block(node: NoteNode)}{#if node.type === 'math'}<div class={['math', { hint }]} data-hint={hint}>{@render formula(node, true)}</div>{:else if node.type === 'heading'}{#if node.attrs?.level === 1}<h1>{@render line(node.content)}</h1>{:else}<h2>{@render line(node.content)}</h2>{/if}{:else if node.type === 'bullet_list'}<ul>{@render items(node.content)}</ul>{:else if node.type === 'ordered_list'}<ol>{@render items(node.content)}</ol>{:else}<p class={{ hint }} data-hint={hint}>{@render line(node.content)}</p>{/if}{/snippet}

{#snippet items(list: NoteNode[] | undefined)}{#each list ?? [] as item, i (i)}<li>{#each item.content ?? [] as child, n (n)}{@render block(child)}{/each}</li>{/each}{/snippet}

<div class="words">{#each blocks as node, i (i)}{@render block(node)}{/each}</div>

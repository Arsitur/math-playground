import { copiesOf } from '../board/copies';
import { board } from '../board/current.svelte';
import { boundsOf } from '../board/geometry';
import { newId } from '../board/ids';
import { takeIn } from '../board/pictures';
import type { BoardObject, Box, ImageObject, NoteObject } from '../board/types';
import { mathNode } from '../objects/note/doc';
import { buildDiagramObjects, extractDiagramSpec } from '../ui/diagram/build-spec';
import { extractMermaid } from '../ui/diagram/builtins';
import { renderMermaidToSvg, svgToPngBlob } from '../ui/diagram/rasterize';
import { extractSvg } from '../ui/diagram/sanitize-svg';
import { parseLatexOutput, type SketchFormat } from './prompts';

export interface PlaceResult {
  ok: boolean;
  count?: number;
  reason?: string;
}

/**
 * Places converted sketch output beside `anchorBounds` inside ONE Undo-safe `Gesture`.
 * Aborts without mutating the board if `board.id !== homeBoardId` before or after async work.
 */
export async function placeConvertedOutput(
  raw: string,
  format: SketchFormat,
  anchorBounds: Box,
  homeBoardId: string,
  opts?: { replaceSourceIds?: readonly string[] }
): Promise<PlaceResult> {
  if (board.id !== homeBoardId) {
    return { ok: false, reason: 'Board changed before placement.' };
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, reason: 'No output to place.' };
  }

  const leftX = anchorBounds.x + anchorBounds.w + 48;
  const topY = anchorBounds.y;

  let objects: BoardObject[] | null = null;
  let picture: Pick<ImageObject, 'picture' | 'of'> | null = null;

  try {
    const spec = extractDiagramSpec(trimmed);
    if (spec) {
      objects = buildDiagramObjects(spec);
    } else if (format === 'latex') {
      const latexSpec = parseLatexOutput(trimmed);
      if (latexSpec) {
        try {
          objects = buildDiagramObjects(latexSpec);
        } catch {
          // `buildDiagramObjects` runs plain-text `textToLatex`; preserve raw LaTeX math blocks verbatim.
          const item = latexSpec.items[0];
          if (item && item.type === 'note') {
            const blocks = item.content.map((entry) =>
              typeof entry === 'string'
                ? { type: 'paragraph', content: [{ type: 'text', text: entry }] }
                : mathNode('math', { src: entry.math })
            );
            const note: NoteObject = {
              id: newId(),
              type: 'note',
              idea: null,
              born: Date.now(),
              x: item.x,
              y: item.y,
              w: item.w ?? 380,
              h: Math.max(60, Math.round(blocks.length * 22 * 2.2)),
              size: 22,
              font: 'serif',
              color: 'ink',
              fixed: true,
              doc: { type: 'doc', content: blocks }
            };
            objects = [note];
          }
        }
      }
    } else {
      const mermaidSource = extractMermaid(trimmed);
      if (mermaidSource) {
        const svg = await renderMermaidToSvg(mermaidSource);
        const png = await svgToPngBlob(svg, 2);
        picture = await takeIn(png);
      } else {
        const svg = extractSvg(trimmed);
        if (svg) {
          const png = await svgToPngBlob(svg, 2);
          picture = await takeIn(png);
        }
      }
    }
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : 'Could not convert sketch output.'
    };
  }

  if (board.id !== homeBoardId) {
    return { ok: false, reason: 'Board changed while converting.' };
  }

  const replaceIds = opts?.replaceSourceIds ? [...opts.replaceSourceIds] : [];

  if (objects && objects.length > 0) {
    const box = boundsOf(objects.filter((o) => o.type !== 'thread'));
    if (!box) {
      return { ok: false, reason: 'Converted diagram has no placeable items.' };
    }
    const drafts = copiesOf(objects, { x: leftX - box.x, y: topY - box.y });
    const gesture = board.gesture('Convert sketch');
    const addedIds: string[] = [];
    for (const draft of drafts) {
      const id = gesture.add(draft, true);
      if (id) addedIds.push(id);
    }
    if (replaceIds.length > 0) gesture.remove(replaceIds);
    gesture.commit();

    const addedSet = new Set(addedIds);
    const outermost = addedIds.filter((id) => {
      const obj = board.objects.get(id);
      return obj !== undefined && obj.type !== 'thread' && !(obj.idea !== null && addedSet.has(obj.idea));
    });
    board.tool = 'select';
    board.select(outermost);
    return { ok: true, count: addedIds.length };
  }

  if (picture) {
    const [w, h] = picture.of;
    const { view } = board.camera;
    const k = Math.min(1, (view.w * 0.6) / w, (view.h * 0.6) / h);
    const gesture = board.gesture('Convert sketch');
    const id = gesture.add(
      {
        type: 'image',
        ...picture,
        w: w * k,
        h: h * k,
        x: leftX,
        y: topY
      },
      true
    );
    if (replaceIds.length > 0) gesture.remove(replaceIds);
    gesture.commit();

    board.tool = 'select';
    if (id) board.select([id]);
    return { ok: true, count: id ? 1 : 0 };
  }

  return { ok: false, reason: `Could not parse ${format} output from the response.` };
}

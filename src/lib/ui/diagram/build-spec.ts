import type { BoardObject } from '../../board/types';
import { Page, type Row, type Written } from '../../examples/page';
import { parseJsonCandidate } from './fence';
import type { DiagramItem, DiagramRow, DiagramSpec } from './types';

/** Parses a `math-playground/diagram` JSON spec (bare or fenced), or returns null. */
export function extractDiagramSpec(text: string): DiagramSpec | null {
  const parsed = parseJsonCandidate(text, ['json', 'math-board', 'math-playground']);
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    (parsed as { format?: unknown }).format !== 'math-playground/diagram' ||
    !Array.isArray((parsed as { items?: unknown }).items)
  ) {
    return null;
  }
  return parsed as DiagramSpec;
}

/** Builds live `BoardObject[]` from a `DiagramSpec`, reusing `Page` from built-in examples. */
export function buildDiagramObjects(spec: DiagramSpec): BoardObject[] {
  const page = new Page();
  const refs = new Map<string, Written>();
  const objectIds = new Map<string, string>();
  const created: string[] = [];

  const toRow = (row: DiagramRow): Row => {
    if (typeof row === 'string') return row;
    if ('ref' in row) {
      const target = refs.get(row.ref);
      if (!target) throw new Error(`Diagram references unknown math line "${row.ref}".`);
      const { ref: _ref, ...how } = row;
      return Object.keys(how).length > 0 ? [target, how] : target;
    }
    const { math, ...how } = row;
    return Object.keys(how).length > 0 ? [math, how] : math;
  };

  // Create content items first so ideas can reference their local IDs cleanly.
  const ideaItems: Extract<DiagramItem, { type: 'idea' }>[] = [];
  for (const item of spec.items) {
    if (item.type === 'idea') {
      ideaItems.push(item);
      continue;
    }
    let id: string;
    switch (item.type) {
      case 'note': {
        const blocks = item.content.map((entry) => {
          if (typeof entry === 'string') return entry;
          const node = page.math(entry.math, {
            ...(entry.color && { color: entry.color }),
            ...(entry.range && { range: entry.range })
          });
          if (entry.id) refs.set(entry.id, node);
          return node;
        });
        id = page.note(item.x, item.y, blocks, item.w);
        break;
      }
      case 'plane':
        id = page.plane({
          box: [item.x, item.y, item.w ?? 420, item.h ?? 300],
          window: item.window,
          ...(item.names && { names: item.names }),
          ...(item.rows && { rows: item.rows.map(toRow) }),
          ...(item.grid && { grid: item.grid }),
          ...(item.axes !== undefined && { axes: item.axes }),
          ...(item.even !== undefined && { even: item.even })
        });
        break;
      case 'space':
        id = page.space({
          box: [item.x, item.y, item.w ?? 420, item.h ?? 360],
          ...(item.range && { range: item.range }),
          ...(item.names && { names: item.names }),
          ...(item.rows && { rows: item.rows.map(toRow) }),
          ...(item.even !== undefined && { even: item.even }),
          ...(item.grid !== undefined && { grid: item.grid })
        });
        break;
      case 'maps':
        id = page.maps({
          box: [item.x, item.y, item.w ?? 420, item.h ?? 220],
          ...(item.name && { name: item.name }),
          ...(item.range && { range: item.range }),
          ...(item.at !== undefined && { at: item.at }),
          ...(item.rows && { rows: item.rows.map(toRow) })
        });
        break;
      case 'table':
        id = page.table({
          box: [item.x, item.y],
          ...(item.name && { name: item.name }),
          ...(item.values && { values: item.values }),
          ...(item.rows && { rows: item.rows.map(toRow) }),
          ...(item.changes !== undefined && { changes: item.changes })
        });
        break;
      case 'cells':
        id = page.cells({
          box: [item.x, item.y],
          ...(item.rows && { rows: item.rows.map(toRow) }),
          ...(item.numbers !== undefined && { numbers: item.numbers }),
          ...(item.scale && { scale: item.scale }),
          ...(item.same !== undefined && { same: item.same }),
          ...(item.zoom !== undefined && { zoom: item.zoom })
        });
        break;
      case 'net':
        id = page.net({
          box: [item.x, item.y, item.w ?? 520, item.h ?? 340],
          name: item.name,
          ...(item.layers && { layers: item.layers }),
          ...(item.activation && { activation: item.activation }),
          ...(item.learns !== undefined && { learns: toRow(item.learns) })
        });
        break;
      default:
        continue;
    }
    created.push(id);
    if (item.id) objectIds.set(item.id, id);
  }

  for (const idea of ideaItems) {
    const held = idea.items
      .map((localId) => objectIds.get(localId))
      .filter((x): x is string => x !== undefined);
    if (held.length === 0) continue;
    const id = page.idea(idea.title, held, {
      ...(idea.color && { color: idea.color }),
      ...(idea.mood && { mood: idea.mood })
    });
    if (idea.id) objectIds.set(idea.id, id);
  }

  if (spec.idea && created.length > 0 && ideaItems.length === 0) {
    const title = typeof spec.idea === 'string' ? spec.idea : (spec.title ?? 'Diagram');
    page.idea(title, created);
  }

  for (const thread of spec.threads ?? []) {
    const a = objectIds.get(thread.from);
    const b = objectIds.get(thread.to);
    if (a && b) page.thread(a, b, thread.label ?? '', thread.kind ?? 'link');
  }

  return page.objects;
}

import { Page } from '../../src/lib/examples/page';
import type { MathPlaygroundPlugin } from '../../src/lib/plugins/types';
import { getPasteHost } from '../../src/lib/ui/diagram-import';

export interface ParsedCsvTable {
  headers: string[];
  rows: number[][];
}

const NUMERIC_CELL = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
const IDENTIFIER = /^[a-zA-Z][a-zA-Z0-9_]*$/;

/** Parses comma- or tab-separated numeric data with an optional header row. */
export function parseCsvTable(raw: string): ParsedCsvTable | null {
  const lines = raw
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length < 2) return null;

  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  const cells = lines.map((line) => line.split(delimiter).map((part) => part.trim()));
  const width = cells[0].length;
  if (width < 2 || cells.some((row) => row.length !== width)) return null;

  const firstIsNumeric = cells[0].every((cell) => NUMERIC_CELL.test(cell));
  const headers = firstIsNumeric
    ? Array.from({ length: width }, (_, index) => (index === 0 ? 'x' : `y${index}`))
    : cells[0];
  const dataLines = firstIsNumeric ? cells : cells.slice(1);

  if (dataLines.length < 2) return null;
  const rows: number[][] = [];
  for (const line of dataLines) {
    if (!line.every((cell) => NUMERIC_CELL.test(cell))) return null;
    rows.push(line.map((cell) => Number(cell)));
  }

  return { headers, rows };
}

/**
 * Starter plugin demonstrating a real `Ctrl+V` CSV/TSV paste importer.
 * Priority 65 sits cleanly below built-in importers (100 diagram JSON, 90 board JSON, 80 SVG, 70 Mermaid).
 */
export const csvTablePlugin: MathPlaygroundPlugin = {
  id: 'community.csv-table',
  name: 'CSV Table Importer',
  version: '0.1.0',
  description: 'Turns pasted numeric CSV or TSV rows into a live note and table on the board.',
  author: 'Community',

  setup(api) {
    api.registerCommand({
      id: 'csv-table.help',
      label: 'CSV table paste format',
      hint: 'paste comma- or tab-separated numbers',
      group: 'Plugins',
      run: () => {
        console.info(
          'Paste CSV or TSV with at least 2 numeric columns and 2 rows (e.g. "x,y\\n0,1\\n1,3\\n2,5") onto any board.'
        );
      }
    });

    api.registerPasteImporter({
      id: 'community.csv-table.paste',
      priority: 65,
      match: (text) => parseCsvTable(text) !== null,
      async import(text, at) {
        const parsed = parseCsvTable(text);
        const host = getPasteHost();
        if (!parsed || !host) return false;

        const page = new Page();
        const rawFirstHeader = parsed.headers[0] ?? 'x';
        const inputName = IDENTIFIER.test(rawFirstHeader) ? rawFirstHeader : 'x';
        const xValues = parsed.rows.map((row) => row[0]);

        const previewRows = parsed.rows
          .slice(0, 12)
          .map((row) => row.join(', '));
        if (parsed.rows.length > 12) {
          previewRows.push(`… (+${parsed.rows.length - 12} more rows)`);
        }

        const noteId = page.note(
          0,
          0,
          [
            '# Imported CSV data',
            `**Columns:** ${parsed.headers.join(', ')} (${parsed.rows.length} rows)`,
            ...previewRows
          ],
          340
        );

        const tableId = page.table({
          box: [380, 0],
          name: inputName,
          values: xValues,
          rows: []
        });

        page.thread(noteId, tableId, 'values');
        host.pasteObjects(page.objects, at);
        return true;
      }
    });
  }
};

export default csvTablePlugin;

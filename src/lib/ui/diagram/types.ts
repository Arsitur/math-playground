import type { BoardObject, Color, MathRow, Point } from '../../board/types';

/** A pluggable handler that turns pasted text (or HTML) into board objects or images. */
export interface PasteImporter {
  id: string;
  /** Higher runs first. Built-ins: 100 diagram JSON, 90 board JSON, 80 SVG, 70 Mermaid. */
  priority?: number;
  /** Returns true when this importer can handle `text` (or `html`). */
  match(text: string, html?: string): boolean;
  /** Performs the import onto the board centred at `at`. Returns true if handled. */
  import(text: string, at: Point, html?: string): Promise<boolean>;
}

/** Board actions supplied by clipboard.ts so this module stays free of circular imports. */
export interface PasteHost {
  pasteObjects(objects: readonly BoardObject[], at: Point): void;
  addPictures(files: readonly Blob[], at: Point): Promise<void>;
}

/** A live diagram description that AI tools or people can copy and paste straight onto a board. */
export interface DiagramSpec {
  format: 'math-playground/diagram';
  title?: string;
  /** Wraps every item in an idea frame when true or a string title. */
  idea?: boolean | string;
  items: DiagramItem[];
  threads?: DiagramThread[];
}

export interface DiagramThread {
  from: string;
  to: string;
  label?: string;
  kind?: 'link' | 'branch' | 'view';
}

export type DiagramMathBlock = {
  math: string;
  id?: string;
  color?: Color;
  range?: [number, number];
};

export type DiagramRow =
  | string
  | ({ ref: string } & Partial<Omit<MathRow, 'id' | 'src' | 'ref'>>)
  | ({ math: string } & Partial<Omit<MathRow, 'id' | 'src' | 'ref'>>);

export type DiagramItem =
  | {
      type: 'note';
      id?: string;
      x: number;
      y: number;
      w?: number;
      content: (string | DiagramMathBlock)[];
    }
  | {
      type: 'plane';
      id?: string;
      x: number;
      y: number;
      w?: number;
      h?: number;
      window: [number, number, number, number];
      names?: [string, string];
      rows?: DiagramRow[];
      grid?: 'lines' | 'dots' | 'none';
      axes?: boolean;
      even?: boolean;
    }
  | {
      type: 'space';
      id?: string;
      x: number;
      y: number;
      w?: number;
      h?: number;
      range?: { x: [number, number]; y: [number, number]; z: [number, number] };
      names?: [string, string, string];
      rows?: DiagramRow[];
      even?: boolean;
      grid?: boolean;
    }
  | {
      type: 'maps';
      id?: string;
      x: number;
      y: number;
      w?: number;
      h?: number;
      name?: string;
      range?: [number, number];
      at?: number;
      rows?: DiagramRow[];
    }
  | {
      type: 'table';
      id?: string;
      x: number;
      y: number;
      name?: string;
      values?: number[];
      rows?: DiagramRow[];
      changes?: boolean;
    }
  | {
      type: 'cells';
      id?: string;
      x: number;
      y: number;
      rows?: DiagramRow[];
      numbers?: boolean;
      scale?: 'signed' | 'range';
      same?: boolean;
      zoom?: number;
    }
  | {
      type: 'net';
      id?: string;
      x: number;
      y: number;
      w?: number;
      h?: number;
      name: string;
      layers?: number[];
      activation?: 'tanh' | 'relu' | 'sigmoid' | 'linear';
      learns?: DiagramRow;
    }
  | {
      type: 'idea';
      id?: string;
      title: string;
      items: string[];
      color?: Color;
      mood?: 'none' | 'question' | 'insight' | 'true' | 'false';
    };

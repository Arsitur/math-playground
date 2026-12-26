import type { Example } from './page';

/**
 * Ultra-short starter boards for impatient learners: minimal reading, instant hands-on feel.
 */
export const start: readonly Example[] = [
  {
    id: 'quick-tour',
    title: '60-second quick tour',
    topic: 'Basics',
    about: 'Drag a number, watch a plot move, break a claim — then explore on your own.',
    face: 'a x^2',
    draw(page) {
      const a = page.math('a = 2', { color: 'orange', range: [-4, 4] });
      const f = page.math('f(x) = a x^2', { color: 'blue' });
      const df = page.math("f'(x)", { color: 'teal' });

      const s1 = page.note(
        0,
        0,
        [
          '# 1. Drag any number',
          'Slide **2** below left and right.',
          a,
          f,
          page.math('f(3)'),
          df
        ],
        370
      );

      const p = page.plane({
        box: [420, 0, 420, 300],
        window: [-3.5, 3.5, -2, 10],
        rows: [f, df]
      });

      const s3 = page.note(
        0,
        356,
        [
          '# 2. Test a claim',
          'Write an equation to check if it holds.',
          page.math('(x + 1)^2 = x^2 + 1'),
          page.math('(x + 1)^2 = x^2 + 2x + 1')
        ],
        380
      );

      const s4 = page.note(
        420,
        356,
        [
          '# 3. Try these keys',
          'Double-click anywhere to write.',
          '**/** finds every command · **Ctrl+,** opens **Settings**.',
          '**I** click = header line · drag = scoped box.',
          '**Ctrl+V** pastes SVG, Mermaid, or AI diagrams.',
          '**Shift+1** fits all · **Shift+3** jumps to last item.'
        ],
        420
      );

      page.thread(s1, p, 'live');
      page.idea('60-second quick tour', [s1, p, s3, s4], { color: 'blue', mood: 'insight' });
    }
  },
  {
    id: 'formatting-board',
    title: 'Organize & format a board',
    topic: 'Layout',
    about: 'A crisp template using headers, scoped frames, colors, tables, and threads.',
    face: '\\text{Layout}',
    draw(page) {
      page.idea('Chapter 1 · Core Idea', [], {
        style: 'header',
        color: 'blue',
        x: -28,
        y: -26,
        w: 916,
        h: 44
      });

      const dx = page.math('dx = 0.25', { color: 'orange', range: [0.05, 1] });
      const x = page.math('x = 0 -> 2');
      const v = page.math('v(x) = x^2', { color: 'blue' });
      const piece = page.math('v(x) dx', { color: 'teal' });

      const def = page.note(
        0,
        104,
        ['# Quantities', 'Color links formulas to curves.', dx, x, v, piece],
        350
      );

      const sumNote = page.note(
        0,
        420,
        ['# Check the total', page.math('sum v(x) dx'), page.math('int_0^2 x^2 dx')],
        350
      );

      const plot = page.plane({
        box: [400, 104, 460, 320],
        window: [-0.25, 2.25, -0.3, 4.5],
        rows: [v, [piece, { as: 'strips' }]]
      });

      const tbl = page.table({
        box: [400, 456],
        name: 'x',
        values: [0, 0.5, 1, 1.5, 2],
        rows: [v]
      });

      page.thread(def, plot, 'strips');
      page.thread(def, sumNote, 'adds up');
      page.idea('Scoped problem', [def, sumNote, plot, tbl], { color: 'teal' });
    }
  }
];

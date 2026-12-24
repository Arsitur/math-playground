import type { VirtualKeyboardInterface, VirtualKeyboardKeycap, VirtualKeyboardLayout } from 'mathlive';

/**
 * The keyboard for fingers. Its keys go through the same `Typist` as a real one: every key sends
 * a `math-key` event with what to type. A leading space makes it start something new, so that
 * `dx` after `e^x` is not part of the exponent.
 */

type Key = Partial<VirtualKeyboardKeycap>;

const KEY = 'math-key';

const key = (label: string, send = label, more: Key = {}): Key => ({
  label,
  command: ['dispatchEvent', KEY, send],
  tooltip: '',
  ...more
});
const math = (latex: string, send: string, more: Key = {}): Key =>
  key('', send, { latex, label: undefined, class: 'tex', ...more });
const letter = (name: string, more: Key = {}): Key => math(name, name, more);
const word = (name: string, more: Key = {}): Key => key(name, ` ${name}(`, { class: 'small', ...more });

const erase = key('&#x232b;', 'Backspace', { class: 'action' });
const enter = key('&#x23ce;', 'Enter', { class: 'action' });
const left = key('&#x2190;', 'ArrowLeft', { class: 'action' });
const right = key('&#x2192;', 'ArrowRight', { class: 'action' });

const layouts: VirtualKeyboardLayout[] = [
  {
    label: '123',
    id: 'numbers',
    displayEditToolbar: false,
    rows: [
      [letter('x'), letter('y'), letter('t'), letter('n'), key('7'), key('8'), key('9'), math('\\frac{a}{b}', '/'), key('('), key(')')],
      [letter('a'), letter('b'), letter('f'), letter('r'), key('4'), key('5'), key('6'), math('\\cdot', '*'), key('['), key(']')],
      [math('dx', ' dx'), math('\\sum', '∑'), math('\\int', '∫'), math('\\pi', 'π'), key('1'), key('2'), key('3'), key('&minus;', '-'), math('a^b', '^'), math('a_b', '_')],
      [math('\\to', '→'), math('\\infty', '∞'), math('\\sqrt{a}', '√'), key(','), key('0'), key('.'), key('='), key('+'), erase, enter]
    ]
  },
  {
    label: 'abc',
    id: 'letters',
    displayEditToolbar: false,
    displayShiftedKeycaps: false,
    layers: [
      { id: 'letters-small', rows: letters((c) => c, 'letters-large') },
      { id: 'letters-large', rows: letters((c) => c.toUpperCase(), 'letters-small') }
    ]
  },
  {
    label: 'f(x)',
    id: 'functions',
    displayEditToolbar: false,
    rows: [
      ['sin', 'cos', 'tan', 'ln', 'log', 'exp'].map((name) => word(name)).concat([math('\\frac{d}{dx}', ' d/dx '), math('\\lim', ' lim_'), math("f'", "'"), key('!')]),
      [math('\\alpha', 'α'), math('\\beta', 'β'), math('\\gamma', 'γ'), math('\\delta', 'δ'), math('\\varepsilon', 'ε'), math('\\theta', 'θ'), math('\\lambda', 'λ'), math('\\mu', 'μ'), math('\\sigma', 'σ'), math('\\omega', 'ω')],
      [math('\\prod', '∏'), math('\\nabla', '∇'), math('\\partial', '∂'), math('\\in', '∈'), math('\\le', '≤'), math('\\ge', '≥'), math('\\ne', '≠'), key('&lt;', '<'), key('&gt;', '>'), key('|')],
      [math('\\mapsto', '↦'), math('\\times', '×'), key(';'), key(':'), key('{'), key('}'), left, right, erase, enter]
    ]
  },
  {
    label: 'shapes',
    id: 'shapes',
    displayEditToolbar: false,
    rows: [
      ['point', 'segment', 'arrow', 'polygon', 'path'].map((name) => word(name, { width: 2 })),
      ['rect', 'circle', 'disk', 'ring', 'sector'].map((name) => word(name, { width: 2 })),
      ['move', 'rotate', 'scale', 'morph', 'area'].map((name) => word(name, { width: 2 })),
      [word('label', { width: 2 }), word('brace', { width: 2 }), key('('), key(')'), key(','), key('&quot;', '"'), erase, enter]
    ]
  }
];

function letters(show: (c: string) => string, other: string): Key[][] {
  const row = (keys: string): Key[] => [...keys].map((c) => letter(show(c)));
  return [
    row('qwertyuiop'),
    [{ class: 'separator w5' }, ...row('asdfghjkl'), { class: 'separator w5' }],
    [
      key('&#x21e7;', '', { class: 'action', width: 1.5, command: ['switchKeyboardLayer', other] }),
      ...row('zxcvbnm'),
      { ...erase, width: 1.5 }
    ],
    [key(','), key('_'), key('='), key(' ', ' ', { width: 5 }), left, right, enter]
  ];
}

let laidOut = false;

/**
 * Gives MathLive's on-screen keyboard our keys, and `press` what they type. It is built the first
 * time it is needed.
 *
 * The keys are heard here and not in the field: MathLive takes 60 ms to connect a field to them,
 * and whoever types with two thumbs would lose the first key of every line.
 */
export function layOut(
  keyboard: VirtualKeyboardInterface & EventTarget,
  press: (key: string) => void
): void {
  if (laidOut) return;
  laidOut = true;
  keyboard.layouts = layouts;
  keyboard.editToolbar = 'none';
  keyboard.addEventListener('math-virtual-keyboard-command', (e) => {
    const [, event, key] = (e as CustomEvent<readonly string[]>).detail;
    if (event === KEY && key) press(key);
  });
}

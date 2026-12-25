import type { Example } from './page';

/** Vectors as arrows, and matrices as something that moves all of them at once. */
export const algebra: readonly Example[] = [
  {
    id: 'span',
    title: 'Two arrows reach everything',
    topic: 'Linear combinations, span',
    about: 'Stretch two arrows and add them. Which places can you get to?',
    face: 'a\\,v+b\\,w',
    draw(p) {
      const v = p.math('v = (2, 1)', { color: 'blue' });
      const w = p.math('w = (-1, 2)', { color: 'green' });
      p.note(0, 0, [
        '# Two arrows',
        'Take two arrows. You may stretch each of them, turn it around, and put one behind the other.',
        v,
        w,
        p.math('a = 1.5', { range: [-3, 3] }),
        p.math('b = 0.8', { range: [-3, 3] }),
        p.math('a v + b w', { color: 'yellow' }),
        'The dots are all the places with whole numbers $a$ and $b$.',
        p.math('i = -5 -> 5'),
        p.math('j = -5 -> 5'),
        '[Can you reach every place? Drag the tip of](gray) $w$ [until it points the same way as](gray) $v$[. What is left then?](gray)'
      ]);
      p.plane({
        box: [520, 20, 560, 560],
        window: [-5, 5, -5, 5],
        rows: [
          ['i v + j w', { color: 'gray' }],
          ['arrow((0, 0), v)', { color: 'blue', width: 1.5 }],
          ['arrow((0, 0), w)', { color: 'green', width: 1.5 }],
          ['arrow((0, 0), a v)', { color: 'blue' }],
          ['arrow(a v, a v + b w)', { color: 'green' }],
          ['a v + b w', { color: 'yellow', as: 'arrow' }]
        ]
      });
    }
  },
  {
    id: 'matrix',
    title: 'A matrix moves the plane',
    topic: 'Linear transformations',
    about: 'Follow two arrows, and you know where everything goes.',
    face: '\\begin{bmatrix}1&2\\\\1&-1\\end{bmatrix}',
    draw(p) {
      p.note(0, 0, [
        '# Moving the plane',
        'A matrix sends every place somewhere else, but lines stay lines, and what was evenly spaced stays so.',
        p.math('A = [1, 2; 1, -1]', { color: 'purple' }),
        'Its columns say where the two arrows of length 1 end up:',
        p.math('A (1, 0)', { color: 'green' }),
        p.math('A (0, 1)', { color: 'red' }),
        'That is enough to know where any $v$ goes: as many steps along the new arrows as it was along the old ones.',
        p.math('v = (2, 1)', { color: 'yellow' }),
        p.math('A v'),
        p.math('A v = v_1 A (1, 0) + v_2 A (0, 1)'),
        p.math('t = 1', { range: [0, 1] }),
        '[Drag](gray) $t$ [back to 0 and play it. Then drag the arrows to write a matrix of your own.](gray)'
      ]);
      p.plane({
        box: [520, 20, 600, 600],
        window: [-5, 5, -5, 5],
        rows: [
          ['(1 - t) identity(2) + t A', { color: 'purple', as: 'map' }],
          ['arrow((1 - t) (1, 0) + t A (1, 0))', { color: 'green' }],
          ['arrow((1 - t) (0, 1) + t A (0, 1))', { color: 'red' }],
          ['arrow((1 - t) v + t A v)', { color: 'yellow' }]
        ]
      });
    }
  },
  {
    id: 'order',
    title: 'First this, then that',
    topic: 'Matrix multiplication',
    about: 'Turning and then slanting is not the same as slanting and then turning.',
    face: 'S\\,R\\ne R\\,S',
    draw(p) {
      p.note(0, 0, [
        '# One after the other',
        'One matrix turns everything by a quarter, the other one slants it.',
        p.math('R = [0, -1; 1, 0]', { color: 'blue' }),
        p.math('S = [1, 1; 0, 1]', { color: 'orange' }),
        'Doing both is a matrix again. The one on the right comes first, as in $f(g(x))$.',
        p.math('S R'),
        p.math('R S'),
        p.math('S R = R S'),
        'And with three of them?',
        p.math('T = [2, 0; 1, 1]'),
        p.math('(T S) R = T (S R)'),
        '[Why is that one true without any calculating?](gray)'
      ]);
      const flag = 'polygon((0, 0), (1, 0), (1, 2), (2, 2), (2, 3), (0, 3))';
      p.plane({
        box: [520, 20, 400, 400],
        window: [-4, 6, -4, 6],
        rows: [
          [flag, { color: 'gray' }],
          [`R ${flag}`, { color: 'blue' }],
          [`S R ${flag}`, { color: 'green' }]
        ]
      });
      p.plane({
        box: [940, 20, 400, 400],
        window: [-4, 6, -4, 6],
        rows: [
          [flag, { color: 'gray' }],
          [`S ${flag}`, { color: 'orange' }],
          [`R S ${flag}`, { color: 'green' }]
        ]
      });
      p.note(520, 436, ['[First turn, then slant](gray)'], 400);
      p.note(940, 436, ['[First slant, then turn](gray)'], 400);
    }
  },
  {
    id: 'determinant',
    title: 'How much an area grows',
    topic: 'Determinants',
    about: 'Every shape on the plane becomes larger by the same factor.',
    face: '\\det\\begin{bmatrix}a&b\\\\c&d\\end{bmatrix}=ad-bc',
    draw(p) {
      p.note(0, 0, [
        '# How areas grow',
        'Move a square of area 1 with a matrix. It becomes a slanted one.',
        p.math('a = 2', { range: [-3, 3] }),
        p.math('b = 1', { range: [-3, 3] }),
        p.math('c = 0.5', { range: [-3, 3] }),
        p.math('d = 1.5', { range: [-3, 3] }),
        p.math('A = [a, b; c, d]'),
        'How large is it now?',
        p.math('area(A rect(0, 0, 1, 1))', { color: 'yellow' }),
        p.math('det(A)'),
        'The large rectangle, without what sticks out of the shape: two rectangles and four triangles.',
        p.math('(a + b) (c + d) - 2 b c - a c - b d = a d - b c'),
        '[When is it 0? And what happens to the square when it is negative?](gray)'
      ]);
      p.plane({
        box: [520, 20, 560, 560],
        window: [-4.4, 4.4, -4.4, 4.4],
        rows: [
          ['A', { color: 'purple', as: 'map', opacity: 0.6 }],
          ['A rect(0, 0, 1, 1)', { color: 'yellow' }],
          ['rect(0, 0, 1, 1)', { color: 'gray' }],
          ['A disk((-1, -1), 0.4)', { color: 'blue' }],
          ['disk((-1, -1), 0.4)', { color: 'gray' }]
        ]
      });
    }
  },
  {
    id: 'equations',
    title: 'Two equations, two pictures',
    topic: 'Systems of equations',
    about: 'Where do two lines meet? Or: how far along each arrow do you have to go?',
    face: 'A\\,x=b',
    draw(p) {
      const first = p.note(0, 0, [
        '# Two lines',
        'Think of all the places $(x, y)$ where $2x + y = 5$(blue). They form a line. So do the ones where $-x + y = -1$(orange).',
        'Where the two lines cross, both of it is true. For which $x$ and $y$ is that?',
        '[Drag the picture closer and read it off.](gray)'
      ]);
      p.plane({
        box: [520, 20, 420, 420],
        window: [-2, 5, -2, 5],
        rows: [
          ['2x + y = 5', { color: 'blue' }],
          ['-x + y = -1', { color: 'orange' }],
          ['A^-1 b', { color: 'yellow' }]
        ]
      });
      const second = p.note(0, 500, [
        '## Two arrows',
        'The same numbers, read downwards: how much of $(2, -1)$(green) and how much of $(1, 1)$(pink) does it take to get to $b$(red)?',
        p.math('A = [2, 1; -1, 1]', { color: 'purple' }),
        p.math('b = (5, -1)', { color: 'red' }),
        p.math('p = 1', { range: [-1, 4] }),
        p.math('q = 1', { range: [-1, 4] }),
        p.math('A (p, q) = b'),
        'Try it by hand first. The board can do it as well:',
        p.math('A x = b', { color: 'yellow' }),
        '[What does](gray) $A$ [look like when no](gray) $x$ [can be found?](gray)'
      ]);
      p.plane({
        box: [520, 500, 420, 420],
        window: [-2, 6, -4, 4],
        rows: [
          ['arrow((0, 0), p (2, -1))', { color: 'green' }],
          ['arrow(p (2, -1), A (p, q))', { color: 'pink' }],
          ['b', { color: 'red' }]
        ]
      });
      p.thread(first, second, 'read it the other way');
    }
  },
  {
    id: 'dot',
    title: 'The dot product is a shadow',
    topic: 'Dot product',
    about: 'How far does one arrow go along another one?',
    face: 'v\\cdot w=|v|\\,|w|\\cos\\alpha',
    draw(p) {
      p.note(0, 0, [
        '# A shadow',
        'Multiply what belongs together, and add:',
        p.math('v = (2, 3)', { color: 'blue' }),
        p.math('w = (4, 1)', { color: 'orange' }),
        p.math('v . w'),
        'What does that number know about the two arrows? Let the light fall straight onto the line of $w$, and look at the shadow of $v$.',
        p.math('s = proj(v, w)', { color: 'yellow' }),
        p.math('|s| |w|'),
        'So it is the length of the shadow times the length of $w$, and negative when they point away from each other.',
        p.math('alpha = arccos((v . w)/(|v| |w|))', { color: 'green' }),
        '[Drag](gray) $v$ [until the product is 0. How do they stand then?](gray)'
      ]);
      p.plane({
        box: [520, 20, 560, 480],
        window: [-3.5, 6, -3, 5.14],
        rows: [
          ['line((0, 0), w)', { color: 'gray', width: 1 }],
          ['segment(v, s)', { color: 'gray', width: 1.5 }],
          ['w', { color: 'orange', as: 'arrow' }],
          ['v', { color: 'blue', as: 'arrow' }],
          ['arrow((0, 0), s)', { color: 'yellow', width: 5 }],
          ['angle(w, (0, 0), v)', { color: 'green' }]
        ]
      });
    }
  },
  {
    id: 'cross',
    title: 'An arrow out of two others',
    topic: 'Vectors in space',
    about: 'It stands upright on both of them, and is as long as the area between them.',
    face: 'v\\times w',
    draw(p) {
      p.note(0, 0, [
        '# The cross product',
        'In space, two arrows lie in a plane. One direction stands upright on both of them.',
        p.math('v = (2, 0, 0.5)', { color: 'blue' }),
        p.math('w = (0.5, 1.5, 0)', { color: 'green' }),
        p.math('n = v xx w', { color: 'yellow' }),
        p.math('n . v'),
        p.math('n . w'),
        'Its length is the area of the shape between the two:',
        p.math('|n|'),
        p.math('|v| |w - proj(w, v)|'),
        'Turning them around turns the arrow around.',
        p.math('w xx v = -n'),
        '[What if both point the same way?](gray)'
      ]);
      p.space({
        box: [520, 20, 560, 520],
        range: { x: [-3, 3], y: [-3, 3], z: [-1, 4] },
        eye: { theta: -1.05, phi: 1.15, zoom: 1.35 },
        rows: [
          ['polygon((0, 0, 0), v, v + w, w)', { color: 'purple' }],
          ['v', { color: 'blue', as: 'arrow' }],
          ['w', { color: 'green', as: 'arrow' }],
          ['n', { color: 'yellow', as: 'arrow' }]
        ]
      });
    }
  },
  {
    id: 'eigen',
    title: 'Directions that stay',
    topic: 'Eigenvectors, eigenvalues',
    about: 'Almost every arrow is knocked off its line. A few are only stretched.',
    face: 'A\\,v=\\lambda\\,v',
    draw(p) {
      const turn = p.note(0, 0, [
        '# Directions that stay',
        'Send an arrow of length 1 around, and look where the matrix takes it.',
        p.math('A = [2, 1; 1, 2]', { color: 'purple' }),
        p.math('theta = 0.3', { range: [0, 6.28] }),
        p.math('u = (cos theta, sin theta)', { color: 'blue' }),
        p.math('A u', { color: 'orange' }),
        'Usually it points somewhere else afterwards. [Play](gray) $theta$ [and find the moments when both lie on one line.](gray)',
        'The board finds them, too:',
        p.math('A v = lambda v')
      ]);
      p.plane({
        box: [520, 20, 440, 440],
        window: [-3.6, 3.6, -3.6, 3.6],
        rows: [
          ['A circle((0, 0), 1)', { color: 'gray' }],
          ['circle((0, 0), 1)', { color: 'gray', width: 1 }],
          ['arrow((0, 0), A u)', { color: 'orange' }],
          ['arrow((0, 0), u)', { color: 'blue' }]
        ]
      });
      const find = p.note(0, 620, [
        '## How to find them',
        'When $A$ only stretches $v$ by $lambda$, then $A - lambda I$ sends $v$ to nothing. So that matrix squashes the plane, and its area factor is 0.',
        p.math('D(lambda) = det(A - lambda I)', { color: 'green' }),
        p.math('D(1)'),
        p.math('D(3)')
      ]);
      p.plane({
        box: [520, 600, 440, 300],
        names: ['lambda', 'y'],
        window: [-0.9, 4.9, -1.7, 3.9],
        even: false,
        rows: [['D(lambda)', { color: 'green' }]]
      });
      p.thread(turn, find, 'without searching');
    }
  },
  {
    id: 'fibonacci',
    title: 'Rabbits and a matrix',
    topic: 'Fibonacci numbers',
    about: 'Add the last two numbers, again and again. Where is that going?',
    face: '1,\\,1,\\,2,\\,3,\\,5,\\,8,\\,\\ldots',
    draw(p) {
      const again = p.note(0, 0, [
        '# Again and again',
        'Each number is the sum of the two before it.',
        p.math('F_0 = 0, F_1 = 1'),
        p.math('F_{n+2} = F_{n+1} + F_n', { color: 'blue' }),
        p.math('n = 1 -> 12'),
        p.math('F_n'),
        'How much larger does it get each time?',
        p.math('F_{n+1}/F_n', { color: 'yellow' }),
        p.math('F_13/F_12')
      ]);
      p.table({ box: [520, 20], name: 'n', values: [1, 2, 3, 4, 5, 6, 8, 12], rows: ['F_n', 'F_{n+1}/F_n'] });
      const matrix = p.note(0, 500, [
        '## One step is a matrix',
        'Keep the last two numbers in an arrow. Then one step is always the same matrix.',
        p.math('M = [1, 1; 1, 0]', { color: 'purple' }),
        p.math('M (8, 5)'),
        'After many steps every arrow points in the direction that is only stretched, and the factor is its eigenvalue.',
        p.math('eigenvalues(M)'),
        p.math('phi = (1 + sqrt(5))/2', { color: 'green' }),
        p.math('phi^2 = phi + 1'),
        'With both directions there is a formula without any steps:',
        p.math('(phi^12 - (1 - phi)^12)/sqrt(5)'),
        p.math('F_12')
      ]);
      p.plane({
        box: [520, 520, 520, 420],
        window: [-1.5, 14.5, -1.8, 11.1],
        rows: [
          ['line((0, 0), (phi, 1))', { color: 'green', width: 1.5 }],
          ['line((0, 0), (1 - phi, 1))', { color: 'gray', width: 1 }],
          ['(F_{n+1}, F_n)', { color: 'blue' }],
          ['segment((F_n, F_{n-1}), (F_{n+1}, F_n))', { color: 'blue', width: 1 }]
        ]
      });
      p.thread(again, matrix, 'two at a time');
    }
  },
  {
    id: 'polynomials',
    title: 'Taking the slope is a matrix',
    topic: 'Abstract vector spaces',
    about: 'Whatever can be added and stretched is a vector. Even a curve.',
    face: '\\frac{d}{dx}=\\begin{bmatrix}0&1&0\\\\0&0&2\\\\0&0&0\\end{bmatrix}',
    draw(p) {
      p.note(0, 0, [
        '# Curves are vectors too',
        'Four numbers say everything about a curve like this one:',
        p.math('c = (1, -2, -0.5, 0.5)', { color: 'blue' }),
        p.math('f(x) = c_1 + c_2 x + c_3 x^2 + c_4 x^3', { color: 'blue' }),
        'Taking the slope brings every exponent down by one. On the four numbers that is a matrix:',
        p.math('D = [0, 1, 0, 0; 0, 0, 2, 0; 0, 0, 0, 3; 0, 0, 0, 0]', { color: 'purple' }),
        p.math('m = D c', { color: 'green' }),
        p.math('g(x) = m_1 + m_2 x + m_3 x^2 + m_4 x^3', { color: 'green' }),
        p.math("f'(x) = g(x)"),
        'Do it four times, and nothing is left:',
        p.math('D^4 c'),
        '[Which curves does](gray) $D$ [only stretch?](gray)'
      ]);
      p.plane({
        box: [520, 20, 560, 420],
        window: [-3.2, 3.8, -5.2, 5.2],
        even: false,
        rows: [
          ['f(x)', { color: 'blue' }],
          ['g(x)', { color: 'green' }]
        ]
      });
      p.cells({ box: [520, 480], rows: ['D', 'D^2', 'D^3'], numbers: true });
    }
  }
];

import type { Example } from './page';

/** Chapter by chapter, what calculus is made of: small nudges, and adding up many small pieces. */
export const calculus: readonly Example[] = [
  {
    id: 'circle',
    title: 'The area of a circle',
    topic: 'Integrals',
    about: 'Cut a disk into rings, straighten them, and add them up.',
    face: '\\sum 2\\pi r\\,dr',
    draw(p) {
      const cut = p.note(0, 0, [
        '# The area of a circle',
        'A disk is hard to measure, a strip is easy. So cut the disk into thin rings and pull every one of them straight.',
        p.math('R = 1'),
        p.math('dr = 0.1', { color: 'yellow', range: [0.01, 0.5] }),
        p.math('r = 0 -> R'),
        p.math('t = 0', { range: [0, 1] }),
        '[Drag](gray) $t$ [from 0 to 1. Then make](gray) $dr$ [smaller.](gray)'
      ]);
      p.plane({
        box: [520, 20, 800, 311],
        window: [-1.3, 7.7, -1.5, 2],
        axes: false,
        grid: 'none',
        rows: [['morph(ring((0, 0), r, dr), rect(1.3, r - 0.5, 2 pi r, dr), t)', { color: 'blue' }]]
      });
      const around = p.math('2 pi r', { color: 'blue' });
      const all = p.math('sum 2 pi r dr');
      const add = p.note(0, 430, [
        '## Side by side',
        'Each strip is as long as its ring was around, and as wide as the cut:',
        around,
        'Next to one another they almost fill a triangle.',
        all,
        p.math('1/2 R (2 pi R)'),
        p.math('sum 2 pi r dr = pi R^2')
      ]);
      p.plane({
        box: [520, 440, 480, 340],
        names: ['r', 'y'],
        window: [-0.12, 1.25, -0.7, 7],
        even: false,
        rows: [
          [around, { color: 'blue' }],
          [all, { color: 'yellow' }]
        ]
      });
      p.thread(cut, add, 'straighten them');
    }
  },
  {
    id: 'speed',
    title: 'Speed in a single moment',
    topic: 'Derivatives',
    about: 'In one moment nothing moves. Give it a little time and watch what the ratio settles on.',
    face: '\\frac{ds}{dt}',
    draw(p) {
      const s = p.math('s(t) = 3t^2 - t^3', { color: 'blue' });
      p.note(0, 0, [
        '# Speed in one moment',
        'A car has driven $s(t)$ metres after $t$ seconds.',
        s,
        'How fast is it at one moment? In a single moment it does not move at all. So look a little later, and see how far it got.',
        p.math('t = 0.6', { range: [0, 2] }),
        p.math('dt = 0.5', { color: 'yellow', range: [0.001, 1] }),
        p.math('ds', { color: 'red' }),
        p.math('ds/dt', { color: 'green' }),
        'The smaller the step, the closer this comes to',
        p.math("s'(t)"),
        '[Shrink](gray) $dt$[. When is the car fastest?](gray)'
      ]);
      p.plane({
        box: [520, 20, 620, 540],
        names: ['t', 's'],
        window: [-0.25, 2.35, -0.5, 4.5],
        even: false,
        rows: [
          s,
          ['line((t, s(t)), (t + dt, s(t + dt)))', { color: 'green' }],
          ['segment((t, s(t)), (t + dt, s(t)))', { color: 'yellow' }],
          ['segment((t + dt, s(t)), (t + dt, s(t + dt)))', { color: 'red' }],
          ['(t, s(t))', { color: 'ink' }]
        ]
      });
    }
  },
  {
    id: 'square',
    title: 'Why the slope of x² is 2x',
    topic: 'Power rule',
    about: 'Make a square a little larger and look at what was added.',
    face: 'd(x^2)=2x\\,dx+dx^2',
    draw(p) {
      const square = p.note(0, 0, [
        '# A square that grows',
        'Think of $x^2$ as a square. Push two of its sides out by $dx$.',
        p.math('x = 2', { range: [0.5, 3] }),
        p.math('dx = 0.4', { color: 'yellow', range: [0.01, 1] }),
        p.math('A = x^2', { color: 'blue' }),
        p.math('dA'),
        'Two strips and a tiny corner. When $dx$ is a tenth, the corner is a hundredth, so for small steps only the strips count:',
        p.math('dA = 2x dx'),
        p.math('dA/dx')
      ]);
      p.plane({
        box: [520, 0, 440, 440],
        window: [-0.5, 3.6, -0.6, 3.5],
        axes: false,
        grid: 'none',
        rows: [
          ['rect(0, 0, x, x)', { color: 'blue' }],
          ['rect(x, 0, dx, x)', { color: 'yellow' }],
          ['rect(0, x, x, dx)', { color: 'yellow' }],
          ['rect(x, x, dx, dx)', { color: 'red' }],
          ['brace((x, 0), (0, 0), "x")', { color: 'blue' }],
          ['brace((x + dx, 0), (x, 0), "dx")', { color: 'yellow' }]
        ]
      });
      const cube = p.note(0, 570, [
        '## And a cube?',
        'Three slabs, three thin sticks and one corner.',
        p.math('V = x^3', { color: 'blue' }),
        p.math('dV'),
        p.math('dV = 3x^2 dx'),
        '[What would](gray) $x^4$ [be? Guess first, then write it down.](gray)'
      ]);
      p.space({
        box: [520, 500, 440, 420],
        range: { x: [0, 3], y: [0, 3], z: [0, 3] },
        grid: false,
        rows: [
          ['box((0, 0, 0), x, x, x)', { color: 'blue' }],
          ['box((x, 0, 0), dx, x, x)', { color: 'yellow' }],
          ['box((0, x, 0), x, dx, x)', { color: 'yellow' }],
          ['box((0, 0, x), x, x, dx)', { color: 'yellow' }],
          ['box((x, x, 0), dx, dx, x)', { color: 'orange' }],
          ['box((x, 0, x), dx, x, dx)', { color: 'orange' }],
          ['box((0, x, x), x, dx, dx)', { color: 'orange' }],
          ['box((x, x, x), dx, dx, dx)', { color: 'red' }]
        ]
      });
      p.thread(square, cube, 'one dimension more');
    }
  },
  {
    id: 'sine',
    title: 'Why the slope of sine is cosine',
    topic: 'Derivative of the sine',
    about: 'Walk a little further around a circle, and see how much higher that brings you.',
    face: '\\frac{d(\\sin\\theta)}{d\\theta}=\\cos\\theta',
    draw(p) {
      p.note(0, 0, [
        '# Sine around a circle',
        'Walk around a circle of radius 1. After the distance $theta$ you are $sin theta$ high.',
        p.math('theta = 0.8', { range: [0, 6.28] }),
        'Take one more small step along the circle.',
        p.math('dtheta = 0.3', { color: 'yellow', range: [0.001, 1] }),
        'How much higher are you?',
        p.math('d(sin theta)', { color: 'red' }),
        p.math('d(sin theta)/dtheta', { color: 'red' }),
        p.math('cos theta', { color: 'green' }),
        'Close up, the step is the long side of a tiny triangle. It has the shape of the large one, a quarter turn around: that is why the slope is the other side, $cos theta$.'
      ]);
      p.plane({
        box: [520, 0, 480, 480],
        window: [-1.3, 1.3, -1.3, 1.3],
        grid: 'none',
        rows: [
          ['circle((0, 0), 1)', { color: 'gray' }],
          ['polygon((0, 0), (cos theta, 0), (cos theta, sin theta))', { color: 'blue' }],
          ['segment((0, 0), (cos theta, 0))', { color: 'green' }],
          ['arc((0, 0), 1, theta, theta + dtheta)', { color: 'yellow', width: 4 }],
          [
            'segment((cos(theta + dtheta), sin theta), (cos(theta + dtheta), sin(theta + dtheta)))',
            { color: 'red' }
          ],
          ['segment((cos(theta + dtheta), sin theta), (cos theta, sin theta))', { color: 'gray' }]
        ]
      });
      p.plane({
        box: [520, 520, 680, 250],
        names: ['a', 'y'],
        window: [-0.4, 6.8, -1.32, 1.32],
        ticks: ['pi', 'plain'],
        rows: [
          ['sin(a)', { color: 'blue' }],
          ['cos(a)', { color: 'green' }],
          ['(theta, sin theta)', { color: 'blue' }],
          ['(theta, cos theta)', { color: 'green' }]
        ]
      });
    }
  },
  {
    id: 'product',
    title: 'A product is a rectangle',
    topic: 'Product rule',
    about: 'Two quantities that change, and the area between them.',
    face: 'd(fg)=f\\,dg+g\\,df',
    draw(p) {
      p.note(0, 0, [
        '# Products are areas',
        'Let one side be $f(x)$ and the other $g(x)$. When $x$ moves, both sides move.',
        p.math('f(x) = sin x + 1', { color: 'blue' }),
        p.math('g(x) = x^2/2 + 1', { color: 'green' }),
        p.math('x = 1', { range: [0, 1.6] }),
        p.math('dx = 0.3', { color: 'yellow', range: [0.01, 0.6] }),
        p.math('A = f(x) g(x)', { color: 'purple' }),
        'A strip along each side, and a corner too small to matter:',
        p.math('dA = f(x) dg + g(x) df'),
        'Per step, this is the rule:',
        p.math("d/dx (f(x) g(x)) = f(x) g'(x) + g(x) f'(x)")
      ]);
      p.plane({
        box: [520, 0, 520, 520],
        window: [-0.5, 3.1, -0.5, 3.1],
        axes: false,
        grid: 'none',
        rows: [
          ['rect(0, 0, f(x), g(x))', { color: 'purple' }],
          ['rect(f(x), 0, df, g(x))', { color: 'blue' }],
          ['rect(0, g(x), f(x), dg)', { color: 'green' }],
          ['rect(f(x), g(x), df, dg)', { color: 'red' }],
          ['brace((f(x), 0), (0, 0), "f")', { color: 'blue' }],
          ['brace((0, 0), (0, g(x)), "g")', { color: 'green' }],
          ['brace((f(x) + df, 0), (f(x), 0), "df")', { color: 'blue' }],
          ['brace((0, g(x)), (0, g(x) + dg), "dg")', { color: 'green' }]
        ]
      });
    }
  },
  {
    id: 'chain',
    title: 'A chain of number lines',
    topic: 'Chain rule',
    about: 'One small step moves the next number, and that one moves another.',
    face: '\\frac{dg}{dx}=\\frac{dg}{dh}\\,\\frac{dh}{dx}',
    draw(p) {
      const h = p.math('h = x^2', { color: 'blue' });
      const g = p.math('g = sin h', { color: 'yellow' });
      p.note(0, 0, [
        '# One thing moves another',
        'Move $x$ a little. That moves $h$, and $h$ moves $g$.',
        p.math('x = 0.8', { range: [0, 2.5] }),
        p.math('dx = 0.2', { range: [0.001, 0.5] }),
        h,
        g,
        'Every line stretches the step it is given, or squeezes it.',
        p.math('dh/dx', { color: 'blue' }),
        p.math('dg/dh', { color: 'yellow' }),
        'Both together, one after the other:',
        p.math('dg/dx = dg/dh dh/dx'),
        '[Where does](gray) $g$ [stand still although](gray) $x$ [moves?](gray)'
      ]);
      p.maps({
        box: [520, 20, 680, 420],
        name: 'x',
        range: [0, 2.5],
        mode: 'point',
        rows: [h, g]
      });
    }
  },
  {
    id: 'e',
    title: 'What is special about e',
    topic: 'Exponential growth',
    about: 'Every growth is as fast as it is large, times some number. For one of them that number is 1.',
    face: '\\frac{d}{dt}e^t=e^t',
    draw(p) {
      const M = p.math('M(t) = a^t', { color: 'blue' });
      const grow = p.note(0, 0, [
        '# What is special about $e$',
        'Something becomes $a$ times as much every day.',
        p.math('a = 2', { range: [1.2, 4] }),
        M,
        'How fast does it grow? Wait a tiny moment.',
        p.math('dt = 0.001', { color: 'yellow', range: [0.0001, 1] }),
        p.math('(M(t + dt) - M(t))/dt = M(t) (a^dt - 1)/dt'),
        'So the speed is always what is there already, times one number:',
        p.math('(a^dt - 1)/dt', { color: 'green' }),
        '[Drag](gray) $a$ [until the two curves are the same.](gray)'
      ]);
      p.plane({
        box: [520, 20, 560, 480],
        names: ['t', 'M'],
        window: [-2.4, 2.6, -0.6, 8],
        even: false,
        rows: [M, ["M'(t)", { color: 'green' }]]
      });
      const which = p.note(0, 600, [
        '## That one number',
        'It is small for small $a$ and large for large $a$. Somewhere in between it is 1, and that is where $e$ is.',
        p.math('d/dt e^t = e^t'),
        'For every other $a$ it has a name as well: the natural logarithm.',
        p.math('d/dt a^t = ln(a) a^t')
      ]);
      p.table({
        box: [520, 570],
        name: 'a',
        values: [1.5, 2, Math.E, 3, 4, 8],
        typed: { [String(Math.E)]: 'e' },
        rows: ['(a^dt - 1)/dt', 'ln(a)']
      });
      p.thread(grow, which, 'which number?');
    }
  },
  {
    id: 'ladder',
    title: 'A ladder that slides',
    topic: 'Implicit differentiation',
    about: 'Two quantities tied by one equation: when one of them moves, the other has to.',
    face: 'x^2+y^2=5^2',
    draw(p) {
      const wall = p.note(0, 0, [
        '# A ladder that slides',
        'A ladder of 5 metres leans against a wall. Its top comes down one metre every second.',
        p.math('y(t) = 4 - t', { color: 'blue' }),
        p.math('x(t) = sqrt(5^2 - y(t)^2)', { color: 'orange' }),
        p.math('t = 0', { range: [0, 4] }),
        'How fast does the bottom move away?',
        p.math("x'(t)", { color: 'orange' }),
        'Without any roots: the length never changes, so its change is zero.',
        p.math('x(t)^2 + y(t)^2 = 5^2'),
        p.math("2 x(t) x'(t) + 2 y(t) y'(t) = 0"),
        '[Play](gray) $t$[. What happens just before it lies on the floor?](gray)'
      ]);
      p.plane({
        box: [520, 20, 560, 480],
        window: [-0.7, 6.9, -1.3, 5.2],
        grid: 'none',
        rows: [
          ['segment((0, y(t)), (x(t), 0))', { color: 'ink', width: 4 }],
          ["arrow((x(t), 0), (x(t) + x'(t), 0))", { color: 'orange' }],
          ["arrow((0, y(t)), (0, y(t) + y'(t)))", { color: 'blue' }]
        ]
      });
      const circle = p.note(0, 620, [
        '## The same equation is a circle',
        'Stand on it and take a small step, without leaving it. Then $2x dx + 2y dy$ has to be zero, and that says where the step goes.',
        p.math('phi = 0.9', { range: [0, 6.28] }),
        p.math('P = 5 (cos phi, sin phi)', { color: 'yellow' }),
        'The slope there:',
        p.math('m = -P_1/P_2', { color: 'green' })
      ]);
      p.plane({
        box: [520, 560, 440, 440],
        window: [-7, 7, -7, 7],
        rows: [
          ['x^2 + y^2 = 5^2', { color: 'blue' }],
          ['y = P_2 + m (x - P_1)', { color: 'green' }],
          ['P', { color: 'yellow' }]
        ]
      });
      p.thread(wall, circle, 'any place, any direction');
    }
  },
  {
    id: 'limit',
    title: 'What 0/0 can be',
    topic: 'Limits, L’Hôpital’s rule',
    about: 'Someone names a distance, however small. Can you always stay within it?',
    face: '\\lim_{h\\to 0}\\frac{(2+h)^3-2^3}{h}',
    draw(p) {
      const f = p.math('f(h) = ((2 + h)^3 - 2^3)/h', { color: 'blue' });
      const box = p.note(0, 0, [
        '# What 0/0 can be',
        'At $h = 0$ this is nothing over nothing. Everywhere else it is a number.',
        f,
        p.math('f(0)'),
        p.math('f(0.001)'),
        'Is there one value that belongs into the gap? Say 12. Somebody asks to come this close:',
        p.math('epsilon = 2', { color: 'red', range: [0.1, 4] }),
        'Find a distance around zero that does it for every $h$ in there.',
        p.math('delta = 0.6', { color: 'yellow', range: [0.001, 1] }),
        p.math('r = -delta -> delta'),
        p.math('max(|f(r) - 12|) < epsilon'),
        'If you can answer whatever they ask, 12 is the limit.',
        p.math('lim_{h->0} f(h)')
      ]);
      p.plane({
        box: [520, 20, 560, 560],
        names: ['h', 'y'],
        window: [-1.25, 1.25, 5, 19],
        even: false,
        rows: [
          ['rect(-delta, 12 - epsilon, 2 delta, 2 epsilon)', { color: 'yellow' }],
          ['y = 12 + epsilon', { color: 'red', width: 1.5 }],
          ['y = 12 - epsilon', { color: 'red', width: 1.5 }],
          f,
          ['(0, 12)', { color: 'ink' }]
        ]
      });
      const ratio = p.note(0, 760, [
        '## Two slopes instead',
        'At $x = 1$ both of these are zero. Right beside it each of them is its slope times a tiny step, and the step cancels.',
        p.math('u(x) = sin(pi x)', { color: 'green' }),
        p.math('v(x) = x^2 - 1', { color: 'purple' }),
        p.math('u(1.0001)/v(1.0001)'),
        p.math("u'(1)/v'(1)"),
        p.math('lim_{x->1} u(x)/v(x)')
      ]);
      p.plane({
        box: [520, 740, 560, 320],
        window: [-0.4, 2.2, -1.5, 1.6],
        even: false,
        rows: [
          ['u(x)', { color: 'green' }],
          ['v(x)', { color: 'purple' }],
          ["u'(1) (x - 1) {0.6 < x < 1.4}", { color: 'yellow', width: 1.5 }],
          ["v'(1) (x - 1) {0.6 < x < 1.4}", { color: 'yellow', width: 1.5 }]
        ]
      });
      p.thread(box, ratio, 'another 0/0');
    }
  },
  {
    id: 'distance',
    title: 'How far did the car go?',
    topic: 'Fundamental theorem of calculus',
    about: 'You only see the speedometer. Add up many short moments.',
    face: '\\int_0^8 t(8-t)\\,dt',
    draw(p) {
      const v = p.math('v(t) = t (8 - t)', { color: 'yellow' });
      const strips = p.math('sum v(t) dt', { color: 'blue' });
      const add = p.note(0, 0, [
        '# How far did the car go?',
        'You only see how fast it is. For a short moment, act as if the speed stayed the same: then the distance is a thin strip.',
        v,
        p.math('t = 0 -> 8'),
        p.math('dt = 0.5', { range: [0.01, 2] }),
        strips,
        p.math('int_0^8 v(t) dt'),
        '[Make](gray) $dt$ [smaller and watch the two numbers meet.](gray)'
      ]);
      p.plane({
        box: [520, 20, 600, 400],
        names: ['t', 'v'],
        window: [-0.6, 9, -1.6, 18],
        even: false,
        tie: { x: 'time' },
        rows: [strips, v]
      });
      const s = p.math('s(T) = sum_{t < T} v(t) dt', { color: 'blue' });
      const until = p.note(0, 560, [
        '## Until some moment',
        'Stop adding at $T$, and the distance becomes a function of its own.',
        s,
        p.math('T = 5', { color: 'red', range: [0, 8] }),
        p.math('s(T)', { color: 'blue' }),
        'Wait a little longer, and one more strip is added. It is as high as the speed, so the slope of the distance is the speed.',
        p.math('F(T) = 4 T^2 - T^3/3', { color: 'green' }),
        p.math("F'(T) = v(T)"),
        'Whoever finds a function with that slope does not have to add up anything:',
        p.math('F(8) - F(0)')
      ]);
      p.plane({
        box: [520, 540, 600, 440],
        names: ['t', 's'],
        window: [-0.6, 9, -9, 100],
        even: false,
        tie: { x: 'time' },
        rows: [
          ['s(t)', { color: 'blue' }],
          ['F(t)', { color: 'green' }],
          ['(T, s(T))', { color: 'red' }]
        ]
      });
      p.thread(add, until, 'stop earlier');
    }
  },
  {
    id: 'average',
    title: 'The average of a curve',
    topic: 'Mean value',
    about: 'How do you add up infinitely many numbers and divide by how many there are?',
    face: '\\frac{1}{\\pi}\\int_0^{\\pi}\\sin x\\,dx',
    draw(p) {
      const some = p.note(0, 0, [
        '# The average of a curve',
        'How high is a hill of the sine on average? Look at it in some places, add, and divide by how many there were.',
        p.math('x = 0 -> pi'),
        p.math('dx = 0.3', { color: 'yellow', range: [0.01, 1] }),
        p.math('h = mean(sin x)', { color: 'green' }),
        'There are $pi/dx$ places. Dividing by that is the same as multiplying with $dx/pi$, so an average is an area divided by its width:',
        p.math('(sum sin(x) dx)/pi'),
        p.math('1/pi int_0^pi sin(x) dx')
      ]);
      p.plane({
        box: [520, 20, 620, 400],
        window: [-0.4, 3.6, -0.3, 1.35],
        ticks: ['pi', 'plain'],
        tie: { x: 'hill' },
        even: false,
        rows: [
          ['sin(x) dx', { color: 'yellow' }],
          ['sin(x)', { color: 'blue' }],
          ['segment((0, h), (pi, h))', { color: 'green', width: 3 }]
        ]
      });
      const slope = p.note(0, 590, [
        '## The same thing as a slope',
        'The area comes from a function that has the sine as its slope.',
        p.math('F(x) = -cos(x)', { color: 'purple' }),
        p.math("F'(x) = sin(x)"),
        p.math('(F(pi) - F(0))/pi', { color: 'green' }),
        'How much it climbs, divided by how far it went: the average of all slopes is the slope from the beginning to the end.'
      ]);
      p.plane({
        box: [520, 570, 620, 340],
        window: [-0.4, 3.6, -1.35, 1.35],
        ticks: ['pi', 'plain'],
        tie: { x: 'hill' },
        even: false,
        rows: [
          ['F(x)', { color: 'purple' }],
          ['segment((0, F(0)), (pi, F(pi)))', { color: 'green', width: 3 }]
        ]
      });
      p.thread(some, slope, 'where does the area come from?');
    }
  },
  {
    id: 'second',
    title: 'The slope of the slope',
    topic: 'Second derivative',
    about: 'Where you are, how fast you go, and how hard you are pushed into the seat.',
    face: '\\frac{d^2s}{dt^2}',
    draw(p) {
      const s = p.math('s(t) = 3t^2 - 2t^3', { color: 'blue' });
      p.note(0, 0, [
        '# The slope of the slope',
        'A lift goes up one floor: it starts, and it stops. Where is it, how fast is it, and what do you feel in your knees?',
        s,
        p.math('t = 0.25', { range: [0, 1] }),
        p.math("s'(t)", { color: 'green' }),
        p.math("s''(t)", { color: 'red' }),
        'With small steps: take one, and then another one. The second is a little longer than the first.',
        p.math('dt = 0.05', { color: 'yellow', range: [0.001, 0.2] }),
        p.math('ds'),
        p.math('dds'),
        p.math('dds/dt^2', { color: 'red' }),
        '[Where does the first curve stop bending upwards? See what the other two do there.](gray)'
      ]);
      const common = { names: ['t', 'y'] as [string, string], even: false, tie: { x: 'lift' } };
      p.plane({
        box: [520, 20, 560, 220],
        ...common,
        window: [-0.08, 1.12, -0.25, 1.35],
        rows: [s, ['(t, s(t))', { color: 'blue' }]]
      });
      p.plane({
        box: [520, 260, 560, 220],
        ...common,
        window: [-0.08, 1.12, -0.4, 2],
        rows: [["s'(t)", { color: 'green' }], ["(t, s'(t))", { color: 'green' }]]
      });
      p.plane({
        box: [520, 500, 560, 220],
        ...common,
        window: [-0.08, 1.12, -7.5, 7.5],
        rows: [["s''(t)", { color: 'red' }], ["(t, s''(t))", { color: 'red' }]]
      });
    }
  },
  {
    id: 'taylor',
    title: 'A curve from a single point',
    topic: 'Taylor series',
    about: 'Know everything about one place, and rebuild the curve around it.',
    face: '\\cos x\\approx 1-\\frac{x^2}{2}+\\frac{x^4}{24}',
    draw(p) {
      const P = p.math('P(x) = c_0 + c_1 x + c_2 x^2', { color: 'yellow' });
      const three = p.note(0, 0, [
        '# A curve from one point',
        'Three numbers make a parabola. Which three make it lie on the cosine as closely as possible, around zero?',
        p.math('c_0 = 0.5', { range: [-2, 2] }),
        p.math('c_1 = 0.4', { range: [-2, 2] }),
        p.math('c_2 = 0.2', { range: [-2, 2] }),
        P,
        'The same height, the same slope, the same bend:',
        p.math('P(0) = cos 0'),
        p.math("P'(0) = -sin 0"),
        p.math("P''(0) = -cos 0"),
        '[Every number takes care of one of them, and leaves the others alone. Make all three true.](gray)'
      ]);
      p.plane({
        box: [520, 20, 640, 400],
        window: [-4.6, 4.6, -2.3, 3.45],
        ticks: ['pi', 'plain'],
        even: false,
        rows: [['cos(x)', { color: 'blue' }], ['P(x)', { color: 'yellow' }]]
      });
      const more = p.note(0, 660, [
        '## And go on',
        'Every further slope at zero gives one more term. Dividing by $n!$ makes up for what the slopes bring down from the exponent.',
        p.math('N = 2', { range: [0, 10] }),
        p.math('T(x) = sum_{n=0}^{N} (-1)^n x^(2n)/(2n)!', { color: 'green' }),
        p.math('T(1)'),
        p.math('cos(1)'),
        'Everything that is needed for the whole curve is there in one single point.'
      ]);
      p.plane({
        box: [520, 640, 640, 340],
        window: [-10, 10, -2.6, 2.6],
        ticks: ['pi', 'plain'],
        even: false,
        rows: [['cos(x)', { color: 'blue' }], ['T(x)', { color: 'green' }]]
      });
      p.thread(three, more, 'more slopes');
    }
  },
  {
    id: 'stretch',
    title: 'A slope without a graph',
    topic: 'Fixed points',
    about: 'A function moves the points of a line. Its slope says how far they are pulled apart.',
    face: '1+\\frac{1}{1+\\frac{1}{1+\\cdots}}',
    draw(p) {
      const f = p.math('f(x) = 1 + 1/x', { color: 'blue' });
      const line = p.note(0, 0, [
        '# A slope without a graph',
        'Look at a function as something that moves points from one line to another. The slope is how much the points around a place are pulled apart, or pushed together.',
        f,
        p.math('x = 1.5', { range: [0.5, 3] }),
        p.math("f'(x)", { color: 'yellow' }),
        'One number stays where it is:',
        p.math('phi = (1 + sqrt(5))/2', { color: 'green' }),
        p.math('f(phi) = phi'),
        p.math("f'(phi)", { color: 'yellow' }),
        'Around it everything moves closer together. So whoever starts near it comes nearer with every step.'
      ]);
      p.maps({
        box: [520, 20, 640, 300],
        name: 'x',
        range: [0.5, 3],
        mode: 'neighbours',
        same: [0.5, 3],
        rows: [f]
      });
      const again = p.note(0, 640, [
        '## Again and again',
        p.math('x_0 = 0.6', { color: 'orange', range: [0.2, 4] }),
        p.math('x_{n+1} = f(x_n)'),
        p.math('n = 0 -> 9'),
        p.math('x_9'),
        p.math('1 - phi'),
        'This one stays where it is as well. But how steep is it there? [Try to start right beside it.](gray)',
        p.math("f'(1 - phi)", { color: 'yellow' })
      ]);
      p.plane({
        box: [520, 380, 560, 560],
        names: ['a', 'b'],
        window: [0.2, 3.4, 0.2, 3.4],
        rows: [
          ['f(a)', { color: 'blue' }],
          ['b = a', { color: 'gray' }],
          ['segment((x_n, x_n), (x_n, x_{n+1}))', { color: 'orange' }],
          ['segment((x_n, x_{n+1}), (x_{n+1}, x_{n+1}))', { color: 'orange' }]
        ]
      });
      p.thread(line, again, 'do it again');
    }
  }
];

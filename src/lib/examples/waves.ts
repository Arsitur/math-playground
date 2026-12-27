import type { Example } from './page';

/** Things that turn, swing and fade. */
export const waves: readonly Example[] = [
  {
    id: 'euler',
    title: 'Walking to −1',
    topic: 'Euler’s formula',
    about: 'Add up arrows that each turn by a quarter, and end up on a circle.',
    face: 'e^{i\\pi}=-1',
    draw(p) {
      const walk = p.note(0, 0, [
        '# Walking to −1',
        'The sum for $e^x$ takes any number. Give it one that turns, and every piece becomes an arrow.',
        p.math('t = 2.2', { range: [0, 6.28] }),
        p.math('z(m) = (i t)^m/m!', { color: 'yellow' }),
        p.math('S(m) = sum_{k=0}^m z(k)', { color: 'blue' }),
        p.math('n = 1 -> 16'),
        'Times $i$ is a quarter turn, times $t/n$ makes it shorter. So the arrows soon end up in one place:',
        p.math('S(16)'),
        p.math('e^(i t)', { color: 'green' }),
        '[Drag](gray) $t$ [until the walk ends at −1. Which number is that?](gray)'
      ]);
      p.plane({
        box: [520, 20, 560, 480],
        window: [-2.9, 2.9, -2.1, 2.87],
        rows: [
          ['circle(0, 1)', { color: 'gray', width: 1 }],
          ['arrow(0, S(0))', { color: 'yellow' }],
          ['arrow(S(n - 1), S(n))', { color: 'yellow' }],
          ['e^(i t)', { color: 'green', as: 'arrow' }]
        ]
      });
      const why = p.note(0, 640, [
        '## Why a circle?',
        'Because of the way it moves when $t$ grows:',
        p.math('d/dt e^(i t) = i e^(i t)'),
        'Its speed is where it is, turned by a quarter. It always moves sideways, so it never gets closer and never further away.',
        p.math('|e^(i t)|'),
        p.math('e^(i t) = cos t + i sin t'),
        p.math('e^(i pi) = -1')
      ]);
      p.plane({
        box: [520, 660, 460, 380],
        window: [-2.3, 2.3, -1.65, 2.15],
        rows: [
          ['arc(0, 1, 0, t)', { color: 'gray' }],
          ['e^(i t)', { color: 'green', as: 'arrow' }],
          ['arrow(e^(i t), e^(i t) + i e^(i t))', { color: 'red' }]
        ]
      });
      p.thread(walk, why, 'and it stays there');
    }
  },
  {
    id: 'fourier',
    title: 'Circles that draw a square',
    topic: 'Fourier series',
    about: 'Let circles ride on circles, and write down how high the last one is.',
    face: '\\sin t+\\frac{\\sin 3t}{3}+\\frac{\\sin 5t}{5}+\\ldots',
    draw(p) {
      p.note(0, 0, [
        '# Circles on circles',
        'The first circle turns once. On its rim sits a smaller one that turns three times, then one that turns five times, and so on.',
        p.math('N = 4', { range: [1, 30] }),
        p.math('k = 1 -> N'),
        p.math('r(j) = 4/(pi (2j - 1))'),
        p.math('c(t, m) = sum_{j=1}^m r(j) e^((2j - 1) i t)', { color: 'blue' }),
        'Only the height of the last point counts:',
        p.math('f(t) = sum_{j=1}^N r(j) sin((2j - 1) t)', { color: 'yellow' }),
        p.math('T = 0.9', { range: [0, 6.28] }),
        '[Play](gray) $T$[. Then take more circles: nothing but round things, and out comes a corner.](gray)'
      ]);
      const height = 'height';
      p.plane({
        box: [520, 20, 400, 400],
        window: [-2, 2, -2, 2],
        axes: false,
        grid: 'none',
        tie: { y: height, scale: height },
        rows: [
          ['circle(c(T, k - 1), r(k))', { color: 'gray', width: 1 }],
          ['segment(c(T, k - 1), c(T, k))', { color: 'blue' }],
          ['ray(c(T, N), c(T, N) + 1)', { color: 'gray', width: 1 }],
          ['c(T, N)', { color: 'yellow' }]
        ]
      });
      p.plane({
        box: [940, 20, 680, 400],
        names: ['t', 'f'],
        window: [-0.2, 6.6, -2, 2],
        ticks: ['pi', 'plain'],
        tie: { y: height, scale: height },
        rows: [
          ['f(t)', { color: 'yellow' }],
          ['ray((T, f(T)), (T - 1, f(T)))', { color: 'gray', width: 1 }],
          ['(T, f(T))', { color: 'yellow' }]
        ]
      });
    }
  },
  {
    id: 'winding',
    title: 'Which notes are in a sound?',
    topic: 'Fourier transform',
    about: 'Wind a sound around a circle. When it is wound at the right speed, it leans to one side.',
    face: '\\int g(t)\\,e^{-2\\pi iwt}\\,dt',
    draw(p) {
      const sound = p.note(0, 0, [
        '# What is in this sound?',
        'Two notes at once, one of them quieter. By looking at the wave it is hard to tell how high they are.',
        p.math('g(t) = cos(2 pi 3 t) + 0.6 cos(2 pi 5 t)', { color: 'blue' }),
        p.math('t = 0 -> 4'),
        p.math('dt = 0.005')
      ]);
      p.plane({
        box: [520, 20, 760, 240],
        names: ['t', 'g'],
        window: [-0.1, 4.1, -2, 2],
        even: false,
        rows: [['g(t)', { color: 'blue' }]]
      });
      const w = p.math('w = 2.6', { range: [0, 7] });
      const wind = p.note(0, 340, [
        '## Wind it around a circle',
        'So let it run around, $w$ times in every second.',
        w,
        p.math('g(t) e^(-2 pi i w t)', { color: 'blue' }),
        'Almost always it is spread all around, and its middle stays near 0. Not when $w$ hits one of the notes.',
        p.math('M(w) = mean(g(t) e^(-2 pi i w t))', { color: 'yellow' }),
        p.math('|M(w)|'),
        '[Drag](gray) $w$[. What does the height of a peak say?](gray)'
      ]);
      p.plane({
        box: [520, 360, 380, 380],
        window: [-1.8, 1.8, -1.8, 1.8],
        rows: [
          ['g(t) e^(-2 pi i w t)', { color: 'blue', width: 1.5, as: 'line' }],
          ['M(w)', { color: 'yellow', as: 'arrow' }]
        ]
      });
      p.plane({
        box: [920, 360, 460, 380],
        names: ['w', 'M'],
        window: [-0.3, 7.2, -0.08, 0.68],
        even: false,
        rows: [
          ['|M(w)|', { color: 'yellow' }],
          ['(w, |M(w)|)', { color: 'yellow' }]
        ]
      });
      p.thread(sound, wind, 'around and around');
    }
  },
  {
    id: 'pendulum',
    title: 'A swing, step by step',
    topic: 'Differential equations',
    about: 'Nobody has a simple formula for a swing. But what happens next is easy to say.',
    face: '\\ddot\\theta=-\\frac{g}{L}\\sin\\theta',
    draw(p) {
      const step = p.note(0, 0, [
        '# A swing, step by step',
        'There is no simple formula for how a swing moves. But it is easy to say what happens in the next moment.',
        p.math('g = 9.8, L = 2'),
        p.math('mu = 0.25', { range: [0, 1] }),
        p.math('dt = 0.02', { color: 'yellow', range: [0.005, 0.1] }),
        p.math('theta_0 = 2.6', { range: [-3.1, 3.1] }),
        p.math('omega_0 = 0', { range: [-6, 6] }),
        'The angle changes by the speed, and the speed by what pulls and what brakes:',
        p.math('theta_{n+1} = theta_n + omega_n dt', { color: 'blue' }),
        p.math('omega_{n+1} = omega_n - (mu omega_n + g/L sin theta_{n+1}) dt', { color: 'red' }),
        p.math('n = 0 -> 700'),
        p.math('m = 40', { range: [0, 700] }),
        '[Play](gray) $m$[. How hard do you have to push for it to go over the top?](gray)'
      ]);
      p.plane({
        box: [520, 20, 340, 340],
        window: [-2.6, 2.6, -2.6, 2.6],
        axes: false,
        grid: 'none',
        rows: [
          ['segment(0, L (sin theta_m, -cos theta_m))', { color: 'ink' }],
          ['L (sin theta_m, -cos theta_m)', { color: 'blue', width: 6 }]
        ]
      });
      p.plane({
        box: [880, 20, 640, 340],
        names: ['t', 'theta'],
        window: [-0.6, 14.4, -3.4, 3.4],
        even: false,
        rows: [
          ['(n dt, theta_n)', { color: 'blue', as: 'line' }],
          ['(m dt, theta_m)', { color: 'blue' }]
        ]
      });
      const all = p.note(0, 700, [
        '## Every swing at once',
        'The angle and the speed together say everything about a swing. So every swing is a point, and at every point it is clear where it goes next:',
        p.math('F(x, v) = (v, -mu v - g/L sin x)', { color: 'gray' }),
        'Follow the arrows, and that is the whole life of the swing.',
        '[Start it somewhere else. Where do all of them end?](gray)'
      ]);
      p.plane({
        box: [520, 500, 760, 480],
        names: ['theta', 'omega'],
        window: [-4, 10, -6.5, 6.5],
        even: false,
        ticks: ['pi', 'plain'],
        rows: [
          ['F(theta, omega)', { color: 'gray', as: 'field' }],
          ['(theta_n, omega_n)', { color: 'purple', as: 'line' }],
          ['(theta_m, omega_m)', { color: 'purple' }]
        ]
      });
      p.thread(step, all, 'all of them');
    }
  },
  {
    id: 'heat',
    title: 'Heat evens out',
    topic: 'Heat equation',
    about: 'What is bent straightens itself, and the more it is bent the faster.',
    face: '\\frac{\\partial u}{\\partial t}=\\frac{\\partial^2 u}{\\partial x^2}',
    draw(p) {
      const rod = p.note(0, 0, [
        '# Heat evens out',
        'A thin rod is warm in some places and cold in others. $u(x, t)$ says how warm it is at $x$ after some time $t$.',
        p.math('u(x, t) = e^(-t) sin x + 1/2 e^(-25t) sin(5x)', { color: 'orange' }),
        p.math('T = 0.01', { range: [0, 0.5] }),
        'Every place looks at its neighbours. Warmer than they are on average, and it cools down. That is what bending means:',
        p.math('partial u/partial t = partial^2 u/partial x^2'),
        '[Drag](gray) $T$[. Which bumps go first?](gray)'
      ]);
      p.plane({
        box: [520, 20, 640, 400],
        names: ['x', 'u'],
        window: [-0.1, 3.24, -0.1, 1.75],
        ticks: ['pi', 'plain'],
        even: false,
        rows: [
          ['s = 0.1 -> 3.1', { hidden: true }],
          ['ds = 0.1', { hidden: true }],
          ['q(x, t) = partial u/partial t', { hidden: true }],
          ['u(x, 0)', { color: 'gray', width: 1 }],
          ['u(x, T)', { color: 'orange' }],
          ['arrow((s, u(s, T)), (s, u(s, T) + 0.03 q(s, T)))', { color: 'blue', width: 1.5 }]
        ]
      });
      const waves = p.note(0, 560, [
        '## Each wave on its own',
        'It is a sum of two waves, and each of them only fades. The one that is five times as short is bent 25 times as much:',
        p.math('partial^2/partial x^2 sin(5x)'),
        'so it is gone 25 times as fast. In the end only the long one is left.',
        p.math('u(1.5, 0.5)/sin(1.5)'),
        p.math('e^(-0.5)')
      ]);
      p.space({
        box: [520, 480, 640, 460],
        names: ['x', 't', 'u'],
        range: { x: [0, 3.14], y: [0, 0.5], z: [0, 1.5] },
        eye: { theta: -2.15, phi: 1.02, zoom: 1 },
        even: false,
        rows: [
          ['u(x, t)', { color: 'orange' }],
          ['(x, T, u(x, T))', { color: 'blue' }]
        ]
      });
      p.thread(rod, waves, 'why the small ones first');
    }
  },
  {
    id: 'domain-powers',
    title: 'Cube roots in color',
    topic: 'Complex domain coloring',
    about: 'Phase paints the hue and magnitude sets the brightness — zeros turn dark where the roots sit.',
    face: 'z^3 - 1',
    draw(p) {
      p.note(0, 0, [
        '# Cube roots in color',
        'Every complex number has a direction (hue) and a length (brightness). Zeros turn black and the unit circle stays vivid.',
        p.math('w(x, y) = (x + i y)^3 - 1'),
        'Count the dark pits: each wraps through every color three times around? No, once per root — three simple zeros on the unit circle.',
        '[Switch the look](gray) between Arrows, Moved grid and Domain.'
      ]);
      p.plane({
        box: [520, 20, 560, 480],
        window: [-2.2, 2.2, -1.9, 1.9],
        rows: [['w(x, y)', { as: 'domain' }]]
      });
    }
  },
  {
    id: 'domain-poles',
    title: 'Zeros and poles',
    topic: 'Rational complex maps',
    about: 'Zeros collapse into dark pits while poles flare white with reversed color order.',
    face: '\\frac{z^2 - 1}{z^2 + 1}',
    draw(p) {
      p.note(0, 0, [
        '# Zeros and poles',
        'A fraction puts dark zeros where the top vanishes and bright poles where the bottom does.',
        p.math('w(x, y) = ((x + i y)^2 - 1) / ((x + i y)^2 + 1)'),
        'Trace around $1$ or $-1$: the hue runs forward. Trace around $i$ or $-i$: it runs backward.',
        '[Hover anywhere](gray) to inspect Re, Im, |w| and arg(w).'
      ]);
      p.plane({
        box: [520, 20, 560, 480],
        window: [-2.6, 2.6, -2.2, 2.2],
        rows: [['w(x, y)', { as: 'domain' }]]
      });
    }
  },
  {
    id: 'domain-exp',
    title: 'Rainbow stripes of exp',
    topic: 'Complex exponential',
    about: 'Moving right scales brightness; moving up repeats every hue every 2π.',
    face: 'e^{x + iy}',
    draw(p) {
      p.note(0, 0, [
        '# Rainbow stripes of exp',
        'Because $e^(x + i y) = e^x (cos y + i sin y)$, horizontal motion changes only length and vertical motion changes only angle.',
        p.math('w(x, y) = e^(x + i y)'),
        'Dark on the left, bright on the right, and periodic rainbow bands stacked every $2 pi$ up the imaginary axis.'
      ]);
      p.plane({
        box: [520, 20, 560, 480],
        window: [-3, 3, -4.2, 4.2],
        ticks: ['plain', 'pi'],
        rows: [['w(x, y)', { as: 'domain' }]]
      });
    }
  }
];

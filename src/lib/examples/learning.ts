import type { Example } from './page';

/** How a machine learns: nothing but slopes, arrows and matrices, and a lot of small steps. */
export const learning: readonly Example[] = [
  {
    id: 'line',
    title: 'The best line',
    topic: 'Linear regression',
    about: 'Draw the mistakes of a line as squares, and make them as small as they get.',
    face: '\\min_{m,\\,b}\\;\\sum_i\\left(y_i-mx_i-b\\right)^2',
    draw(p) {
      const P = p.math('P = [(1, 1.4), (2, 2.7), (3, 2.6), (4, 4.3), (5, 4.2)]', { color: 'yellow' });
      const f = p.math('f(x) = m x + b', { color: 'blue' });
      const try1 = p.note(0, 0, [
        '# The best line',
        'Five things that somebody measured. Which line tells best what comes next?',
        P,
        p.math('i = 1 -> 5'),
        p.math('x_i = P_{i,1}, y_i = P_{i,2}'),
        p.math('m = 0.4', { color: 'orange', range: [-1, 2] }),
        p.math('b = 2', { color: 'orange', range: [-2, 5] }),
        f,
        'It misses every point by a little. Square these and add them up, and one number says how wrong the line is:',
        p.math('r_i = y_i - f(x_i)', { color: 'red' }),
        p.math('sum r_i^2'),
        '[Drag](gray) $m$ [and](gray) $b$[. How small do the squares get? The points can be moved as well.](gray)'
      ]);
      p.plane({
        box: [520, 20, 620, 480],
        window: [-0.6, 7.15, -0.6, 5.4],
        rows: [['rect(x_i, f(x_i), r_i, r_i)', { color: 'red' }], f, P]
      });
      const map = p.note(0, 780, [
        '## Every line is a point',
        'A line is two numbers. So all lines lie on a map, and over every one of them stands how wrong it is:',
        p.math('L(u, v) = sum_{k=1}^5 (y_k - u x_k - v)^2', { color: 'purple' }),
        'At the bottom it goes neither up nor down, whichever way you look:',
        p.math('grad L(u, v) = (0, 0)'),
        '[Drag the point on the map, and the line above moves along.](gray)'
      ]);
      p.plane({
        box: [520, 780, 460, 380],
        names: ['u', 'v'],
        window: [-0.35, 1.85, -2.4, 4.4],
        even: false,
        rows: [
          ['sqrt(L(u, v))', { color: 'purple', as: 'contours' }],
          ['(m, b)', { color: 'orange' }]
        ]
      });
      p.thread(try1, map, 'is there a best one?');
    }
  },
  {
    id: 'descent',
    title: 'Downhill in the fog',
    topic: 'Gradient descent, momentum',
    about: 'Feel the slope, take a step against it, and again. A heavy ball gets further.',
    face: 'w_{n+1}=w_n-a\\,\\nabla L(w_n)',
    draw(p) {
      const L = p.math('L(x, y) = x^4/4 - x^2 + x/4 + 3/2 y^2 + 1.4', { color: 'purple' });
      const start = p.math('w_0 = (2.1, 1.2)', { color: 'orange' });
      const walk = p.note(0, 0, [
        '# Downhill in the fog',
        'You cannot see the valley. You only feel how steep it is where you stand. So take a step against the slope, and then another one:',
        L,
        start,
        p.math('a = 0.05', { range: [0.005, 0.4] }),
        p.math('w_{n+1} = w_n - a grad L(w_n)', { color: 'orange' }),
        p.math('n = 0 -> 60'),
        'It gets to a bottom. But is it the deepest?',
        '[Start somewhere else. Then take steps that are too large.](gray)'
      ]);
      p.space({
        box: [520, 20, 560, 440],
        names: ['x', 'y', 'L'],
        range: { x: [-2.3, 2.3], y: [-1.6, 1.6], z: [0, 8] },
        eye: { theta: -2, phi: 0.45, zoom: 1.25 },
        rows: [
          ['L(x, y)', { color: 'purple' }],
          ['(w_{n,1}, w_{n,2}, L(w_n))', { color: 'orange' }]
        ]
      });
      const ball = p.note(0, 660, [
        '## A heavy ball',
        'What rolls does not stop at once. It keeps nine tenths of its speed, and the slope only bends its way:',
        p.math('u_0 = w_0, v_0 = (0, 0)'),
        p.math('v_{n+1} = 0.9 v_n + grad L(u_n)'),
        p.math('u_{n+1} = u_n - a v_{n+1}', { color: 'green' }),
        'With the same start and the same steps it rolls through the shallow valley, over the hill, and into the deep one.',
        '[Is that always better? Try other starts.](gray)'
      ]);
      p.plane({
        box: [520, 660, 560, 400],
        window: [-2.4, 2.4, -1.71, 1.71],
        rows: [
          ['L(x, y)', { color: 'purple', as: 'contours' }],
          ['u_n', { color: 'green' }],
          ['w_n', { color: 'orange' }],
          start
        ]
      });
      p.thread(walk, ball, 'stuck in the wrong valley');
    }
  },
  {
    id: 'neuron',
    title: 'One neuron draws a line',
    topic: 'Neurons',
    about: 'It weighs what comes in and says yes or no. Three of them cut out a triangle.',
    face: '\\sigma\\left(w\\cdot x+b\\right)',
    draw(p) {
      const w = p.math('w = (1.5, 1)', { color: 'red' });
      const one = p.note(0, 0, [
        '# One neuron draws a line',
        'A neuron gives every number that comes in a weight, adds them up, and squeezes the sum between 0 and 1:',
        w,
        p.math('b = -0.5', { range: [-4, 4] }),
        p.math('f(x, y) = sigmoid(w . (x, y) + b)', { color: 'blue' }),
        'Where the sum is 0 it cannot decide. That is a line, and $w$ stands on it like a flagpole.',
        '[Drag the tip of the arrow. What does turning it do, and what does its length? And](gray) $b$[?](gray)'
      ]);
      p.plane({
        box: [520, 20, 480, 480],
        window: [-3, 3, -3, 3],
        rows: [
          ['f(x, y)', { color: 'blue', as: 'heat' }],
          ['w . (x, y) + b = 0', { color: 'ink' }],
          [w, { as: 'arrow' }]
        ]
      });
      const more = p.note(0, 640, [
        '## Together they cut out shapes',
        'Here are a few that look in different directions. Only in the middle do all of them say yes:',
        p.math('N = 3', { range: [1, 12] }),
        p.math('k = 1 -> N'),
        p.math('d_k = (cos(2pi k/N), sin(2pi k/N))', { color: 'red' }),
        p.math('h(k, x, y) = sigmoid(6 - 6 d_k . (x, y))'),
        'One more neuron listens to these. Its own weights are all 9, and it wants every one of them to say yes:',
        p.math('g(x, y) = sigmoid(9 sum_{k=1}^N h(k, x, y) - 9N + 4)', { color: 'green' }),
        '[Take more of them. With enough neurons every shape can be cut out.](gray)'
      ]);
      p.plane({
        box: [520, 640, 480, 480],
        window: [-3, 3, -3, 3],
        rows: [
          ['g(x, y)', { color: 'green', as: 'heat' }],
          ['d_k . (x, y) = 1', { color: 'ink', opacity: 0.5 }],
          ['d_k', { color: 'red', as: 'arrow' }]
        ]
      });
      p.thread(one, more, 'and a triangle?');
    }
  },
  {
    id: 'backprop',
    title: 'Who is to blame?',
    topic: 'Backpropagation',
    about: 'Follow a small change through a neuron, and see how much each weight had to do with it.',
    face: '\\frac{dL}{dw}=\\frac{dL}{da}\\,\\frac{da}{dz}\\,\\frac{dz}{dw}',
    draw(p) {
      const z = p.math('z = w x + b', { color: 'blue' });
      const a = p.math('a = tanh(z)', { color: 'green' });
      const L = p.math('L = (a - y)^2', { color: 'red' });
      const chain = p.note(0, 0, [
        '# Who is to blame?',
        'One neuron and one example. It should have said $y$, but it says $a$:',
        p.math('x = 1.2, y = 0.2'),
        p.math('w = 0.9', { color: 'orange', range: [-2, 2] }),
        p.math('b = 0.4', { range: [-2, 2] }),
        z,
        a,
        L,
        'Move $w$ a little. That moves $z$, this moves $a$, and this moves how wrong it is:',
        p.math('dw = 0.1', { color: 'orange', range: [-0.5, 0.5] }),
        p.math('dz/dw'),
        p.math('da/dz'),
        p.math('dL/da'),
        '[Which of the three is small because the neuron is so sure of itself?](gray)'
      ]);
      p.maps({
        box: [520, 20, 640, 400],
        name: 'w',
        range: [-1.5, 1.5],
        rows: [z, a, L],
        mode: 'neighbours'
      });
      const whole = p.note(0, 860, [
        '## Backwards',
        'Multiplied, they are the slope that counts:',
        p.math('dL/dw = dL/da da/dz dz/dw'),
        'For $b$ only the last one is another one. All the rest is known already, and that is the whole trick: walk back once, and every weight knows its part.',
        p.math('dL/db = dL/da da/dz dz/db'),
        'So every weight can take a step against its slope:',
        p.math('w - 1/2 dL/dw', { color: 'orange' }),
        '[Put that in for](gray) $w$[, a few times.](gray)'
      ]);
      p.plane({
        box: [520, 860, 560, 360],
        names: ['w', 'L'],
        window: [-1.6, 1.6, -0.25, 1.6],
        even: false,
        rows: [L, ['(w, L)', { color: 'orange' }]]
      });
      p.thread(chain, whole, 'all of it at once');
    }
  },
  {
    id: 'softmax',
    title: 'The next word',
    topic: 'Softmax, sampling',
    about: 'Scores become chances. The temperature says how daring the choice is.',
    face: 'p_i=\\frac{e^{s_i/T}}{\\sum_j e^{s_j/T}}',
    draw(p) {
      const next = p.note(0, 0, [
        '# The next word',
        'The cat is asleep on the … A language model gives every word a score:',
        p.math('s = (2.9, 2.1, 1.6, 0.9, -1)'),
        p.math('i = 1 -> 5'),
        'Chances must not be negative, and together they have to be 1. So:',
        p.math('T = 1', { color: 'orange', range: [0.1, 5] }),
        p.math('p_i = e^(s_i/T)/(sum_{j=1}^5 e^(s_j/T))', { color: 'blue' }),
        'Then it lets chance decide. That is why you do not get the same answer twice:',
        p.math('r = random()'),
        p.math('c = count(cumsum(p_i) < r) + 1', { color: 'yellow' }),
        '[Roll again a few times. What does](gray) $T$ [do at 0.2, and what at 5?](gray)'
      ]);
      p.plane({
        box: [520, 20, 640, 400],
        names: ['i', 'p'],
        window: [0.3, 5.7, -0.13, 1.06],
        ticks: ['none', 'plain'],
        even: false,
        rows: [
          ['rect(i - 0.4, 0, 0.8, p_i)', { color: 'blue' }],
          ['rect(c - 0.4, 0, 0.8, p_c)', { color: 'yellow' }],
          ['label("sofa", (1, -0.06))', { color: 'gray' }],
          ['label("mat", (2, -0.06))', { color: 'gray' }],
          ['label("roof", (3, -0.06))', { color: 'gray' }],
          ['label("moon", (4, -0.06))', { color: 'gray' }],
          ['label("soup", (5, -0.06))', { color: 'gray' }]
        ]
      });
      const learn = p.note(0, 780, [
        '## What it learns from one word',
        'In the text it was the second one, **mat**. So this is how surprised the model is:',
        p.math('L(u) = -ln(softmax(u)_2)', { color: 'red' }),
        p.math('L(s)'),
        'And this is how to change the scores. Nothing could be simpler: what it said, minus what was right.',
        p.math('grad L(s) = softmax(s) - onehot(2, 5)'),
        p.math('q = softmax(s - grad L(s))', { color: 'green' }),
        '[Next time](gray) **mat** [is a little more likely. Do that a few billion times.](gray)'
      ]);
      p.plane({
        box: [520, 780, 640, 300],
        names: ['i', 'p'],
        window: [0.3, 5.7, -0.13, 0.68],
        ticks: ['none', 'plain'],
        even: false,
        rows: [
          ['rect(i - 0.4, 0, 0.4, softmax(s)_i)', { color: 'blue' }],
          ['rect(i, 0, 0.4, q_i)', { color: 'green' }],
          ['label("sofa", (1, -0.07))', { color: 'gray' }],
          ['label("mat", (2, -0.07))', { color: 'red' }],
          ['label("roof", (3, -0.07))', { color: 'gray' }],
          ['label("moon", (4, -0.07))', { color: 'gray' }],
          ['label("soup", (5, -0.07))', { color: 'gray' }]
        ]
      });
      p.thread(next, learn, 'where do the scores come from?');
    }
  },
  {
    id: 'network',
    title: 'A network learns',
    topic: 'Neural networks',
    about: 'Press play, and watch it find a border around the points. Then let it imitate a function.',
    face: '\\tanh\\left(W_2\\tanh\\left(W_1x+b_1\\right)+b_2\\right)',
    draw(p) {
      const learns = p.note(0, 0, [
        '# A network learns',
        'Two kinds of points, and a network that has no idea yet which is which: its weights are random.',
        '**Press play below it.** In every step each weight goes a little against its slope. It is the same way downhill as with two numbers, only that here there are 17.',
        'All of it together is one function, and you can ask it for any point:',
        p.math('N(0, 0)'),
        p.math('N(2.4, 0)'),
        '[Point at a neuron to see what that one sees. Then give it other points. The spiral needs more neurons.](gray)'
      ]);
      p.net({ box: [520, 20, 560, 350], name: 'N', layers: [2, 4, 1] });
      p.space({
        box: [520, 390, 560, 400],
        names: ['x', 'y', 'z'],
        range: { x: [-3, 3], y: [-3, 3], z: [-2, 2] },
        rows: [['N(x, y)', { color: 'purple' }]]
      });
      const g = p.math('g(x) = sin(2x) + x/3', { color: 'yellow' });
      const imitates = p.note(0, 920, [
        '## It can imitate',
        'This one gets to see a function, but only at places between $-3$ and $3$. Nobody tells it the formula:',
        g,
        p.math('M(1) - g(1)'),
        '[Let it learn, and compare. How well does it know what happens where it has never been?](gray)'
      ]);
      p.net({ box: [520, 920, 560, 300], name: 'M', layers: [1, 8, 1], learns: g });
      p.plane({
        box: [520, 1240, 560, 320],
        window: [-6.5, 6.5, -3.4, 3.4],
        even: false,
        rows: [g, ['M(x)', { color: 'blue' }]]
      });
      p.thread(learns, imitates, 'what else can it learn?');
    }
  },
  {
    id: 'attention',
    title: 'Who looks at whom?',
    topic: 'Attention, transformers',
    about: 'Questions, offers and answers: how the words of a sentence tell each other something.',
    face: '\\operatorname{softmax}\\left(\\frac{QK^{\\mathsf T}}{\\sqrt d}\\right)V',
    draw(p) {
      const words = ['green', 'tea', 'tastes', 'sweet'];
      const meaning = ['thing', 'quality', 'action', 'colour', 'taste'];
      const X = p.math('X = [0, 1, 0, 1, 0; 1, 0, 0, 0, 0; 0, 0, 1, 0, 0; 0, 1, 0, 0, 1]', { color: 'blue' });
      const W = p.math('W = softmax((Q K^T)/sqrt(3))', { color: 'orange' });
      const looks = p.note(0, 0, [
        '# Who looks at whom?',
        '“Green tea tastes sweet.” For a machine every word is a row of numbers. Here one can read what they mean:',
        X,
        'Every word asks for something, and shows what it has to offer. A thing asks for qualities. A quality asks for a thing, and so does what somebody does:',
        p.math('A = [5, 0, 0; 0, 5, 0; 0, 5, 0; 0, 0, 0; 0, 0, 0], B = [0, 1, 0; 1, 0, 0; 0, 0, 1; 0, 0, 0; 0, 0, 0]'),
        p.math('Q = X A, K = X B'),
        'Where a question fits an offer their product is large, and every row becomes shares:',
        W
      ]);
      p.cells({ box: [520, 40], rows: [X], labels: { rows: words, cols: meaning } });
      p.cells({ box: [520, 400], rows: [W], numbers: true, labels: { rows: words, cols: words } });
      const Y = p.math('Y = X + W V', { color: 'green' });
      const tells = p.note(0, 1000, [
        '## And what they say',
        'Then every word tells what it knows, here its colour and its taste,',
        p.math('C = diag((0, 0, 0, 1, 1))'),
        p.math('V = X C'),
        'and each listens to the others as much as it looks at them:',
        Y,
        'Before, **tea** was just a thing. Now it is something green and sweet.',
        '[Here somebody has thought of the numbers. In a real model they are learned, and there are many more. Change](gray) $A$[, and other words look at each other.](gray)'
      ]);
      p.cells({ box: [520, 1040], rows: [Y], numbers: true, labels: { rows: words, cols: meaning } });
      p.thread(looks, tells, 'and then?');
    }
  },
  {
    id: 'words',
    title: 'Words as arrows',
    topic: 'Word embeddings',
    about: 'King minus man plus woman. And how much room there is in many dimensions.',
    face: '\\cos\\theta=\\frac{u\\cdot v}{|u|\\,|v|}',
    draw(p) {
      const king = p.math('king = (3, 2.6)', { color: 'yellow' });
      const man = p.math('man = (2.6, 0.7)', { color: 'blue' });
      const woman = p.math('woman = (0.9, 0.9)', { color: 'red' });
      const queen = p.math('queen = (1.2, 2.9)', { color: 'purple' });
      const arrows = p.note(0, 0, [
        '# Words as arrows',
        'A machine that has read a lot has an arrow for every word, and words that mean something similar point the same way. With two numbers for each it could look like this:',
        king,
        man,
        woman,
        queen,
        'What makes a king out of a man, should make a queen out of a woman:',
        p.math('r = king - man + woman', { color: 'green' }),
        p.math('similarity(r, queen)'),
        '[1 means the same direction, 0 means that they have nothing to do with each other. Move the arrows.](gray)'
      ]);
      p.plane({
        box: [520, 20, 560, 480],
        window: [-0.35, 3.85, -0.3, 3.3],
        rows: [
          ['arrow(man, king)', { color: 'green' }],
          ['arrow(woman, r)', { color: 'green' }],
          [king, { as: 'arrow' }],
          [man, { as: 'arrow' }],
          [woman, { as: 'arrow' }],
          [queen, { as: 'arrow' }]
        ]
      });
      const room = p.note(0, 760, [
        '## Room for more',
        'But words have so many meanings. How can a machine keep them apart? Take arrows with $D$ numbers at random, and see how similar two of them are:',
        p.math('D = 3', { color: 'orange', range: [2, 300] }),
        p.math('R = normal(400, D)'),
        p.math('j = 1 -> 399'),
        p.math('c_j = similarity(row(R, j), row(R, j + 1))', { color: 'blue' }),
        p.math('std(c_j)'),
        p.math('1/sqrt(D)'),
        'The more numbers there are, the closer all of these come to 0: nearly every arrow stands at a right angle to nearly every other. There is room for an endless number of meanings.',
        '[Drag](gray) $D$ [up to 300.](gray)'
      ]);
      p.plane({
        box: [520, 760, 560, 360],
        names: ['c', 'n'],
        window: [-1.08, 1.08, -5, 64],
        even: false,
        rows: [['hist(c_j, 20)', { color: 'blue' }]]
      });
      p.thread(arrows, room, 'only two numbers?');
    }
  }
];

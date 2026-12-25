import type { Example } from './page';

/** What can be said about things nobody knows for sure. */
export const chance: readonly Example[] = [
  {
    id: 'bayes',
    title: 'What a clue is worth',
    topic: 'Bayes’ theorem',
    about: 'Cut a square into what fits a clue and what does not, and see how much more you know.',
    face: 'P(H\\mid E)=\\frac{P(H)\\,P(E\\mid H)}{P(E)}',
    draw(p) {
      const clue = p.note(0, 0, [
        '# What a clue is worth',
        'One mail in ten is spam. Six out of ten spam mails say **free**, but so does one in twenty of the others. Now there is a mail that says it. Is it spam?',
        p.math('H = 0.1', { color: 'orange', range: [0, 1] }),
        p.math('p = 0.6', { color: 'red', range: [0, 1] }),
        p.math('q = 0.05', { color: 'blue', range: [0, 1] }),
        'The square is all mails, the coloured parts say **free**. Only those are left, and the question is how much of them is red:',
        p.math('S = (H p)/(H p + (1 - H) q)', { color: 'red' }),
        '[Drag](gray) $H$[. How rare can spam be before you should no longer believe it?](gray)'
      ]);
      p.plane({
        box: [520, 20, 400, 400],
        window: [-0.05, 1.05, -0.05, 1.12],
        axes: false,
        grid: 'none',
        rows: [
          ['rect(0, 0, H, 1)', { color: 'orange', opacity: 0.5 }],
          ['rect(H, 0, 1 - H, 1)', { color: 'gray', opacity: 0.5 }],
          ['rect(0, 0, H, p)', { color: 'red' }],
          ['rect(H, 0, 1 - H, q)', { color: 'blue' }],
          ['label("spam", (H/2, 1.06))', { color: 'orange' }],
          ['label("the others", ((1 + H)/2, 1.06))', { color: 'gray' }]
        ]
      });
      p.plane({
        box: [960, 20, 400, 100],
        window: [-0.05, 1.05, -0.1, 0.18],
        axes: false,
        grid: 'none',
        rows: [
          ['rect(0, 0, S, 0.08)', { color: 'red' }],
          ['rect(S, 0, 1 - S, 0.08)', { color: 'blue' }],
          ['label("what is left", (1/2, 0.14))', { color: 'gray' }]
        ]
      });
      const next = p.note(0, 620, [
        '## One clue after the other',
        'What you believe after the first clue is where the second one starts:',
        p.math('H_0 = H'),
        p.math('H_{n+1} = (H_n p)/(H_n p + (1 - H_n) q)', { color: 'red' }),
        p.math('n = 0 -> 6'),
        'It looks simpler as odds, so many to one. Every clue only multiplies them:',
        p.math('H_3/(1 - H_3) = H/(1 - H) (p/q)^3'),
        '[A clue does not say what is true. It moves what you thought before.](gray)'
      ]);
      p.plane({
        box: [520, 640, 460, 320],
        names: ['n', 'H'],
        window: [-0.5, 6.5, -0.1, 1.15],
        even: false,
        rows: [['H_n', { color: 'red', as: 'bars' }]]
      });
      p.thread(clue, next, 'and the next mail?');
    }
  },
  {
    id: 'dice',
    title: 'Where bells come from',
    topic: 'Central limit theorem',
    about: 'Add up a few dice, and the same curve appears that is found everywhere.',
    face: '\\frac{1}{\\sigma\\sqrt{2\\pi}}\\,e^{-\\frac{(x-\\mu)^2}{2\\sigma^2}}',
    draw(p) {
      const throws = p.note(0, 0, [
        '# Where bells come from',
        'Every number on a die is as likely as the others. But with three dice there is only one way to get 18, and there are 27 ways to get 10.',
        p.math('N = 3', { range: [1, 20] }),
        p.math('m = 3000'),
        'A table with $m$ throws of $N$ dice, and what each throw adds up to:',
        p.math('D = floor(6 random(m, N)) + 1'),
        p.math('S = D ones(N)', { color: 'blue' }),
        p.math('j = 1 -> m'),
        p.math('k = N -> 6N'),
        p.math('h(k) = sum_{j=1}^m {S_j = k: 1/m, 0}', { color: 'blue' }),
        'With more dice the sums get larger and spread out. So count from the middle, in steps as wide as they spread:',
        p.math('mu = 7N/2, sigma = sqrt(35N/12)'),
        '[Start with one die, then take more. Roll again: what stays the same?](gray)'
      ]);
      p.plane({
        box: [520, 20, 720, 420],
        names: ['z', 'p'],
        window: [-4, 4, -0.04, 0.48],
        ticks: ['plain', 'none'],
        even: false,
        rows: [
          ['rect((k - 1/2 - mu)/sigma, 0, 1/sigma, sigma h(k))', { color: 'blue' }],
          ['gauss(z)', { color: 'yellow' }]
        ]
      });
      const width = p.note(0, 1000, [
        '## How far do they spread?',
        'The middle of one die is 3.5. So far away from it are its numbers, squared and on average:',
        p.math('i = 1 -> 6'),
        p.math('mean((i - 7/2)^2)'),
        'And when things know nothing of each other, these simply add up:',
        p.math('var(S)'),
        p.math('35N/12'),
        '[A hundred dice spread only ten times as far as one. That is why averages can be trusted.](gray)'
      ]);
      p.plane({
        box: [520, 1000, 460, 300],
        names: ['N', 's'],
        window: [-1.5, 21, -0.9, 8.6],
        even: false,
        rows: [
          ['sqrt(35N/12)', { color: 'yellow' }],
          ['(N, std(S))', { color: 'blue' }]
        ]
      });
      p.thread(throws, width, 'why this wide');
    }
  },
  {
    id: 'rain',
    title: 'π in the rain',
    topic: 'Monte Carlo method',
    about: 'Drops fall anywhere on a square. Counting them is enough to find π.',
    face: '4\\cdot\\frac{\\text{inside}}{\\text{all}}\\approx\\pi',
    draw(p) {
      const rain = p.note(0, 0, [
        '# π in the rain',
        'Rain falls on a square, just as much here as there. A quarter of a circle covers this much of it:',
        p.math('int_0^1 sqrt(1 - x^2) dx'),
        'So count the drops inside, take four times their share, and there it is.',
        p.math('m = 2000'),
        p.math('P = random(m, 2)'),
        p.math('j = 1 -> m'),
        p.math('I = {|row(P, j)| < 1: 1, 0}', { color: 'blue' }),
        p.math('4 mean(I)', { color: 'yellow' }),
        '[Roll again a few times. How far off is it?](gray)'
      ]);
      p.plane({
        box: [520, 20, 420, 420],
        window: [-0.06, 1.06, -0.06, 1.06],
        rows: [
          ['row(P, j) if |row(P, j)| < 1', { color: 'blue', as: 'dots' }],
          ['row(P, j) if |row(P, j)| >= 1', { color: 'gray', as: 'dots' }],
          ['arc(0, 1, 0, pi/2)', { color: 'ink' }]
        ]
      });
      const slow = p.note(0, 720, [
        '## Not in a hurry',
        'It gets better with every drop, but slowly. Most of the time it stays between these two:',
        p.math('B(x) = 1.64/sqrt(x)', { color: 'gray' }),
        'For one more digit it takes a hundred times as many drops. But it does not care how strange the shape is, or how many dimensions it has.',
        '[Rain on another shape: change what stands in](gray) $I$[.](gray)'
      ]);
      p.plane({
        box: [520, 720, 720, 340],
        names: ['x', 'p'],
        window: [-40, 2040, 2.82, 3.46],
        even: false,
        rows: [
          ['pi + B(x)', { color: 'gray', width: 1 }],
          ['pi - B(x)', { color: 'gray', width: 1 }],
          ['p = pi', { color: 'ink', width: 1 }],
          ['4 cumsum(I)/j', { color: 'yellow', as: 'line' }]
        ]
      });
      p.thread(rain, slow, 'how good is it?');
    }
  },
  {
    id: 'coin',
    title: 'Is this coin fair?',
    topic: 'Maximum likelihood',
    about: 'Try all coins at once, and see which one explains best what happened.',
    face: '\\binom{n}{k}\\,p^k(1-p)^{n-k}',
    draw(p) {
      const seen = p.note(0, 0, [
        '# Is this coin fair?',
        '14 heads in 20 throws. A fair coin with some luck, or one that is bent? Any coin could have done it, but not all of them easily:',
        p.math('n = 20', { range: [1, 200] }),
        p.math('k = 14', { range: [0, 200] }),
        p.math('L(p) = choose(n, k) p^k (1 - p)^(n - k)', { color: 'blue' }),
        'Which coin explains it best? At the top the slope is 0. A logarithm has its top at the same place, and turns the product into a sum:',
        p.math('d/dp (k ln p + (n - k) ln(1 - p)) = 0'),
        '[Take ten times as many throws and heads. What happens to the hill?](gray)'
      ]);
      p.plane({
        box: [520, 20, 640, 360],
        names: ['p', 'L'],
        window: [-0.05, 1.05, -0.02, 0.24],
        even: false,
        rows: [
          ['L(p)', { color: 'blue', as: 'fill' }],
          ['(k/n, L(k/n))', { color: 'yellow' }],
          ['segment((1/2, 0), (1/2, L(1/2)))', { color: 'gray' }]
        ]
      });
      const fair = p.note(0, 640, [
        '## If it were fair',
        'How often does a fair coin do something like this, or something even stranger?',
        p.math('i = 0 -> n'),
        p.math('sum_{i=k}^n binom(i, n, 1/2)'),
        'Once in 17 times. That can happen.',
        '**And this is how machines learn:** of everything they could believe, they choose what makes the things they have seen most likely.'
      ]);
      p.plane({
        box: [520, 640, 640, 300],
        names: ['x', 'p'],
        window: [-1, 21, -0.02, 0.2],
        even: false,
        rows: [
          ['binom(i, n, 1/2) if i < k', { color: 'gray', as: 'bars' }],
          ['binom(i, n, 1/2) if i >= k', { color: 'blue', as: 'bars' }]
        ]
      });
      p.thread(seen, fair, 'or was it luck?');
    }
  },
  {
    id: 'surprise',
    title: 'How surprised are you?',
    topic: 'Entropy, cross-entropy',
    about: 'Measure what there is to learn in questions that are answered with yes or no.',
    face: 'H(p)=-\\sum p\\log_2 p',
    draw(p) {
      const ask = p.note(0, 0, [
        '# How surprised are you?',
        'I think of a number from 1 to 16. A good question halves what is left, so it takes four of them:',
        p.math('log_2(16)'),
        'That is what the answer is worth. What is less likely is worth more questions, and what is certain is worth none:',
        p.math('s(p) = -log_2(p)', { color: 'blue' }),
        p.math('s(1/16)')
      ]);
      p.plane({
        box: [520, 20, 460, 340],
        names: ['p', 's'],
        window: [-0.15, 1.02, -0.5, 5.4],
        even: false,
        rows: [
          ['s(p)', { color: 'blue' }],
          ['(1/16, s(1/16))', { color: 'yellow' }]
        ]
      });
      const mean = p.note(0, 460, [
        '## On average',
        'A coin that nearly always shows heads is hardly worth a look. The surprises are big but rare:',
        p.math('H(p) = p s(p) + (1 - p) s(1 - p)', { color: 'green' }),
        'Now somebody expects heads with chance $q$, but in truth it is $a$:',
        p.math('a = 0.8', { range: [0.01, 0.99] }),
        p.math('C(q) = a s(q) + (1 - a) s(1 - q)', { color: 'red' }),
        'Whoever is wrong is surprised more often than necessary. Only $q = a$ is as good as it gets.',
        '[This is what a language model makes small: its surprise at the next word.](gray)'
      ]);
      p.plane({
        box: [520, 480, 640, 400],
        names: ['q', 'H'],
        window: [-0.05, 1.05, -0.2, 3],
        even: false,
        rows: [
          ['H(q)', { color: 'green' }],
          ['C(q)', { color: 'red' }],
          ['(a, H(a))', { color: 'yellow' }]
        ]
      });
      p.thread(ask, mean, 'and if it happens again and again?');
    }
  }
];

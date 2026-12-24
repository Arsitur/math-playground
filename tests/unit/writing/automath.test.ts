import { describe, expect, it } from 'vitest';
import {
  automath,
  HOLE,
  startsDefinition,
  startsSentence,
  type Part
} from '../../../src/lib/math/automath';

/** Enough of the field's typist to tell what the formulas would be. */
const latexOf = (part: Part): string =>
  'latex' in part
    ? part.latex
    : part.typed
        .replace(/\b(sum|prod|int|lim)(?![a-z])$/g, '\\$1 ')
        .replace(/(?<!\\)\b(sum|prod|int|lim)(?![a-z])/g, '\\$1')
        .replace(/oo/g, '\\infty')
        .replace(/->/g, '\\to ')
        .replace(/>=/g, '\\ge ')
        .replace(/(?<![\\a-z])pi(?![a-z])/g, '\\pi')
        .replace(/([a-zA-Z])\(([^()]*)\)/g, '$1\\left($2\\right)');

/** Types a sentence key by key and gives it back with its formulas between ⟨ and ⟩. */
function type(sentence: string, known?: string[]): string {
  const names = new Set(known);
  let text = '';
  const formulas: string[] = [];
  for (const key of sentence) {
    if (/[\s.,;:!?)]/.test(key)) {
      const found = automath(text, formulas, key, names);
      if (found) {
        const holes = (until: number) => text.slice(0, until).split(HOLE).length - 1;
        const [a, b] = [holes(found.from), holes(found.to)];
        const put = typeof found.put === 'string' ? found.put : HOLE;
        text = text.slice(0, found.from) + put + text.slice(found.to);
        const latex = typeof found.put === 'string' ? [] : [found.put.map(latexOf).join('')];
        formulas.splice(a, b - a, ...latex);
      }
    }
    if (key !== '\n') text += key;
  }
  let n = 0;
  return text.replaceAll(HOLE, () => `⟨${formulas[n++].replace(/\\(left|right)/g, '').replace(/\\cdot /g, '·')}⟩`);
}

describe('becomes math', () => {
  it.each([
    // one word
    ['am 1/2 din el', 'am ⟨1/2⟩ din el'],
    ['pi este cam 22/7.', 'pi este cam 22/7.'],
    ['1/2, 3/4 si 256/3 ', '⟨1/2⟩, ⟨3/4⟩ si ⟨256/3⟩ '],
    ['jumatate (1/2) din', 'jumatate (⟨1/2⟩) din'],
    ['this is x^2 here', 'this is ⟨x^2⟩ here'],
    ['x^2. ', '⟨x^2⟩. '],
    ['x^n, ', '⟨x^n⟩, '],
    ['termenul a_1 si a_n ', 'termenul ⟨a_1⟩ si ⟨a_n⟩ '],
    ['viteza v_max este', 'viteza ⟨v_max⟩ este'],
    ['x_n+1 vine dupa x_n ', '⟨x_n+1⟩ vine dupa ⟨x_n⟩ '],
    ['sqrt(2) nu e rational', '⟨sqrt(2)⟩ nu e rational'],
    ['cand x->0 si n->oo ', 'cand ⟨x\\to 0⟩ si ⟨n\\to \\infty⟩ '],
    ['x>=0 mereu', '⟨x\\ge 0⟩ mereu'],
    ['cercul are 2pi radiani', 'cercul are ⟨2\\pi⟩ radiani'],
    ['aria e 2pir ', 'aria e ⟨2pir⟩ '],
    ['fie f(x)=x^2 functia', 'fie ⟨f(x)=x^2⟩ functia'],
    ['f(x) este continua', '⟨f(x)⟩ este continua'],
    ["panta f'(x) creste", "panta ⟨f'(x)⟩ creste"],
    ['unde x=3 si y=4 ', 'unde ⟨x=3⟩ si ⟨y=4⟩ '],
    ['let a=b, then', 'let ⟨a=b⟩, then'],
    ['dx=0.001 e mic', '⟨dx=0.001⟩ e mic'],
    ['raportul dy/dx este', 'raportul ⟨dy/dx⟩ este'],
    ['raportul ds/dt este', 'raportul ⟨ds/dt⟩ este'],
    ['operatorul d/dx face', 'operatorul ⟨d/dx⟩ face'],
    ['fiecare dx este mic', 'fiecare ⟨dx⟩ este mic'],
    ['E=mc^2 e celebra', '⟨E=mc^2⟩ e celebra'],
    ['F=ma e mai simpla', '⟨F=ma⟩ e mai simpla'],
    ['stim ca 2+2=4 mereu', 'stim ca ⟨2+2=4⟩ mereu'],
    ['stim ca 10-5=5 mereu', 'stim ca ⟨10-5=5⟩ mereu'],
    ['pana la n-1 pasi', 'pana la ⟨n-1⟩ pasi'],
    ['probabilitatea 1-p ramane', 'probabilitatea ⟨1-p⟩ ramane'],
    ['x+1 pasi', '⟨x+1⟩ pasi'],
    ['|x| este distanta', '⟨|x|⟩ este distanta'],
    ['panta e x/2 acum', 'panta e ⟨x/2⟩ acum'],
    ['1/x scade', '⟨1/x⟩ scade'],
    ['sin(x)/x tinde', '⟨sin(x)/x⟩ tinde'],
    ['(a+b)^2 nu e', '⟨(a+b)^2⟩ nu e'],
    ['(a+b)/2 e media', '⟨(a+b)/2⟩ e media'],
    ['x(8-x) e aria', '⟨x(8-x)⟩ e aria'],
    ['P(A) e mica', '⟨P(A)⟩ e mica'],
    ['O(n) pasi', '⟨O(n)⟩ pasi'],
    ['e^(-x) scade', '⟨e^(-x)⟩ scade'],
    ['10^6 este un milion', '⟨10^6⟩ este un milion'],
    ['2^10=1024 biti', '⟨2^10=1024⟩ biti'],
    ['25 m^2 de casa', '25 ⟨m^2⟩ de casa'],
    ['theta=0 la inceput', '⟨theta=0⟩ la inceput'],
    ['pi/2 radiani', '⟨\\pi/2⟩ radiani'],
    ['p<0.05 inseamna', '⟨p<0.05⟩ inseamna'],
    ['0<x<3 mereu', '⟨0<x<3⟩ mereu'],
    ['ln(2) sau log(8) ', '⟨ln(2)⟩ sau ⟨log(8)⟩ '],
    ['A=[1,2;3,4] este', '⟨A=[1,2;3,4]⟩ este'],
    ['v=(1,2) este', '⟨v=(1,2)⟩ este'],
    ['relu(x) taie', '⟨relu(x)⟩ taie'],
    ['asa ca x=3! ', 'asa ca ⟨x=3⟩! '],
    // signs with spaces around them
    ['fie x = 3 aici', 'fie ⟨x=3⟩ aici'],
    ['fie a = 2, b = 5, ', 'fie ⟨a=2⟩, ⟨b=5⟩, '],
    ['deci 2 + 2 = 4 mereu', 'deci ⟨2+2=4⟩ mereu'],
    ['deci x + 1 = 3 aici', 'deci ⟨x+1=3⟩ aici'],
    ['iar f(x) = x^2 + 1 are', 'iar ⟨f(x)=x^2+1⟩ are'],
    ['unde x > 3 mereu', 'unde ⟨x>3⟩ mereu'],
    ['unde x >= 3 mereu', 'unde ⟨x\\ge 3⟩ mereu'],
    ['cand x -> 0 si', 'cand ⟨x\\to 0⟩ si'],
    ['cand dx -> 0 si', 'cand ⟨dx\\to 0⟩ si'],
    ['unde x = 0 -> 3 aici', 'unde ⟨x=0\\to 3⟩ aici'],
    ['1/2 + 1/3 este', '⟨1/2+1/3⟩ este'],
    ['1/2 + x este', '⟨1/2+x⟩ este'],
    ['(x = 3) este', '(⟨x=3⟩) este'],
    ['A -> B aici', '⟨A\\to B⟩ aici'],
    ['varsta >= 18 ani', 'varsta ≥ 18 ani'],
    ['rezulta => ca', 'rezulta ⇒ ca'],
    ['asta <=> aia', 'asta ⇔ aia'],
    ['merge -> acolo', 'merge → acolo'],
    ['cost != pret ', 'cost ≠ pret '],
    ['x^2 dx este o felie', '⟨x^2dx⟩ este o felie'],
    // sums in words
    ['suma de la 0 la infinit ', '⟨\\sum_{n=0}^{\\infty}⟩ '],
    ['suma de la 0 până la infinit ', '⟨\\sum_{n=0}^{\\infty}⟩ '],
    ['suma de la 0 pana la infinnit ', '⟨\\sum_{n=0}^{\\infty}⟩ '],
    ['suma de la n=1 la 10 ', '⟨\\sum_{n=1}^{10}⟩ '],
    ['suma de la 1 la 10 din n^2 ', '⟨\\sum_{n=1}^{10}n^2⟩ '],
    ['suma de la 0 la infinit din 1/k^2 ', '⟨\\sum_{k=0}^{\\infty}1/k^2⟩ '],
    ['suma din 1/n^2 de la n=1 la infinit ', '⟨\\sum_{n=1}^{\\infty}1/n^2⟩ '],
    ['suma pentru k de la 1 la n ', '⟨\\sum_{k=1}^{n}⟩ '],
    ['Suma de la 1 la 10 este', '⟨\\sum_{n=1}^{10}⟩ este'],
    ['sum from n=1 to infinity ', '⟨\\sum_{n=1}^{\\infty}⟩ '],
    ['sum from n=1 to infinity of 1/n^2 ', '⟨\\sum_{n=1}^{\\infty}1/n^2⟩ '],
    ['the sum from 1 to 10 of n ', '⟨\\sum_{n=1}^{10}n⟩ '],
    ['sum of 1/n^2 from n=1 to infinity ', '⟨\\sum_{n=1}^{\\infty}1/n^2⟩ '],
    ['sum for k from 1 to 5 ', '⟨\\sum_{k=1}^{5}⟩ '],
    ['product from k=1 to 5 of k ', '⟨\\prod_{k=1}^{5}k⟩ '],
    ['produsul de la 1 la 5 ', '⟨\\prod_{n=1}^{5}⟩ '],
    ['sum x^2 dx\n', '⟨\\sum x^2dx⟩'],
    ['suma x^2 dx\n', '⟨\\sum x^2dx⟩'],
    // integrals
    ['integral from 0 to 8 of t(8-t) dt ', '⟨\\int_{0}^{8}t(8-t)dt⟩ '],
    ['integrala de la 0 la 8 din t(8-t) dt ', '⟨\\int_{0}^{8}t(8-t)dt⟩ '],
    ['the integral of x^2 from 0 to 3 ', '⟨\\int_{0}^{3}x^2dx⟩ '],
    ['integrala din x^2 dx de la 0 la 3 ', '⟨\\int_{0}^{3}x^2dx⟩ '],
    ['integrala de la 0 la pi ', '⟨\\int_{0}^{\\pi}⟩ '],
    ['∫ de la', '∫ de la'],
    ['integral of x^2 dx from 0 to 3 ', '⟨\\int_{0}^{3}x^2dx⟩ '],
    ['integral of x^2 dx is', '⟨\\int x^2dx⟩ is'],
    ['integrala de la minus infinit la infinit ', '⟨\\int_{-\\infty}^{\\infty}⟩ '],
    // limits
    ['limit of sin(x)/x as x -> 0 ', '⟨\\lim_{x\\to 0}sin(x)/x⟩ '],
    ['limit of sin(x)/x as x->0 ', '⟨\\lim_{x\\to 0}sin(x)/x⟩ '],
    ['the limit as x approaches 0 of sin(x)/x ', '⟨\\lim_{x\\to 0}sin(x)/x⟩ '],
    ['limita din sin(x)/x cand x tinde la 0 ', '⟨\\lim_{x\\to 0}sin(x)/x⟩ '],
    ['limita când x tinde la 0 din sin(x)/x ', '⟨\\lim_{x\\to 0}sin(x)/x⟩ '],
    ['limita cand n tinde la infinit ', '⟨\\lim_{n\\to \\infty}⟩ '],
    // roots
    ['square root of 2 is', '⟨\\sqrt{2}⟩ is'],
    ['the square root of 2 is', '⟨\\sqrt{2}⟩ is'],
    ['radical din 2 este', '⟨\\sqrt{2}⟩ este'],
    ['radical din x+1 este', '⟨\\sqrt{x+1}⟩ este'],
    ['rădăcina pătrată din 2 este', '⟨\\sqrt{2}⟩ este'],
    ['cube root of 8 is', '⟨\\sqrt[3]{8}⟩ is'],
    ['radical de ordinul 3 din 8 este', '⟨\\sqrt[3]{8}⟩ este'],
    // derivatives
    ['derivative of x^2 is', '⟨d/dxx^2⟩ is'],
    ['the derivative of x^2 is', '⟨d/dxx^2⟩ is'],
    ['derivata lui x^2 este', '⟨d/dxx^2⟩ este'],
    ['derivata lui x^2+1 este', '⟨d/dx(x^2+1)⟩ este'],
    ['derivata lui f(x) este', '⟨d/dxf(x)⟩ este'],
    ['the derivative of x squared is', '⟨d/dxx^{2}⟩ is'],
    ['derivata lui x la pătrat este', '⟨d/dxx^{2}⟩ este'],
    ['derivata lui sin(t) este', '⟨d/dtsin(t)⟩ este'],
    // powers
    ['x squared is', '⟨x^{2}⟩ is'],
    ['x la pătrat este', '⟨x^{2}⟩ este'],
    ['2 la puterea 10 este', '⟨2^{10}⟩ este'],
    ['3x squared is', '⟨3x^{2}⟩ is'],
    ['dx squared is', '⟨dx^{2}⟩ is'],
    ['x cubed times', '⟨x^{3}⟩ times'],
    ['x+1 squared', '⟨x+1⟩ squared'],
    ['integral from a to b of f(x) dx ', '⟨\\int_{a}^{b}f(x)dx⟩ '],
    ['integral of x squared dx is', '⟨\\int x^{2}dx⟩ is']
  ])('%s', (sentence, written) => expect(type(sentence)).toBe(written));

  it.each([
    ['2+3=\n', '⟨2+3=⟩'],
    ['deci 12/4 = \n', 'deci ⟨12/4=⟩'],
    ['10-12=\n', '⟨10-12=⟩'],
    ['(1.5+2)*3=\n', '⟨(1.5+2)*3=⟩'],
    ['x^2=\n', '⟨x^2=⟩'],
    ['cat e 2+3=? ', 'cat e ⟨2+3=⟩? '],
    ['radical din 2 =\n', '⟨\\sqrt{2}=⟩'],
    ['suma din x^2 dx =\n', 'suma din ⟨x^2dx=⟩'],
    // the rest may be on its way
    ['2+3= ', '2+3= '],
    ['1+1=2 ', '⟨1+1=2⟩ ']
  ])('%j, which asks for the answer', (sentence, written) => expect(type(sentence)).toBe(written));

  it('takes names of the board for what they are', () => {
    expect(type('aici loss=3 este', ['loss'])).toBe('aici ⟨loss=3⟩ este');
    expect(type('aici loss=3 este')).toBe('aici loss=3 este');
  });
});

describe('stays text', () => {
  it.each([
    'and/or ', 'si/sau ', 'he/she ', 'el/ea ', 'da/nu ', 'km/h ', 'm/s ', 'w/o ', 'n/a ', 'N/A ', 'y/n ',
    'TCP/IP ', 'A/B testing ', 'I/O ', 'c/o ', 'AC/DC ', '24/7 ', '24/24 ', '10/10 ', '50/50 ', '9/11 ',
    '22/12/2026 ', '1/2/2026 ', '22/12 ', '12/25 ', '01/02 ', 'legea 5/2020 ', 'art. 3/a ', '5/kg ',
    's-a dus ', 'într-o zi ', 'intr-un ', 'n-am ', 'm-a ', 'l-am ', 'v-ati ', 'x-ray ', 'T-shirt ', 'e-mail ',
    'F-16 ', 'T-1000 ', 'covid-19 ', '2-3 zile ', '10-15 ', 'a 3-a ', 'al 2-lea ', '0722-123-456 ', 'scor 3-0 ',
    'C:/Users/Artur/x^2.txt ', '/usr/bin ', 'src/lib/math ', 'D:\\Apps\\a_1 ', 'https://a.b/x^2 ',
    'www.site.com/a=b ', 'a.b@c.com ', 'http://localhost:5182/?a=1&b=2 ', 'user_id ', 'my_file ', 'snake_case ',
    '__init__ ', 'a_b ', 'foo=bar ', 'max=10 ', 'x_train.csv ', '12:30 ', '10:30-11:00 ', '1.2.3 ', 'v1.2 ',
    '22.12.2026 ', '3,14 ', '3.14 ', '1.000.000 ', '100 ', '50% ', '18+ ', 'A+ ', 'C++ ', 'C# ', '+40722123456 ',
    '3D ', '2x mai mare ', '4K ', 'H2O ', 'CO2 ', 'mp3 ', 'x2=3 ', 'A4 ', 'F1 ', '1st ', '2nd ', 'x2 ', '10k ', '5m ',
    ':) ', '<3 ', ':-/ ', '^_^ ', '... ', '-- ', '*bold* ', '**x** ', '_it_ ', '#1 ', '@name ', '~/x ', '<b> ',
    'word(s) ', 'point(s) ', 'line(s) ', 'a(n) apple ', 's(he) ', 'copil(i) ', 'print(x) ', 'main() ', '(1/2',
    "it's ", "I'm ", "don't ", "l'a ", 'Ctrl+C ', 'ctrl+z ', 'x ', 'a ', 'pi ', 'beta ', 'alpha ', 'sin ',
    'sum of squares ', 'the sum is ', 'suma lor ', 'suma de bani ', 'suma de la inceput ', 'limita de viteza ',
    'limit of 50 ', 'integral part of ', 'integrala lui Enescu ', 'derivata lui Radu ', 'derivative of a function ',
    'the derivative of x ', 'derivata lui f ', 'the limit as x approaches a number ', 'd squared ',
    'radical din partid ', 'square root of a number ', 'the product of ', 'produsul de la magazin ',
    'un x si un y ', 'x si y ', 'a fost - a zis ', 'x - y ', '3 < 5 ', 'vitamina A + B ', 'de la 0 la 3 ',
    'from 0 to 3 ', 'a la carte ', 'nota 10 = maxim ', 'pret = 3 lei ', '5! ', 'wow!! ', 'x? ', 'ok. '
  ])('%s', (sentence) => expect(type(sentence)).toBe(sentence));

  it.each(['A/B=\n', 'href=\n', 'user_id=\n', 'and/or=\n', '==\n', '=\n', 'pag. 5=\n', 'pret =\n', '3 lei=\n'])(
    '%j, which asks nothing',
    (sentence) => expect(type(sentence)).toBe(sentence.trimEnd())
  );

  it('does not touch numbers that are still being typed', () => {
    expect(type('x=3.')).toBe('x=3.');
    expect(type('x=3.5 ')).toBe('⟨x=3.5⟩ ');
    expect(type('x=3,')).toBe('x=3,');
  });

  it('leaves a formula alone when a word follows it', () => {
    expect(type('suma de la 1 la 10 este 55 ')).toBe('⟨\\sum_{n=1}^{10}⟩ este 55 ');
    expect(type('suma de la 1 la n a numerelor ')).toBe('⟨\\sum_{n=1}^{n}⟩ a numerelor ');
    expect(type('x=3 - a fost greu ')).toBe('⟨x=3⟩ - a fost greu ');
    expect(type('x^2 si dx ')).toBe('⟨x^2⟩ si ⟨dx⟩ ');
  });
});

describe('a line that starts a definition', () => {
  it.each(['a', 'x', 'dx', 'x_0', 'x_n', 'x_{n+1}', 'f(x)', 'f(x, y)', 'v_max', 'loss', 'area', "y'", 'θ', `${HOLE} `])(
    '%s =',
    (text) => expect(startsDefinition(text)).toBe(true)
  );
  it.each(['', 'Concluzie', 'nota mea', 'x si', 'x,', '1', '2 + 2', 'de', 'https://a', 'Pret', `${HOLE} si`])(
    'not %s =',
    (text) => expect(startsDefinition(text)).toBe(false)
  );
});

describe('words in a line of math', () => {
  const known = new Set(['loss', 'area']);
  it.each([
    ['Fie', ' '], ['fie', ' '], ['Let', ' '], ['Dacă', ' '], ['daca', ' '], ['The', ' '], ['for', ' '],
    ['aria unui', ' '], ['derivata lui', ' '], ['suma tuturor', ' '], ['o functie de', ' '],
    ['mărime', ' '], ['funcție', ' '], ['într-un', ' '], ['de ce este', ' '], ['sum of squares', ' '],
    ['Exemplu', ':'], ['Concluzie', '\n'], ['Observatie', '.'], ['what is', '?'], ['x este un', ' '],
    ['cat face', '?'], ['in acest caz', ' ']
  ])('%s is a sentence', (typed, key) => {
    expect(startsSentence(typed, key, known)).toBe(true);
  });

  it.each([
    ['x', ' '], ['ab', ' '], ['abc', ' '], ['loss', ' '], ['speed', ' '], ['speed', ','], ['sum', ' '],
    ['sum x', ' '], ['sum speed', ' '], ['int speed dt', ' '], ['sin x', ' '], ['dx dy', ' '],
    ['rect', ' '], ['x in', ' '], ['loss is', ' '], ['a b c', ' '], ['lim', ' '], ['alpha beta', ' '],
    ['a mod b', ' '], ['suma viteza dt', ' '], ['int u du', ' '], ['x^2 este', ' '], ['2 pi r', ' '], ['aria unui', 'a'], ['area', '\n'], ['x', '\n'],
    ['grad', ' '], ['e', '.'], ['α β', ' '], ['', ' ']
  ])('%s is not', (typed, key) => {
    expect(startsSentence(typed, key, known)).toBe(false);
  });
});

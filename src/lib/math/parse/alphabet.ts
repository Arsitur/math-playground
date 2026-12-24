import { listsIn, type Tok } from './token';

/** Letters next to each other, and the signs around them. */
interface Run {
  names: readonly string[];
  before: Tok | undefined;
  after: Tok | undefined;
  /** For the `dx` in `x + dx`: the `x`. */
  sum?: string;
}

/** Longer ones are words that somebody has not defined yet. */
const LONGEST = 4;
/** A name with a mark, or one written as a word. */
const OTHER = '^';

/**
 * The letters among `d`, `e` and `i` that are letters like any other in a line: it goes through the
 * alphabet, as in a matrix from `a` to `i`, its determinant, or a vector `(d, e, f)`.
 */
export function alphabetIn(line: readonly Tok[], isWord: (run: string) => boolean): string {
  const all: Run[] = [];
  const rows: string[] = [];
  collect(line, all, rows);
  const runs = all.filter(
    ({ names }) => names.length === 1 || (names.length <= LONGEST && !isWord(names.join('')))
  );
  const isInRow = (row: string) => rows.some((cells) => ` ${cells} `.includes(` ${[...row].join(' ')} `));
  const letters = new Set(runs.flatMap(({ names }) => names));
  const hasAll = (names: string) => [...names].every((letter) => letters.has(letter));

  const isFree = hasAll('abcd') && !runs.some(isChange);
  // e^x and f(x) are what they always are
  const isUsual = runs.some(({ names, after }) => {
    const last = names[names.length - 1];
    return (last === 'e' && isRaised(after)) || (last === 'f' && opens(after));
  });
  const isCoefficient = isFree && (runs.some(endsInD) || isAfterC(runs));
  const isLong = isFree && hasAll('ef') && !isUsual && (isCoefficient || runs.some(hasLetterD));
  const hasD = isLong || isInRow('def') || isCoefficient;
  const hasE = isLong || isInRow('def') || rows.includes('e f');
  const hasI = (isLong && hasAll('ghi')) || isInRow('ghi');
  return (hasD ? 'd' : '') + (hasE ? 'e' : '') + (hasI ? 'i' : '');
}

/** `(…) dx`, `dy = …`, `x + dx`. */
function isChange({ names: [d, of], before, after, sum }: Run): boolean {
  if (d !== 'd' || of === undefined) return false;
  const isSide = !before && (after?.t === 'rel' || after?.t === 'to');
  return closes(before) || isSide || sum === of;
}

/** `ad`, or `d` alone. */
const endsInD = ({ names, after }: Run): boolean =>
  names[names.length - 1] === 'd' && !opens(after) && !isRaised(after);
/** Also `cdh`. */
const hasLetterD = (run: Run): boolean => {
  const at = run.names.indexOf('d');
  return endsInD(run) || (at > 0 && at < run.names.length - 1 && run.names[at + 1] !== OTHER);
};

/** In `(ax + by, cx + dy)` and `(a + bi)(c + di)` d is what a, b and c are, and `dy` no change of y. */
function isAfterC(runs: readonly Run[]): boolean {
  const pairs = runs.filter(({ names }) => names.length === 2 && names[1] !== OTHER);
  const behind = ['a', 'b', 'c'].map((letter) =>
    pairs.filter(({ names }) => names[0] === letter).map(({ names }) => names[1])
  );
  const hasAll = behind.every((letters) => letters.length > 0);
  return pairs.some(({ names: [d, of], before }) => {
    const starts = !before || isSum(before) || opens(before) || before.t === 'sep';
    return d === 'd' && starts && (hasAll || behind.some((letters) => letters.includes(of)));
  });
}

/** All runs of letters outside of labels, and which letters stand in a row: `a b c` for `(a, b, c)`. */
function collect(list: readonly Tok[], runs: Run[], rows: string[]): void {
  /** What stands between commas, for every bracket that is open. */
  const open: string[][] = [];
  let row = [''];
  const write = (what: string) => (row[row.length - 1] += what);
  let last: { name: string; end: number } | null = null;
  for (let i = 0; i < list.length; i++) {
    const tok = list[i];
    if (tok.t === 'letter') {
      const before = list[i - 1];
      const names = [tok.name];
      while (isJoined(list[i + 1])) names.push(nameOf(list[++i]));
      write(names.join(''));
      const after = list[i + 1];
      // a slope is about changes in any line
      if (tok.name === 'd' && isOver(after) && startsWithD(list.slice(i + 2))) {
        i += 2;
        while (isJoined(list[i + 1])) i++;
      } else {
        const sum = last && isSum(before) && last.end === i - names.length - 1 ? last.name : undefined;
        runs.push({ names, before, after, sum });
      }
      last = names.length === 1 ? { name: tok.name, end: i } : null;
    } else if (tok.t === 'sep') {
      row.push('');
    } else if (tok.t === 'open') {
      open.push(row);
      row = [''];
    } else if (tok.t === 'close') {
      rows.push(row.join(' '));
      row = open.pop() ?? [''];
      write('()');
    } else {
      write('.');
      if (tok.t === 'table') {
        rows.push(...tok.rows.map((cells) => cells.map(lone).join(' ')));
      }
      if (tok.t === 'frac' && startsWithD(tok.over) && startsWithD(tok.under)) continue;
      for (const inner of listsIn(tok)) collect(inner, runs, rows);
    }
  }
  rows.push(row.join(' '));
}

const lone = (list: readonly Tok[]): string =>
  list.length === 1 && list[0].t === 'letter' ? list[0].name : '.';

const isJoined = (tok: Tok | undefined): tok is Tok =>
  (tok?.t === 'letter' || tok?.t === 'accent' || tok?.t === 'word') && !tok.gap;
const nameOf = (tok: Tok): string => (tok.t === 'letter' ? tok.name : OTHER);

const isRaised = (tok: Tok | undefined): boolean => tok?.t === 'script' && tok.up;
const opens = (tok: Tok | undefined): boolean => tok?.t === 'open';
const closes = (tok: Tok | undefined): boolean => tok?.t === 'close';
const isOver = (tok: Tok | undefined): boolean => tok?.t === 'op' && tok.op === '/';
const isSum = (tok: Tok | undefined): boolean => tok?.t === 'op' && (tok.op === '+' || tok.op === '-');
const startsWithD = ([first]: readonly Tok[]): boolean => first?.t === 'letter' && first.name === 'd';

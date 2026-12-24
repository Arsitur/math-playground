// Makes the raised digits of the board's font: ⁰¹²³⁴⁵⁶⁷⁸⁹⁻, as in 10⁻⁷. Computer Modern has them only
// as a feature of TeX, and those of any other font stick out. Run once: node scripts/raised-digits.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import opentype from 'opentype.js';

const FROM = 'node_modules/@fontsource/cmu-serif/files/cmu-serif-latin-500-normal.woff';
const TO = 'src/lib/theme/fonts/raised-digits.otf';
/** As TeX does it: script style is 70 % as large, and stands this high (font units). */
const SCALE = 0.7;
const RAISE = 363;

const buffer = readFileSync(FROM);
const source = opentype.parse(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.length));
const raised = [...'0123456789−'].map((char, i) => {
  const glyph = source.charToGlyph(char);
  const path = glyph.getPath(0, 0, source.unitsPerEm);
  const out = new opentype.Path();
  // getPath turns the letter upside down, as a screen wants it
  const at = (x, y) => [Math.round(x * SCALE), Math.round(RAISE - y * SCALE)];
  for (const c of path.commands) {
    if (c.type === 'M') out.moveTo(...at(c.x, c.y));
    else if (c.type === 'L') out.lineTo(...at(c.x, c.y));
    else if (c.type === 'C') out.curveTo(...at(c.x1, c.y1), ...at(c.x2, c.y2), ...at(c.x, c.y));
    else if (c.type === 'Q') out.quadTo(...at(c.x1, c.y1), ...at(c.x, c.y));
    else out.close();
  }
  return new opentype.Glyph({
    name: `raised${i}`,
    unicode: '⁰¹²³⁴⁵⁶⁷⁸⁹⁻'.codePointAt(i),
    advanceWidth: Math.round(glyph.advanceWidth * SCALE),
    path: out
  });
});

const font = new opentype.Font({
  familyName: 'Raised Digits',
  styleName: 'Regular',
  designer: 'Made from CMU Serif by Andrey V. Panov, SIL Open Font License 1.1',
  unitsPerEm: source.unitsPerEm,
  ascender: source.ascender,
  descender: source.descender,
  glyphs: [new opentype.Glyph({ name: '.notdef', advanceWidth: 350, path: new opentype.Path() }), ...raised]
});
const made = Buffer.from(font.toArrayBuffer());
writeFileSync(TO, made);
console.log(TO, made.length, 'bytes', raised.map((g) => g.advanceWidth).join(' '));

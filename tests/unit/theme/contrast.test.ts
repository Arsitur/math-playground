import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(resolve(here, '../../../src/lib/theme/tokens.css'), 'utf8');

/** Extracts CSS custom properties declared in a theme block matching `selectorPattern`. */
function parseThemeTokens(source: string, selectorPattern: RegExp): Record<string, string> {
  const match = source.match(selectorPattern);
  if (!match || !match[1]) {
    throw new Error(`Could not find theme block matching ${selectorPattern}`);
  }
  const tokens: Record<string, string> = {};
  for (const prop of match[1].matchAll(/(--[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    tokens[prop[1]] = prop[2].toLowerCase();
  }
  return tokens;
}

/** WCAG 2.1 sRGB relative luminance for a 6-digit hex color. */
function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const channels = [0, 2, 4].map((i) => parseInt(clean.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) =>
    c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.1 contrast ratio `(L1 + 0.05) / (L2 + 0.05)`. */
function contrastRatio(fg: string, bg: string): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const themes = [
  {
    name: 'night',
    tokens: parseThemeTokens(css, /:root\[data-theme='night'\]\s*\{([^}]*)\}/)
  },
  {
    name: 'paper',
    tokens: parseThemeTokens(css, /:root\[data-theme='paper'\]\s*\{([^}]*)\}/)
  }
] as const;

describe('theme text contrast tokens (WCAG AA)', () => {
  for (const theme of themes) {
    describe(`${theme.name} theme`, () => {
      const backgrounds = ['--paper', '--surface'] as const;
      const foregrounds = ['--ink', '--muted', '--faint'] as const;

      for (const bg of backgrounds) {
        for (const fg of foregrounds) {
          it(`${fg} meets WCAG AA (>= 4.5:1) on ${bg}`, () => {
            const fgHex = theme.tokens[fg];
            const bgHex = theme.tokens[bg];
            expect(fgHex, `missing ${fg} in ${theme.name}`).toMatch(/^#[0-9a-f]{6}$/);
            expect(bgHex, `missing ${bg} in ${theme.name}`).toMatch(/^#[0-9a-f]{6}$/);
            expect(contrastRatio(fgHex, bgHex)).toBeGreaterThanOrEqual(4.5);
          });
        }

        it(`preserves hierarchy (--ink > --muted > --faint) on ${bg}`, () => {
          const bgHex = theme.tokens[bg];
          const ink = contrastRatio(theme.tokens['--ink'], bgHex);
          const muted = contrastRatio(theme.tokens['--muted'], bgHex);
          const faint = contrastRatio(theme.tokens['--faint'], bgHex);
          expect(ink).toBeGreaterThan(muted);
          expect(muted).toBeGreaterThan(faint);
        });
      }
    });
  }
});

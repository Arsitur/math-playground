import type { MathPlaygroundPlugin } from '../../src/lib/plugins/types';

/**
 * Starter plugin demonstrating:
 * - `async setup(api)` lifecycle (safe with rollback and mid-flight abort)
 * - `minAppVersion` SemVer compatibility check
 * - conditional command (`when()`)
 * - multiple interactive example boards on a custom shelf
 */
export const calculusPackPlugin: MathPlaygroundPlugin = {
  id: 'community.calculus-pack',
  name: 'Calculus Study Pack',
  version: '0.1.0',
  minAppVersion: '0.1.0-beta.1',
  description: 'Adds interactive calculus starter boards and quick study commands.',
  author: 'Community',

  async setup(api) {
    let active = true;

    // Simulate async startup work (e.g. loading bundled lookup tables or presets).
    const presets = await Promise.resolve(['Secant to tangent', 'Quadratic slope check']);
    if (!active) return;

    api.registerCommand({
      id: 'calculus-pack.formulas',
      label: 'Calculus quick formulas',
      hint: 'logs core derivative and integral reminders',
      group: 'Plugins',
      when: () => active,
      run: () => {
        console.info(
          `Calculus Study Pack (${api.version}): d/dx(x^n) = n*x^(n-1), int x^n dx = x^(n+1)/(n+1) + C`
        );
      }
    });

    api.registerCommand({
      id: 'calculus-pack.list-presets',
      label: 'List calculus pack boards',
      hint: `${presets.length} bundled interactive boards`,
      group: 'Plugins',
      run: () => {
        console.info('Calculus Study Pack boards:', presets.join(', '));
      }
    });

    api.registerExampleShelf('Community · Calculus', [
      {
        id: 'community-secant-to-tangent',
        title: 'Secant to tangent',
        topic: 'Derivatives',
        about: 'Shrink h toward 0 to watch the secant slope lock onto the tangent.',
        face: 'm = \\frac{f(a+h)-f(a)}{h}',
        draw(page) {
          const f = page.math('f(x) = x^2', { color: 'blue' });
          const a = page.math('a = 1');
          const h = page.math('h = 0.5');
          const m = page.math('m = (f(a + h) - f(a)) / h', { color: 'orange' });
          const secant = page.math('y = f(a) + m (x - a)', { color: 'orange' });
          const noteId = page.note(0, 0, ['# Secant to tangent', f, a, h, m, secant], 400);
          const plotId = page.plane({
            box: [440, 0, 440, 320],
            window: [-1, 3.5, -1, 8],
            names: ['x', 'y'],
            rows: [f, secant]
          });
          page.thread(noteId, plotId, 'slope');
        }
      },
      {
        id: 'community-quadratic-slope-check',
        title: 'Quadratic area check',
        topic: 'Integration',
        about: 'Compare the function and its definite integral side by side.',
        face: '\\int_0^2 x^2\\,dx = \\frac{8}{3}',
        draw(page) {
          const f = page.math('f(x) = x^2', { color: 'teal' });
          const integral = page.math('int_0^2 x^2 dx', { color: 'green' });
          const noteId = page.note(0, 0, ['# Area under $x^2$', f, integral], 360);
          const plotId = page.plane({
            box: [400, 0, 440, 300],
            window: [-0.5, 2.5, -0.5, 4.5],
            names: ['x', 'y'],
            rows: [f]
          });
          page.thread(noteId, plotId, 'area');
        }
      }
    ]);

    api.onDispose(() => {
      active = false;
    });
  }
};

export default calculusPackPlugin;

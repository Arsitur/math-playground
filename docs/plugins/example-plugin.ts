import type { MathPlaygroundPlugin } from '../../src/lib/plugins/types';

/**
 * Minimal reference plugin showing all four PluginAPI helpers:
 * - `/` command palette entry
 * - custom `Ctrl+V` paste importer
 * - custom shelf on the Examples page
 * - `onDispose` cleanup hook
 */
export const physicsStarterPlugin: MathPlaygroundPlugin = {
  id: 'community.physics-starter',
  name: 'Physics Starter Pack',
  version: '0.1.0',
  description: 'Adds a sample physics example shelf, paste matcher, and quick info command.',
  author: 'Community',

  setup(api) {
    api.registerCommand({
      id: 'physics.info',
      label: 'Physics starter info',
      hint: 'example plugin command',
      group: 'Plugins',
      run: () => {
        console.info(`Physics Starter Pack running on Math Playground ${api.version}`);
      }
    });

    api.registerPasteImporter({
      id: 'physics.vector-csv',
      priority: 60,
      match: (text) => /^vec:\s*-?\d/.test(text.trim()),
      async import(text) {
        console.info('Detected custom vector paste:', text.trim());
        return false; // return true once handled on the board
      }
    });

    api.registerExampleShelf('Community · Physics', [
      {
        id: 'community-free-fall',
        title: 'Free fall',
        topic: 'Kinematics',
        about: 'Change gravity or starting height and watch the arc follow.',
        face: 'y(t) = y_0 - \\frac{1}{2}gt^2',
        draw(page) {
          const y = page.math('y(t) = y_0 - 0.5 g t^2', { color: 'blue' });
          page.note(0, 0, ['# Free fall', page.math('g = 9.81'), page.math('y_0 = 20'), y]);
          page.plane({
            box: [480, 0, 420, 300],
            window: [0, 3, -5, 25],
            names: ['t', 'y'],
            rows: [y]
          });
        }
      }
    ]);

    api.onDispose(() => {
      console.info('Physics Starter Pack disposed.');
    });
  }
};

export default physicsStarterPlugin;

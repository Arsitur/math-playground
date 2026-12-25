import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

/** Whatever runs the app also reads woff2, and nobody needs maps of the code without a connection. */
const LEFT_OUT = /\.(woff|ttf|map)$/;
const PAGE = 'index.html';

/**
 * Writes `sw.js` next to the finished page: the worker that keeps a copy of the app. It has to
 * know every file by its name, and those are only known in the end.
 */
export function offline(): Plugin {
  let publicDir = '';
  return {
    name: 'offline',
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      ({ publicDir } = config);
    },
    generateBundle(_, bundle) {
      const files = new Map<string, string | Uint8Array>();
      for (const name of readdirSync(publicDir)) files.set(name, readFileSync(join(publicDir, name)));
      for (const [name, file] of Object.entries(bundle)) {
        files.set(name, file.type === 'chunk' ? file.code : file.source);
      }
      const names = [...files.keys()].filter((name) => !LEFT_OUT.test(name)).sort();
      if (!names.includes(PAGE)) this.error('The page is missing from what is kept offline.');
      const hash = createHash('sha256');
      for (const name of names) hash.update(name).update(files.get(name)!);
      // the page is asked for as the folder it is in, because some servers send on whoever asks by name
      const addresses = names.map((name) => (name === PAGE ? './' : name));
      const source = readFileSync(new URL('worker.js', import.meta.url), 'utf8')
        .replace("'%VERSION%'", () => JSON.stringify(hash.digest('hex').slice(0, 12)))
        .replace("['%FILES%']", () => JSON.stringify(addresses));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    }
  };
}

import { hostname } from 'node:os';
import type { Plugin, PreviewServer, ViteDevServer } from 'vite';

/**
 * Boards belong to the address they were made at. For a tablet that should not be a number, which
 * the router may give to somebody else tomorrow, so this shows the name of the computer as well.
 */
export function stableAddress(): Plugin {
  const extend = (server: ViteDevServer | PreviewServer) => {
    const print = server.printUrls;
    server.printUrls = () => {
      print.call(server);
      const [numbers] = server.resolvedUrls?.network ?? [];
      if (!numbers) return;
      const url = new URL(numbers);
      url.hostname = `${hostname().replace(/\.local$/i, '')}.local`;
      server.config.logger.info(`  ➜  Tablet:  ${url.href}`);
    };
  };
  return { name: 'stable-address', configureServer: extend, configurePreviewServer: extend };
}

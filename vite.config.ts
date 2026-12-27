import { readFileSync } from 'node:fs';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';
import { stableAddress } from './scripts/address.ts';
import { offline } from './scripts/offline/plugin.ts';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

const MERMAID_DEPS =
  /[\\/]node_modules[\\/](?:mermaid|@mermaid-js|cytoscape|dagre|dagre-d3-es|d3|elkjs|khroma|stylis|lodash-es|chevrotain|langium|cose-base|layout-base|roughjs)(?:[\\/]|$)/;

/** The same for both, because the browser keeps boards apart by the address of the page. */
const address = {
  port: 5180,
  strictPort: true,
  // the names of computers at home, and in a network of one's own made with Tailscale
  allowedHosts: ['.local', '.ts.net']
};

export default defineConfig({
  plugins: [svelte(), offline(), stableAddress()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version)
  },
  // so that the finished page works in any folder of any server
  base: './',
  server: address,
  preview: address,
  build: {
    target: 'es2022',
    // it comes from this very computer, or from the copy in the browser
    chunkSizeWarningLimit: 2500,
    rolldownOptions: {
      checks: { bundlerTimings: false },
      output: {
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            {
              name: 'three',
              test: /[\\/]node_modules[\\/]three[\\/]/,
              priority: 30
            },
            {
              name: 'qrcode',
              test: /[\\/]node_modules[\\/]qrcode[\\/]/,
              priority: 30
            },
            {
              name: 'examples',
              test: /[\\/]src[\\/]lib[\\/]examples[\\/](?:start|calculus|algebra|waves|chance|learning)(?:[\\/]|$|\.)/,
              priority: 25
            },
            {
              name: 'mermaid',
              test: MERMAID_DEPS,
              priority: 20
            },
            {
              name: 'pdfjs',
              test: /[\\/]node_modules[\\/](?:pdfjs-dist|fflate)[\\/]/,
              priority: 25
            }
          ]
        }
      }
    }
  }
});

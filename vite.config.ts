import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';
import { stableAddress } from './scripts/address.ts';
import { offline } from './scripts/offline/plugin.ts';

/** The same for both, because the browser keeps boards apart by the address of the page. */
const address = {
  port: 5180,
  strictPort: true,
  // the names of computers at home, and in a network of one's own made with Tailscale
  allowedHosts: ['.local', '.ts.net']
};

export default defineConfig({
  plugins: [svelte(), offline(), stableAddress()],
  // so that the finished page works in any folder of any server
  base: './',
  server: address,
  preview: address,
  build: {
    target: 'es2022',
    // it comes from this very computer, or from the copy in the browser
    chunkSizeWarningLimit: 4000,
    rolldownOptions: { checks: { bundlerTimings: false } }
  }
});

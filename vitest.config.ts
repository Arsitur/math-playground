import { readFileSync } from 'node:fs';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string;
};

export default defineConfig({
  // so that modules with runes can be used in tests
  plugins: [svelte()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version)
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    // some try hundreds of made up lines, which takes a while when the computer is busy
    testTimeout: 30_000,
    // The board stops what takes too long, by the clock. So tests must not take the processor away
    // from each other, and one for every core is the fastest anyway.
    maxWorkers: '50%'
  }
});

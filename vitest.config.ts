import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // so that modules with runes can be used in tests
  plugins: [svelte()],
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' }
});

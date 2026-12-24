import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';
import { prefabBundle } from './src/main/projects/prefab-bundle';

export default defineConfig({
  // For tests of the Vue interface that new projects start with.
  plugins: [vue(), prefabBundle()],
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs'],
    environment: 'node',
  },
});

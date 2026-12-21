import { defineConfig } from 'electron-vite';
import { prefabBundle } from './src/main/projects/prefab-bundle';

export default defineConfig({
  main: { plugins: [prefabBundle()] },
  preload: {},
  renderer: {
    build: {
      // PlayCanvas is large; it is one library, so a single chunk is expected.
      chunkSizeWarningLimit: 4096,
    },
  },
});

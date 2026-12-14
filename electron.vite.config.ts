import { defineConfig } from 'electron-vite';

export default defineConfig({
  main: {},
  preload: {},
  renderer: {
    build: {
      // PlayCanvas is large; it is one library, so a single chunk is expected.
      chunkSizeWarningLimit: 4096,
    },
  },
});

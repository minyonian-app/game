import { defineConfig } from 'vite';

// base './' supaya hasil build bisa dipasang di GitHub Pages (sub-path) tanpa ubah apa-apa.
export default defineConfig({
  base: './',
  build: { target: 'es2020', chunkSizeWarningLimit: 900 },
});

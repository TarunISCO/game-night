import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/poker-server': {
        target: 'http://127.0.0.1:2567',
        ws: true,
        rewrite: (path) => path.replace(/^\/poker-server/, ''),
      },
    },
  },
  // The lazy-loaded 3D table chunk (three.js) is ~1 MB minified.
  build: { chunkSizeWarningLimit: 1100 },
});

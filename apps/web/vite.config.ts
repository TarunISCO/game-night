import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
  // The 3D prototype chunk (three.js) is ~1 MB minified; it is lazy-loaded per route.
  build: { chunkSizeWarningLimit: 1100 },
});

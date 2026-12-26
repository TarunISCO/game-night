import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@game-night/engine-core/server': fileURLToPath(
        new URL('../../packages/engine-core/src/server.ts', import.meta.url),
      ),
      '@game-night/game-poker': fileURLToPath(
        new URL('../../packages/game-poker/src/index.ts', import.meta.url),
      ),
    },
  },
});

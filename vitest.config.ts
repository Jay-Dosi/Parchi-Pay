import { defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@parchi/core': resolve(__dirname, 'packages/core/src/index.ts'),
    },
  },
  test: {
    include: [
      'packages/core/test/**/*.test.ts',
      'apps/server/test/**/*.test.ts',
    ],
    environment: 'node',
    testTimeout: 15000,
  },
});

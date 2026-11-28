import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 30000,
    env: {
      SESSION_SECRET: 'vitest-test-session-secret-key-32-chars-long',
    },
  },
});

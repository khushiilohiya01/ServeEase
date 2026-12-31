import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: './test/globalSetup.js',
    fileParallelism: false, // test files share one database, so they take turns
  },
});

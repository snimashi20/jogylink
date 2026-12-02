import { defineConfig } from 'vitest/config';

// Each test file starts an in-process PGlite database and runs every migration
// in beforeAll. On a 2-core CI runner, with turbo running the other packages'
// tests at the same time, that can take longer than Vitest's 10 s default.
export default defineConfig({
  test: {
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});

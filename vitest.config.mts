import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Extension-layer units run against a minimal stand-in; the real API is covered by integration tests.
    alias: { vscode: fileURLToPath(new URL('./test/unit/mocks/vscode.ts', import.meta.url)) },
  },
  test: {
    include: ['test/unit/**/*.test.ts'],
    globalSetup: ['test/unit/setup/global-setup.ts'],
    environment: 'node',
    testTimeout: 20000,
  },
});

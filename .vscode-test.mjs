// @vscode/test-cli configuration (integration tests run inside a real VS Code instance).
//  - integration: the small sample project (test/fixtures/sample-project);
//  - requests: the acceptance demo scenario (§13.3) on psf/requests, cloned into .cache/requests
//    by the unit tests' global setup (skipped when the clone is missing).
import { defineConfig } from '@vscode/test-cli';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const common = {
  version: process.env.VSCODE_TEST_VERSION ?? 'stable',
  // Restricted mode would disable the extension (untrustedWorkspaces.supported = false).
  // A fresh user data dir per run: no IR cache, draft or saved positions from earlier runs.
  launchArgs: ['--disable-workspace-trust', '--disable-extensions', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'pm-vscode-'))}`],
  mocha: { ui: 'tdd', timeout: 60000, color: true },
};

const configs = [
  { ...common, label: 'integration', files: 'out/test/integration/**/*.test.js', workspaceFolder: './test/fixtures/sample-project' },
  { ...common, label: 'native', files: 'out/test/integration-native/**/*.test.js', workspaceFolder: './test/fixtures/native-project' },
];
if (existsSync('./.cache/requests/src/requests/sessions.py')) {
  configs.push({ ...common, label: 'requests', files: 'out/test/integration-requests/**/*.test.js', workspaceFolder: './.cache/requests' });
}

export default defineConfig(configs);

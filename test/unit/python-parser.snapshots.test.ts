// §11.2 — parser fixtures: every `test/fixtures/python/<case>/` is analysed as a project and the
// resulting ProjectIR is compared with `expected.ir.json` (update with `npx vitest run -u`).
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { projectIRToJson } from '../../src/core/ir/serialize';
import { loadProject } from './helpers/python';

const FIXTURES = join(__dirname, '../fixtures/python');
const cases = readdirSync(FIXTURES).filter((n) => statSync(join(FIXTURES, n)).isDirectory()).sort();

describe('python parser fixtures (§11.2)', () => {
  it('has all fixtures listed in §11.2', () => {
    expect(cases.length).toBeGreaterThanOrEqual(41);
  });

  for (const name of cases) {
    it(name, async () => {
      const { index } = await loadProject(join(FIXTURES, name));
      const { version: _version, ...json } = projectIRToJson(index.ir);
      await expect(`${JSON.stringify(json, null, 2)}\n`).toMatchFileSnapshot(join(FIXTURES, name, 'expected.ir.json'));
    });
  }
});

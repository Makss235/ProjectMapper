// FR-A1.3 — Python defaults: file globs, default exclusions and test file patterns.

export const PYTHON_FILE_GLOBS: readonly string[] = ['**/*.py'];

/** Default value of `projectMapper.exclude`. */
export const PYTHON_DEFAULT_EXCLUDE: readonly string[] = [
  '**/.venv/**', '**/venv/**', '**/env/**', '**/.env/**', '**/site-packages/**', '**/node_modules/**',
  '**/__pycache__/**', '**/build/**', '**/dist/**', '**/.tox/**', '**/.nox/**', '**/.git/**',
  '**/.mypy_cache/**', '**/.pytest_cache/**', '**/*.pyi',
];

/** Test files, hidden when `projectMapper.includeTests = false` (the default, ASM-05). */
export const PYTHON_TEST_GLOBS: readonly string[] = [
  '**/tests/**', '**/test/**', '**/test_*.py', '**/*_test.py', '**/conftest.py',
];

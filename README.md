# Project Mapper

Interactive UML diagrams for Python, C and C++ projects in VS Code.

- **Code → Diagram.** The project is parsed with tree-sitter into an intermediate model (IR); the
  Panel shows an interactive class diagram with the levels *project → module → class*. The diagram
  is updated when files are saved and shows the implementation status of every method
  (implemented / stub / abstract) and the progress of classes, modules and packages.
- **Diagram → Code (Python).** Design classes on the diagram: changes are collected in a *draft* and, after
  confirmation in Refactor Preview, only the headers (classes, methods, fields, bases) are inserted
  into the code with a stub body (`# TODO: Not implemented` + `pass`).
- **C and C++.** Source and header files can share a workspace with Python files. Native diagrams
  show functions, classes, structs, unions and enums, with members, project-local includes,
  C++ inheritance and relationships inferred from declared types.

Screenshots: `docs/SCREENSHOTS.md` in the repository.

## Features

| Area | What you get |
|---|---|
| Analysis | Classes, interfaces (ABC / Protocol with only abstract methods), methods, functions, fields (class level, `self.x`), properties, nested classes; docstrings or comments as descriptions; inferred field types; inheritance, realization, association (with multiplicity), dependency and import relations; relative imports, re-exports through `__init__.py`, `import *`, `TYPE_CHECKING`, `try/except ImportError`; syntax errors in a declaration keep the last good version of the file |
| Tree views | **Modules** (package → module → class → members, status colours, progress, tests hidden by default) and **Diagrams** (custom diagrams) in the *Project Mapper* container; **Draft** in the *Diagram Changes* container |
| Panel | Project, module and class levels; breadcrumbs, history (`Alt+←` / `Alt+→`), level/zoom slider, semantic zoom with the wheel, search (`Ctrl+F`), inspector, mini map, legend; positions are kept between updates |
| Navigation | Diagram → code (double click), code → diagram (`Ctrl+Alt+M`), find element (`Ctrl+Alt+P`), open the selected tree items as a temporary diagram |
| Editing | Add classes, methods, fields, bases; delete, rename (through the rename provider, e.g. Pylance), change signatures of stubs and field types; validation; undo / redo; conflicts with the code are detected; apply through Refactor Preview and revert the last apply |
| Custom diagrams | Any set of classes, stored in `.diagrams/` (versioned with the project) |
| Notes | Markdown notes for any element, stored in `.diagrams/notes/`; notes without an element can be re-bound |
| Git | `A` / `M` marks relative to HEAD; compare two revisions side by side |
| Export | Mermaid (clipboard, `.md`, `.mmd`), SVG, PNG |

Languages of the interface: English, Russian.

## Commands

| Command | Default keys |
|---|---|
| Project Mapper: Open Project Map | |
| Show on Diagram | `Ctrl+Alt+M` (`Cmd+Alt+M`), editor context menu |
| Find Element… | `Ctrl+Alt+P` (`Cmd+Alt+P`) |
| Re-analyze Project, Show / Hide Tests, Select Project Folder…, Show IR (JSON) | |
| Export Diagram to Mermaid… / SVG… / PNG… | |
| New Diagram…, Apply Draft, Discard All Changes, Revert Last Apply | |
| Compare Revisions… | |

Inside the Panel: `C` class, `M` method, `F` field, `I` inheritance, `Delete`, `F2` rename,
`Ctrl+Z` / `Ctrl+Y` undo / redo of the draft, `Enter` open the selected node, `Backspace` level up,
`0` fit, `+` / `-` zoom, `Esc` clear the selection / leave edit mode.

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `projectMapper.sourceRoots` | `[]` | Folders module names are computed from. Empty: `sourceRoots` of `.diagrams/manifest.json`, else `src` if it contains a package, else the workspace root |
| `projectMapper.exclude` | `.venv`, `venv`, `env`, `site-packages`, `node_modules`, `__pycache__`, `build`, `dist`, `.tox`, `.nox`, `.git`, caches, `*.pyi` | Excluded files (in addition to `files.exclude`) |
| `projectMapper.includeTests` | `false` | Analyse `tests/`, `test/`, `test_*.py`, `*_test.py`, `conftest.py` |
| `projectMapper.showDunderMethods` | `false` | Show `__x__` methods (`__init__` is always shown) |
| `projectMapper.showExternalBases` | `false` | Separate nodes for base classes outside the project |
| `projectMapper.showDependencies` | `false` | Dependency edges on module diagrams |
| `projectMapper.semanticZoom` | `true` | Change the level when zooming with the wheel / pinch |
| `projectMapper.stubColor` | `orange` | Colour of stubs (`orange` or `red`) |
| `projectMapper.codegen.stubBody` | `pass` | Last line of generated bodies: `pass`, `raise` (`raise NotImplementedError`), `ellipsis` (`...`) |
| `projectMapper.codegen.saveAfterApply` | `true` | Save files after applying the draft |
| `projectMapper.export.lightTheme` | `true` | Fixed light palette for SVG / PNG |
| `projectMapper.git.showStatus` | `true` | `A` / `M` marks relative to HEAD |

## Where data is stored

- `.diagrams/` in the project (only created when you add a custom diagram or a note):
  `manifest.json`, `diagrams/<id>.json`, `notes/<module>.json` — deterministic JSON (sorted keys),
  validated with JSON schemas.
- Workspace storage of VS Code (outside the project): IR cache, the draft, saved node positions,
  the snapshot of the last apply, IR of git revisions.

## Performance

Measured with `test/harness/measure.ts` (Node 22, Linux):

| Project | Analysed files | Elements | Full analysis | Save → IR update | Cache restore | Heap |
|---|---|---|---|---|---|---|
| psf/requests 2.32.3 | 21 | 379 | 0.16 s | 23 ms | 6 ms | 8 MB |
| pallets/flask 3.1.0 | 35 | 601 | 0.24 s | 50 ms | 9 ms | 9 MB |
| django 5.1 (tests excluded) | 875 | 15 984 | 2.8 s | 155 ms | 0.17 s | 80 MB |

Opening `django.db.models.lookups` (45 classes, 143 nodes with neighbours) incl. the ELK layout
takes ≈ 0.37 s in the webview.

## Limitations

- Python (3.x syntax up to 3.12), C and C++; UML class diagrams only (other diagram types are shown as
  “soon”). Analysis is static: code is never executed.
- C and C++ diagrams are read-only. Native resolution uses declarations and workspace includes
  without running a compiler, expanding macros or applying compilation database flags.
- One workspace folder is analysed at a time (*Select Project Folder…* switches it).
- Identity of elements is the FQN: a rename or a move is shown as a removal plus an addition.
- Renaming code elements needs a rename provider for Python (e.g. Pylance); signatures can only be
  changed for stubs; instance fields (`self.x`) cannot be deleted or retyped from the diagram.
- Modules with many subclasses in other modules lay out as one very wide row (every neighbour is
  shown as an external node); use the class level or a custom diagram for such hierarchies.
- VS Code desktop only (including Remote SSH / WSL / Containers); the extension is disabled in
  Restricted Mode.

## Development

Requirements: Node.js ≥ 22.13, VS Code ≥ 1.90, Python 3 (codegen tests run `py_compile`), git.

```sh
npm install
npm run build        # dist/extension.js, dist/webview/*, dist/wasm/*
npm run watch        # incremental build
npm run lint         # ESLint, incl. layer rules (ARCH-01)
npm run typecheck
npm run check:l10n   # all user-visible strings are localized (NFR-11)
npm run test:unit    # Vitest
npm run test:integration   # @vscode/test-cli (downloads VS Code)
npm run package      # project-mapper.vsix
npm run check:vsix   # the .vsix contains working tree-sitter wasm files
npm run check:mermaid      # Mermaid output of the tests renders with mermaid-cli
```

On Windows, if PowerShell says that running scripts is disabled, call `npm.cmd` instead of `npm`
(e.g. `npm.cmd run build`) or allow local scripts once:
`Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

Press <kbd>F5</kbd> ("Run Extension") to build and start an Extension Development Host with
`test/fixtures/sample-project` (the build task runs `node esbuild.mjs` directly, without npm). Open
another project there with *File → Open Folder…*.

To install the extension into your VS Code: `npm.cmd run package`, then
`code --install-extension project-mapper.vsix` (or *Extensions → … → Install from VSIX…*).

Unit tests copy the tree-sitter wasm files into `.cache/wasm` and clone `psf/requests` into
`.cache/requests` for the acceptance tests (skipped offline; `PM_NO_REQUESTS=1` disables the
clone). Parser fixtures live in `test/fixtures/python/<case>/` (`expected.ir.json`), code generation
fixtures in `test/fixtures/codegen/<case>/` (`before.py`, `ops.json`, `after.py`), diagram models in
`test/fixtures/models/`. After an intended change of the output, regenerate them with
`npx vitest run -u` and review the diff.

`node scripts/harness.mjs [projectDir]` builds `out/harness/index.html`: the webview with a fake
extension that runs the real core over the IR of a project — useful for checking the Panel in a
browser (open `?lang=ru` for Russian, `?compare` for the compare mode).

The `publisher` field (`projectmapper`) is a placeholder until publishing is decided (ТЗ OQ-02).

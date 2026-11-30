# Changelog

## 0.1.0

First MVP release.

- Stage 0: extension skeleton — two Activity Bar containers, Panel handshake, localization (en, ru), CI.
- Stage 1: code analysis — tree-sitter Python parser (elements, parameters, fields, properties, docstrings and
  comments, inferred types, implementation status, hashes), name resolution (relative imports, re-exports, `*`,
  `TYPE_CHECKING`) and relations, `ProjectIndex` with incremental updates and syntax-error tolerance, background
  indexing with progress, save/watcher updates, IR cache, `.diagrams` manifest reading with schema validation,
  commands `showIR`, `reindex`, `selectRoot`.
- Stage 2: Modules and Diagrams tree views, search index and Find Element, Go to Code.
- Stage 3: the Panel — package / module / class levels, nodes, edges with ELK layout, navigation,
  history, search, inspector, legend, level slider, context menus.
- Stage 4: live diagram — updates without moving nodes, saved positions, placement of new nodes,
  semantic zoom, Show on Diagram, Panel restore, temporary diagrams from the tree selection.
- Stage 5: export to Mermaid, SVG and PNG.
- Stage 6: editing — draft, validation, overlay on the diagram, code generation through Refactor
  Preview, revert, rename through the rename provider, conflicts, Changes view, custom diagrams.
- Stage 7: notes in `.diagrams/notes`, Markdown with sanitizing, notes without an element.
- Stage 8: git — statuses relative to HEAD, IR of revisions, comparison of two revisions side by side.
- Stage 9: performance (incremental IR diff, time-sliced parsing), accessibility, documentation.

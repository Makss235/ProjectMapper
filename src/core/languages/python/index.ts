// PythonAdapter — LanguageAdapter for Python (§5.4): parsing, resolution, validation, codegen.
import type { Parser } from 'web-tree-sitter';
import type { Draft, DraftOp, ValidationResult } from '../../../shared/draft';
import type { IRRelation, Param, ProjectIR } from '../../../shared/ir';
import { paramsSource } from '../../../shared/params-text';
import { englishLocalizer, type Localizer } from '../../l10n';
import type {
  CodegenOptions, FileIR, FileTextProvider, LanguageAdapter, ParseContext, ResolveResult, ResolvesExternalBases, TextEditPlan,
} from '../adapter';
import { PythonCodegen } from './codegen';
import { PYTHON_FILE_GLOBS } from './defaults';
import { PythonFileParser } from './parser';
import { resolveProject } from './resolver';
import { validateOp } from './validate';
import { createPythonParser } from './tree-sitter';

export class PythonAdapter implements LanguageAdapter, ResolvesExternalBases {
  readonly id = 'python' as const;
  readonly fileGlobs: string[] = [...PYTHON_FILE_GLOBS];
  private parser: Parser | undefined;

  constructor(private readonly l10n: Localizer = englishLocalizer) {}

  async init(wasmDir: string): Promise<void> {
    this.parser ??= await createPythonParser(wasmDir);
  }

  parseFile(path: string, text: string, ctx: ParseContext): FileIR {
    if (!this.parser) throw new Error('PythonAdapter.init() must be awaited before parseFile()');
    return new PythonFileParser(this.parser, path, text, ctx, this.l10n).parse();
  }

  resolve(files: ReadonlyMap<string, FileIR>, _ctx: ParseContext): IRRelation[] {
    return resolveProject(files).relations;
  }

  resolveWithDetails(files: ReadonlyMap<string, FileIR>, _ctx: ParseContext): ResolveResult {
    return resolveProject(files);
  }

  validate(op: DraftOp, ir: ProjectIR, draft: Draft): ValidationResult {
    return validateOp(op, ir, draft, { l10n: this.l10n, paramsParse: (params) => this.paramsParse(params) });
  }

  /** FR-C1.3 invalidParams: `def _(<params>): pass` must parse without errors. */
  paramsParse(params: readonly Param[]): boolean {
    if (!this.parser) throw new Error('PythonAdapter.init() must be awaited first');
    const tree = this.parser.parse(`def _(${paramsSource(params)}): pass\n`);
    try {
      return !!tree && !tree.rootNode.hasError;
    } finally {
      tree?.delete();
    }
  }

  generate(ops: DraftOp[], ir: ProjectIR, files: FileTextProvider, opts: CodegenOptions): Promise<TextEditPlan> {
    if (!this.parser) return Promise.reject(new Error('PythonAdapter.init() must be awaited first'));
    return new PythonCodegen(this.parser).generate(ops, ir, files, opts);
  }

  dispose(): void {
    this.parser?.delete();
    this.parser = undefined;
  }
}

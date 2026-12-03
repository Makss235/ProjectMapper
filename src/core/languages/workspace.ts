import type { Draft, DraftOp, ValidationResult } from '../../shared/draft';
import type { IRRelation, ProjectIR } from '../../shared/ir';
import { englishLocalizer, type Localizer } from '../l10n';
import type { CodegenOptions, FileIR, FileTextProvider, LanguageAdapter, ParseContext, ResolveResult, TextEditPlan } from './adapter';
import { SOURCE_GLOB, sourceLanguage } from './files';
import { CAdapter, CppAdapter } from './native';
import { resolveNative } from './native/resolver';
import { PythonAdapter } from './python';

/** Dispatches by file within one workspace and keeps all diagrams on the same project index. */
export class WorkspaceAdapter implements LanguageAdapter {
  readonly id = 'mixed';
  readonly fileGlobs = [SOURCE_GLOB];
  private readonly python: PythonAdapter;
  private readonly c: CAdapter;
  private readonly cpp: CppAdapter;

  constructor(l10n: Localizer = englishLocalizer) {
    this.python = new PythonAdapter(l10n);
    this.c = new CAdapter(l10n);
    this.cpp = new CppAdapter(l10n);
  }

  async init(wasmDir: string): Promise<void> {
    await Promise.all([this.python.init(wasmDir), this.c.init(wasmDir), this.cpp.init(wasmDir)]);
  }

  parseFile(path: string, text: string, ctx: ParseContext): FileIR {
    switch (sourceLanguage(path)) {
      case 'python': return this.python.parseFile(path, text, ctx);
      case 'c': return this.c.parseFile(path, text, ctx);
      case 'cpp': return this.cpp.parseFile(path, text, ctx);
      case 'header': {
        const c = this.c.parseFile(path, text, ctx);
        if (c.diagnostics.length === 0) return c;
        const cpp = this.cpp.parseFile(path, text, ctx);
        if (cpp.parseOk !== c.parseOk) return cpp.parseOk ? cpp : c;
        return cpp.diagnostics.length < c.diagnostics.length ? cpp : c;
      }
      default: throw new Error(`Unsupported source file: ${path}`);
    }
  }

  resolve(files: ReadonlyMap<string, FileIR>, ctx: ParseContext): IRRelation[] {
    return this.resolveWithDetails(files, ctx).relations;
  }

  resolveWithDetails(files: ReadonlyMap<string, FileIR>, ctx: ParseContext): ResolveResult {
    const pythonFiles = new Map([...files].filter(([, f]) => !f.native));
    const nativeFiles = new Map([...files].filter(([, f]) => f.native));
    const python = this.python.resolveWithDetails(pythonFiles, ctx);
    const native = resolveNative(nativeFiles, ctx);
    return {
      relations: [...python.relations, ...native.relations],
      externalBases: new Map([...python.externalBases, ...native.externalBases]),
      implementations: native.implementations,
    };
  }

  private canEdit(op: DraftOp, ir: ProjectIR): boolean {
    if (ir.language === 'python') return true;
    if (ir.language !== 'mixed' || ![...ir.elements.values()].some((el) => sourceLanguage(el.location.file) === 'python')) return false;
    const targets = 'target' in op ? [op.target] : 'owner' in op ? [op.owner]
      : 'cls' in op ? [op.cls, op.base] : 'module' in op ? [op.module, ...op.bases] : [];
    return targets.every((id) => {
      const el = ir.elements.get(id);
      return !el || sourceLanguage(el.location.file) === 'python';
    });
  }

  validate(op: DraftOp, ir: ProjectIR, draft: Draft): ValidationResult {
    return this.canEdit(op, ir) ? this.python.validate(op, ir, draft) : this.c.validate();
  }

  async generate(ops: DraftOp[], ir: ProjectIR, files: FileTextProvider, opts: CodegenOptions): Promise<TextEditPlan> {
    if (ops.some((op) => !this.canEdit(op, ir))) return this.c.generate();
    return this.python.generate(ops, ir, files, opts);
  }

  dispose(): void {
    this.python.dispose();
    this.c.dispose();
    this.cpp.dispose();
  }
}

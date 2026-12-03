// §5.4 — Language adapter contract (parser + resolver + validator + code generator).
// The interfaces below are copied from the ТЗ verbatim; auxiliary types (ImportBinding, RawRef,
// RawTypeRef, ResolveResult, ResolvesExternalBases) are not defined by the ТЗ and are specified here.
import type { Draft, DraftOp, ValidationResult } from '../../shared/draft';
import type { Diagnostic, FQN, IRElement, IRRelation, ProjectIR, Range, SourceLanguage } from '../../shared/ir';

export interface ParseContext {
  sourceRoots: string[];       // относительные пути
  moduleFqnOf(path: string): FQN | undefined;
}
export interface FileIR {
  path: string;
  moduleFqn: FQN;
  elements: IRElement[];       // включая сам модуль
  imports: ImportBinding[];    // для resolver
  rawBases: Map<FQN, RawRef[]>;           // класс → неразрешённые имена баз
  rawTypeRefs: Map<FQN, RawTypeRef[]>;    // поле/метод → имена типов
  parseOk: boolean;            // false, если ошибка задела объявления (FR-A1.8)
  diagnostics: Diagnostic[];
  native?: NativeFile;
}

export interface NativeFile {
  language: 'c' | 'cpp';
  includes: Array<{ path: string; quoted: boolean }>;
  scopes: Record<FQN, string>;
  aliases: Record<string, string>;
  definitions: Array<{ name: string; signature: string; bodyHash: string }>;
}
export interface TextEdit { file: string; range: Range; newText: string; label: string; opId: string }
export interface FileCreate { file: string; contents: string; label: string; opId: string }
export interface TextEditPlan { edits: TextEdit[]; creates: FileCreate[] }
export interface FileTextProvider { getText(file: string): Promise<string>; eol(file: string): '\n' | '\r\n' }

export interface LanguageAdapter {
  readonly id: SourceLanguage | 'mixed';
  readonly fileGlobs: string[];
  init(wasmDir: string): Promise<void>;
  parseFile(path: string, text: string, ctx: ParseContext): FileIR;
  resolve(files: ReadonlyMap<string, FileIR>, ctx: ParseContext): IRRelation[];
  validate(op: DraftOp, ir: ProjectIR, draft: Draft): ValidationResult;
  generate(ops: DraftOp[], ir: ProjectIR, files: FileTextProvider, opts: CodegenOptions): Promise<TextEditPlan>;
}
export interface CodegenOptions { stubBody: 'pass' | 'raise' | 'ellipsis' }

// ── Auxiliary types ─────────────────────────────────────────────────────────

/**
 * A name binding in a module namespace, in source order. Produced by the parser for the resolver
 * (FR-A1.4 "таблица имён модуля = локальные классы/функции/присваивания верхнего уровня + импорты").
 * Bindings inside module-level `if`/`try`/`with` (incl. `if TYPE_CHECKING:`) are included.
 */
export type ImportBinding =
  | {
      /** `import a.b` → local `a`, bindsTopLevel = true (refers to module `a`, `a.b.X` resolves by parts);
       *  `import a.b as c` → local `c`, bindsTopLevel = false (refers to module `a.b`). */
      kind: 'import';
      module: string;          // dotted module path as written: "a.b"
      local: string;
      bindsTopLevel: boolean;
      range: Range;
    }
  | {
      /** `from a.b import X as Y` → module "a.b", level 0, name "X", local "Y".
       *  `from .x import Y` → module "x", level 1; `from .. import z` → module "", level 2, name "z". */
      kind: 'from';
      module: string;
      level: number;           // number of leading dots, 0 = absolute
      name: string;
      local: string;
      range: Range;
    }
  | {
      /** `from a import *` (resolved via `__all__` of the target or its public names). */
      kind: 'star';
      module: string;
      level: number;
      range: Range;
    }
  | {
      /** Module-level name bound by an assignment (`X = ...`, `X: T = ...`); shadows earlier bindings. */
      kind: 'assign';
      local: string;
      range: Range;
    }
  | {
      /** Literal `__all__ = [...]` / `(...)` of string literals. */
      kind: 'all';
      names: string[];
      range: Range;
    };

/** Unresolved class reference written in code (a base class in `superclasses`). */
export interface RawRef {
  /** Dotted name without subscript / call: `Base`, `abc.ABC`, `Generic` (from `Generic[T]`). */
  name: string;
  /** Source text as written (e.g. `Base[int]`); goes to `externalBases` if unresolved. */
  text: string;
  range: Range;
}

/** Class candidate extracted from a type annotation (FR-A1.4 association / dependency). */
export interface RawTypeRef {
  role: 'field' | 'param' | 'return';
  /** Dotted name of the referenced class, wrappers (Optional, list, dict, …) already unwrapped;
   *  string annotations ("X") are parsed the same way. */
  name: string;
  /** From wrappers: Optional[X] / X | None / Union[X, None] → '0..1'; collections → '*'; plain X → '1'. */
  multiplicity: '0..1' | '1' | '*';
  /** Whole annotation text as written. */
  text: string;
  /** role = 'param': parameter name. */
  param?: string;
}

/** Extended resolution result (auxiliary to `LanguageAdapter.resolve`). */
export interface ResolveResult {
  relations: IRRelation[];
  /** class FQN → texts of bases that did not resolve to project classes (FR-A1.4 `externalBases`),
   *  excluding `object`, `ABC`, `Protocol`, `Generic[...]`. */
  externalBases: Map<FQN, string[]>;
  implementations?: Map<FQN, string>;
}

/** Optional adapter capability used by ProjectIndex to fill `IRElement.externalBases`. */
export interface ResolvesExternalBases {
  resolveWithDetails(files: ReadonlyMap<string, FileIR>, ctx: ParseContext): ResolveResult;
}

export function hasResolveWithDetails(a: object): a is ResolvesExternalBases {
  return typeof (a as Partial<ResolvesExternalBases>).resolveWithDetails === 'function';
}

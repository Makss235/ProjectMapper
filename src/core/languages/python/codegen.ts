// FR-C2.1–C2.4 — code generation as a text-edit plan. Only point inserts / replaces / deletes at
// positions from a fresh parse of the current text; files are never regenerated (NFR-08).
// `rename` is executed by the extension through the rename provider (FR-C2.1) and skipped here.
import type { Node, Parser } from 'web-tree-sitter';
import type { DraftOp } from '../../../shared/draft';
import type { FQN, IRElement, Param, ProjectIR, Range } from '../../../shared/ir';
import { paramsSource } from '../../../shared/params-text';
import { draftElements, join, opFile } from '../../draft/ops';
import type { CodegenOptions, FileCreate, FileIR, FileTextProvider, TextEdit, TextEditPlan } from '../adapter';
import { createParseContext } from './modules';
import { PythonFileParser } from './parser';
import { englishLocalizer } from '../../l10n';
import { effectiveStatements } from './status';
import { typeRefsOf } from './types';

type AddClass = Extract<DraftOp, { op: 'addClass' }>;
type AddMethod = Extract<DraftOp, { op: 'addMethod' }>;
type AddField = Extract<DraftOp, { op: 'addField' }>;
type AddBase = Extract<DraftOp, { op: 'addBase' }>;

const DEFAULT_UNIT = '    ';

export function stubLastLine(opts: CodegenOptions): string {
  return opts.stubBody === 'raise' ? 'raise NotImplementedError' : opts.stubBody === 'ellipsis' ? '...' : 'pass';
}

function docLiteral(text: string): string {
  const escaped = text.replace(/\\/g, '\\\\').replace(/"""/g, '\\"\\"\\"');
  return `"""${escaped}"""`;
}

/** Applies text edits (ranges in the original text) — used by tests and by the revert check. */
export function applyTextEdits(text: string, edits: ReadonlyArray<Pick<TextEdit, 'range' | 'newText'>>): string {
  const lineStarts = [0];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\r' && text[i + 1] === '\n') { lineStarts.push(i + 2); i++; }
    else if (text[i] === '\n' || text[i] === '\r') lineStarts.push(i + 1);
  }
  const offset = (line: number, col: number): number => (line >= lineStarts.length ? text.length : Math.min(text.length, lineStarts[line] + col));
  const indexed = edits.map((e, i) => ({ e, i, s: offset(e.range.startLine, e.range.startCol), t: offset(e.range.endLine, e.range.endCol) }));
  // Apply from the end; equal positions keep their order (inserted in reverse).
  indexed.sort((a, b) => b.s - a.s || b.i - a.i);
  let out = text;
  for (const { e, s, t } of indexed) out = out.slice(0, s) + e.newText + out.slice(t);
  return out;
}

interface FileCtx {
  file: string;
  text: string;
  lines: string[];
  eol: string;
  root: Node;
  fileIR: FileIR;
  edits: TextEdit[];
  deleteRanges: Array<[number, number]>; // deleted line ranges (inclusive)
}

function pos(line: number, col: number): Range {
  return { startLine: line, startCol: col, endLine: line, endCol: col };
}

function lineIndent(line: string): string {
  return /^[ \t]*/.exec(line)?.[0] ?? '';
}

export class PythonCodegen {
  constructor(private readonly parser: Parser) {}

  async generate(ops: readonly DraftOp[], ir: ProjectIR, files: FileTextProvider, opts: CodegenOptions): Promise<TextEditPlan> {
    const plan: TextEditPlan = { edits: [], creates: [] };
    const draftEls = draftElements(ops);
    const isDraft = (fqn: FQN): boolean => draftEls.has(fqn);
    // Members / bases of classes added in this draft are generated with the class.
    const absorbed = new Set<string>();
    for (const op of ops) {
      if ((op.op === 'addMethod' || op.op === 'addField') && isDraft(op.owner) && draftEls.get(op.owner)?.op === 'addClass') absorbed.add(op.id);
      if (op.op === 'addBase' && isDraft(op.cls) && draftEls.get(op.cls)?.op === 'addClass') absorbed.add(op.id);
      if (op.op === 'addClass' && draftEls.get(op.module)?.op === 'addModule') absorbed.add(op.id);
    }
    const ctxByFile = new Map<string, FileCtx>();
    const ctxFor = async (file: string): Promise<FileCtx> => {
      let c = ctxByFile.get(file);
      if (c) return c;
      const text = await files.getText(file);
      const tree = this.parser.parse(text);
      if (!tree) throw new Error(`cannot parse ${file}`);
      const fileIR = new PythonFileParser(this.parser, file, text, createParseContext(ir.sourceRoots), englishLocalizer).parse();
      c = { file, text, lines: text.split(/\r\n|\n|\r/), eol: files.eol(file), root: tree.rootNode, fileIR, edits: [], deleteRanges: [] };
      ctxByFile.set(file, c);
      return c;
    };

    const membersOf = (owner: FQN): Array<AddMethod | AddField> => ops.filter((o): o is AddMethod | AddField => (o.op === 'addMethod' || o.op === 'addField') && o.owner === owner);
    const basesOf = (cls: AddClass): FQN[] => [...cls.bases, ...ops.filter((o): o is AddBase => o.op === 'addBase' && o.cls === join(cls.module, cls.name)).map((o) => o.base)];

    // New modules.
    for (const op of ops) {
      if (op.op !== 'addModule') continue;
      const moduleFqn = join(op.package, op.name);
      const path = opFile(ir, ops, op);
      const classes = ops.filter((o): o is AddClass => o.op === 'addClass' && o.module === moduleFqn);
      const eol = '\n';
      const imports = new Set<string>();
      const parts = classes.map((cls) => this.classText(cls, membersOf(join(cls.module, cls.name)), basesOf(cls).map((b) => this.baseRefForNewModule(b, moduleFqn, ir, draftEls, imports)), '', DEFAULT_UNIT, eol, opts, moduleFqn, ir, draftEls, null));
      const header = imports.size > 0 ? `${[...imports].join(eol)}${eol}${eol}${eol}` : '';
      const create: FileCreate = { file: path, contents: parts.length > 0 ? `${header}${parts.join(`${eol}${eol}${eol}`)}${eol}` : '', label: op.id, opId: op.id };
      plan.creates.push(create);
    }

    // Grouped work per existing class: added members.
    const classMembers = new Map<FQN, Array<AddMethod | AddField>>();
    for (const op of ops) {
      if (absorbed.has(op.id)) continue;
      if ((op.op === 'addMethod' || op.op === 'addField') && !isDraft(op.owner)) {
        const list = classMembers.get(op.owner) ?? [];
        list.push(op);
        classMembers.set(op.owner, list);
      }
    }

    // Deletions first: they define ranges other insertions must avoid.
    for (const op of ops) {
      if (op.op !== 'delete' || isDraft(op.target)) continue;
      const el = ir.elements.get(op.target);
      if (!el) continue;
      const c = await ctxFor(el.location.file);
      this.genDelete(c, op.target, op.id, classMembers.has(el.parent ?? ''));
    }

    for (const op of ops) {
      if (absorbed.has(op.id)) continue;
      switch (op.op) {
        case 'addClass': {
          if (isDraft(op.module)) break;
          const mod = ir.elements.get(op.module);
          if (!mod) break;
          const c = await ctxFor(mod.location.file);
          this.genAddClass(c, op, membersOf(join(op.module, op.name)), basesOf(op), opts, ir, draftEls);
          break;
        }
        case 'addBase': {
          if (isDraft(op.cls)) break;
          const el = ir.elements.get(op.cls);
          if (!el) break;
          const c = await ctxFor(el.location.file);
          this.genAddBase(c, op, ir, draftEls);
          break;
        }
        case 'removeBase': {
          const el = ir.elements.get(op.cls);
          if (!el) break;
          const c = await ctxFor(el.location.file);
          this.genRemoveBase(c, op.cls, op.base, op.id, ir);
          break;
        }
        case 'changeSignature': {
          const el = ir.elements.get(op.target);
          if (!el || isDraft(op.target)) break;
          const c = await ctxFor(el.location.file);
          this.genChangeSignature(c, el, op.params, op.returns, op.id, ir, draftEls);
          break;
        }
        case 'changeFieldType': {
          const el = ir.elements.get(op.target);
          if (!el || isDraft(op.target)) break;
          const c = await ctxFor(el.location.file);
          this.genChangeFieldType(c, el, op.type, op.id);
          break;
        }
        default:
          break;
      }
    }
    for (const [owner, members] of classMembers) {
      const el = ir.elements.get(owner);
      if (!el) continue;
      const c = await ctxFor(el.location.file);
      this.genAddMembers(c, el, members, opts, ir, draftEls);
    }
    for (const c of ctxByFile.values()) plan.edits.push(...c.edits);
    return plan;
  }

  // ── helpers ──────────────────────────────────────────────────────────────

  private nodeAt(c: FileCtx, range: Range, type: string): Node | undefined {
    let n: Node | null = c.root.descendantForPosition({ row: range.startLine, column: range.startCol });
    while (n && n.type !== type) n = n.parent;
    return n ?? undefined;
  }

  private classNode(c: FileCtx, el: IRElement): Node | undefined {
    const fileEl = c.fileIR.elements.find((e) => e.id === el.id);
    return fileEl ? this.nodeAt(c, fileEl.location.nameRange, 'class_definition') : undefined;
  }

  private fileElement(c: FileCtx, fqn: FQN): IRElement | undefined {
    return c.fileIR.elements.find((e) => e.id === fqn);
  }

  private isDeletedLine(c: FileCtx, line: number): boolean {
    return c.deleteRanges.some(([a, b]) => line >= a && line <= b);
  }

  /** Indentation unit of class bodies in the file (first class), else 4 spaces. */
  private fileUnit(c: FileCtx): string {
    for (const n of c.root.descendantsOfType('class_definition')) {
      if (!n) continue;
      const first = effectiveStatements(n.childForFieldName('body'))[0] ?? n.childForFieldName('body')?.namedChildren[0];
      if (!first) continue;
      const classIndent = lineIndent(c.lines[n.startPosition.row]);
      const bodyIndent = lineIndent(c.lines[first.startPosition.row]);
      if (bodyIndent.length > classIndent.length) return bodyIndent.slice(classIndent.length);
    }
    return DEFAULT_UNIT;
  }

  /** Annotation text; types of project classes from other modules are written in quotes (FR-C2.3). */
  private annotation(type: string, moduleFqn: FQN, ir: ProjectIR, draftEls: ReadonlyMap<FQN, DraftOp>, fileIR: FileIR | null): string {
    if (/^["']/.test(type.trim())) return type;
    const bound = new Set<string>();
    if (fileIR) {
      for (const b of fileIR.imports) if ('local' in b) bound.add(b.local);
      for (const e of fileIR.elements) if (e.parent === fileIR.moduleFqn) bound.add(e.name);
    }
    for (const [fqn, op] of draftEls) if (op.op === 'addClass' && op.module === moduleFqn) bound.add(fqn.slice(fqn.lastIndexOf('.') + 1));
    const classNames = new Map<string, FQN[]>();
    const addName = (fqn: FQN, name: string): void => {
      classNames.set(name, [...(classNames.get(name) ?? []), fqn]);
    };
    for (const el of ir.elements.values()) if (el.kind === 'class' || el.kind === 'interface') addName(el.id, el.name);
    for (const [fqn, op] of draftEls) if (op.op === 'addClass') addName(fqn, op.name);
    const foreign = typeRefsOf(type).some((r) => {
      const head = r.name.split('.')[0];
      if (bound.has(head)) return false;
      const fqns = classNames.get(r.name.slice(r.name.lastIndexOf('.') + 1)) ?? [];
      return fqns.some((f) => !f.startsWith(`${moduleFqn}.`));
    });
    return foreign ? `"${type.replace(/"/g, "'")}"` : type;
  }

  private methodText(op: AddMethod, indent: string, unit: string, eol: string, opts: CodegenOptions, moduleFqn: FQN, ir: ProjectIR, draftEls: ReadonlyMap<FQN, DraftOp>, fileIR: FileIR | null): string {
    const lines: string[] = [];
    if (op.kind === 'static') lines.push(`${indent}@staticmethod`);
    if (op.kind === 'class') lines.push(`${indent}@classmethod`);
    const params = op.params.map((p) => (p.type !== undefined ? { ...p, type: this.annotation(p.type, moduleFqn, ir, draftEls, fileIR) } : p));
    const first = op.kind === 'static' ? [] : [op.kind === 'class' ? 'cls' : 'self'];
    const list = [...first, paramsSource(params)].filter((s) => s !== '').join(', ');
    const ret = op.returns ? ` -> ${this.annotation(op.returns, moduleFqn, ir, draftEls, fileIR)}` : '';
    lines.push(`${indent}${op.async ? 'async ' : ''}def ${op.name}(${list})${ret}:`);
    if (op.description) lines.push(`${indent}${unit}${docLiteral(op.description)}`);
    lines.push(`${indent}${unit}# TODO: Not implemented`);
    lines.push(`${indent}${unit}${stubLastLine(opts)}`);
    return lines.join(eol);
  }

  private fieldText(op: AddField, indent: string, moduleFqn: FQN, ir: ProjectIR, draftEls: ReadonlyMap<FQN, DraftOp>, fileIR: FileIR | null): string {
    return op.type ? `${indent}${op.name}: ${this.annotation(op.type, moduleFqn, ir, draftEls, fileIR)}` : `${indent}${op.name} = None`;
  }

  /** Members block: fields, blank line, methods separated by blank lines. */
  private membersText(members: ReadonlyArray<AddMethod | AddField>, indent: string, unit: string, eol: string, opts: CodegenOptions, moduleFqn: FQN, ir: ProjectIR, draftEls: ReadonlyMap<FQN, DraftOp>, fileIR: FileIR | null): { fields: string; methods: string } {
    const fields = members.filter((m): m is AddField => m.op === 'addField').map((f) => this.fieldText(f, indent, moduleFqn, ir, draftEls, fileIR));
    const methods = members.filter((m): m is AddMethod => m.op === 'addMethod').map((m) => this.methodText(m, indent, unit, eol, opts, moduleFqn, ir, draftEls, fileIR));
    return { fields: fields.join(eol), methods: methods.join(`${eol}${eol}`) };
  }

  private classText(op: AddClass, members: ReadonlyArray<AddMethod | AddField>, bases: string[], indent: string, unit: string, eol: string, opts: CodegenOptions, moduleFqn: FQN, ir: ProjectIR, draftEls: ReadonlyMap<FQN, DraftOp>, fileIR: FileIR | null): string {
    const head = `${indent}class ${op.name}${bases.length > 0 ? `(${bases.join(', ')})` : ''}:`;
    const inner = indent + unit;
    const blocks: string[] = [];
    if (op.description) blocks.push(`${inner}${docLiteral(op.description)}`);
    const { fields, methods } = this.membersText(members, inner, unit, eol, opts, moduleFqn, ir, draftEls, fileIR);
    if (fields) blocks.push(fields);
    if (methods) blocks.push(methods);
    if (blocks.length === 0) blocks.push(`${inner}pass`);
    return [head, blocks.join(`${eol}${eol}`)].join(eol);
  }

  // ── addClass ─────────────────────────────────────────────────────────────

  private genAddClass(c: FileCtx, op: AddClass, members: ReadonlyArray<AddMethod | AddField>, bases: FQN[], opts: CodegenOptions, ir: ProjectIR, draftEls: ReadonlyMap<FQN, DraftOp>): void {
    const baseRefs = bases.map((b) => this.baseRef(c, b, op.module, ir, draftEls, op.id));
    const text = this.classText(op, members, baseRefs, '', this.fileUnit(c), c.eol, opts, op.module, ir, draftEls, c.fileIR);
    const mainGuard = [...c.root.namedChildren].reverse().find((n) => n?.type === 'if_statement' && /^__name__\s*==\s*["']__main__["']$/.test(n.childForFieldName('condition')?.text.trim() ?? ''));
    if (mainGuard) {
      c.edits.push({ file: c.file, range: pos(mainGuard.startPosition.row, 0), newText: `${text}${c.eol}${c.eol}${c.eol}`, label: op.id, opId: op.id });
      return;
    }
    c.edits.push({ file: c.file, range: this.eofPosition(c), newText: this.eofPrefix(c, 2) + text + c.eol, label: op.id, opId: op.id });
  }

  private eofPosition(c: FileCtx): Range {
    const last = c.lines.length - 1;
    return pos(last, c.lines[last].length);
  }

  /** Line breaks so that the text appended at EOF is preceded by `blank` empty lines. */
  private eofPrefix(c: FileCtx, blank: number): string {
    if (c.text.trim() === '') return '';
    let trailing = 0;
    for (let i = c.lines.length - 2; i >= 0 && c.lines[i].trim() === ''; i--) trailing++;
    const endsWithEol = c.lines[c.lines.length - 1] === '';
    const breaks = (endsWithEol ? 0 : 1) + Math.max(0, blank - trailing);
    return c.eol.repeat(breaks);
  }

  // ── addMethod / addField ─────────────────────────────────────────────────

  private genAddMembers(c: FileCtx, owner: IRElement, members: ReadonlyArray<AddMethod | AddField>, opts: CodegenOptions, ir: ProjectIR, draftEls: ReadonlyMap<FQN, DraftOp>): void {
    const cls = this.classNode(c, owner);
    const body = cls?.childForFieldName('body');
    if (!cls || !body) return;
    const moduleFqn = c.fileIR.moduleFqn;
    const classIndent = lineIndent(c.lines[cls.startPosition.row]);
    const all = body.namedChildren.filter((n): n is Node => n !== null && n.type !== 'comment');
    const alive = all.filter((n) => !this.isDeletedLine(c, n.startPosition.row));
    const firstStmt = all[0];
    const sameLineBody = firstStmt !== undefined && firstStmt.startPosition.row === cls.startPosition.row;
    const bodyIndent = firstStmt && !sameLineBody ? lineIndent(c.lines[firstStmt.startPosition.row]) : classIndent + this.fileUnit(c);
    const unit = bodyIndent.slice(classIndent.length) || DEFAULT_UNIT;
    const { fields, methods } = this.membersText(members, bodyIndent, unit, c.eol, opts, moduleFqn, ir, draftEls, c.fileIR);
    const opId = members[0].id;
    const label = members.map((m) => m.id).join(',');
    const eff = effectiveStatements(body).filter((n) => !this.isDeletedLine(c, n.startPosition.row));
    const docNode = all.length > 0 && !effectiveStatements(body).includes(all[0]) ? all[0] : undefined;
    const trivial = eff.length === 1 && (eff[0].type === 'pass_statement' || (eff[0].type === 'expression_statement' && eff[0].namedChildren[0]?.type === 'ellipsis'));

    if (sameLineBody) {
      // `class A: pass` → replace the one-line body with an indented block.
      const blocks = [fields, methods].filter(Boolean).join(`${c.eol}${c.eol}`);
      const colon = cls.children.find((n) => n?.type === ':');
      if (!colon) return;
      c.edits.push({ file: c.file, range: { startLine: colon.endPosition.row, startCol: colon.endPosition.column, endLine: body.endPosition.row, endCol: body.endPosition.column }, newText: `${c.eol}${blocks}`, label, opId });
      return;
    }
    if (trivial) {
      const stmt = eff[0];
      const blocks = [fields, methods].filter(Boolean).join(`${c.eol}${c.eol}`).slice(bodyIndent.length);
      c.edits.push({ file: c.file, range: { startLine: stmt.startPosition.row, startCol: stmt.startPosition.column, endLine: stmt.endPosition.row, endCol: stmt.endPosition.column }, newText: blocks, label, opId });
      return;
    }
    const lineEnd = (n: Node): Range => pos(n.endPosition.row, c.lines[n.endPosition.row].length);
    const inserts: Array<{ range: Range; text: string }> = [];
    if (fields) {
      // After the docstring and the last class-level field before the first method.
      const firstDef = alive.findIndex((n) => n.type === 'function_definition' || n.type === 'decorated_definition' || n.type === 'class_definition');
      const before = firstDef < 0 ? alive : alive.slice(0, firstDef);
      const lastField = [...before].reverse().find((n) => n.type === 'expression_statement' && n !== docNode);
      const anchor = lastField ?? docNode;
      if (anchor) inserts.push({ range: lineEnd(anchor), text: `${c.eol}${fields}` });
      else {
        const first = alive[0] ?? all[0];
        inserts.push({ range: pos(first.startPosition.row, 0), text: `${fields}${c.eol}${c.eol}` });
      }
    }
    if (methods) {
      const last = alive[alive.length - 1];
      if (last) inserts.push({ range: lineEnd(last), text: `${c.eol}${c.eol}${methods}` });
      else inserts.push({ range: pos(body.startPosition.row, 0), text: `${methods}${c.eol}` });
    }
    for (const ins of inserts) c.edits.push({ file: c.file, range: ins.range, newText: ins.text, label, opId });
  }

  // ── bases and imports (FR-C2.4) ──────────────────────────────────────────

  private baseRefForNewModule(base: FQN, moduleFqn: FQN, ir: ProjectIR, draftEls: ReadonlyMap<FQN, DraftOp>, imports: Set<string>): string {
    const baseModule = this.moduleOfClass(base, ir, draftEls);
    const name = base.slice(base.lastIndexOf('.') + 1);
    if (baseModule === moduleFqn || baseModule === undefined) return name;
    imports.add(`from ${baseModule} import ${name}`);
    return name;
  }

  private moduleOfClass(cls: FQN, ir: ProjectIR, draftEls: ReadonlyMap<FQN, DraftOp>): FQN | undefined {
    for (let cur: FQN = cls; cur.includes('.');) {
      cur = cur.slice(0, cur.lastIndexOf('.'));
      const k = ir.elements.get(cur)?.kind ?? (draftEls.get(cur)?.op === 'addModule' ? 'module' : draftEls.get(cur)?.op === 'addClass' ? 'class' : undefined);
      if (k === 'module' || k === 'package') return cur;
    }
    return undefined;
  }

  /** Text of a base class reference in a file; inserts the needed import (FR-C2.4). */
  private baseRef(c: FileCtx, base: FQN, moduleFqn: FQN, ir: ProjectIR, draftEls: ReadonlyMap<FQN, DraftOp>, opId: string): string {
    const baseModule = this.moduleOfClass(base, ir, draftEls);
    const name = base.slice(base.lastIndexOf('.') + 1);
    if (baseModule === undefined || baseModule === moduleFqn) return base.slice((baseModule ?? '').length + (baseModule ? 1 : 0));
    const bindings = c.fileIR.imports;
    const boundTo = (local: string): 'same' | 'other' | 'none' => {
      let result: 'same' | 'other' | 'none' = 'none';
      for (const b of bindings) {
        if (b.kind === 'from' && b.local === local) result = this.absModule(c, b.module, b.level) === baseModule && b.name === name ? 'same' : 'other';
        else if ((b.kind === 'import' || b.kind === 'assign') && b.local === local) result = 'other';
      }
      if (c.fileIR.elements.some((e) => e.parent === c.fileIR.moduleFqn && e.name === local)) result = 'other';
      return result;
    };
    const state = boundTo(name);
    if (state === 'same') return name;
    if (state === 'none') {
      this.insertImport(c, `from ${baseModule} import ${name}`, opId);
      return name;
    }
    const hasModuleImport = bindings.some((b) => b.kind === 'import' && !b.bindsTopLevel ? false : b.kind === 'import' && b.module === baseModule);
    if (!hasModuleImport) this.insertImport(c, `import ${baseModule}`, opId);
    return `${baseModule}.${name}`;
  }

  private absModule(c: FileCtx, module: string, level: number): string {
    if (level === 0) return module;
    const isPkg = c.file.endsWith('__init__.py');
    let base = isPkg ? c.fileIR.moduleFqn : c.fileIR.moduleFqn.slice(0, Math.max(0, c.fileIR.moduleFqn.lastIndexOf('.')));
    for (let i = 1; i < level; i++) base = base.slice(0, Math.max(0, base.lastIndexOf('.')));
    return module === '' ? base : base === '' ? module : `${base}.${module}`;
  }

  private insertImport(c: FileCtx, line: string, opId: string): void {
    if (c.edits.some((e) => e.newText.includes(line))) return;
    const top = c.root.namedChildren.filter((n): n is Node => n !== null);
    const imports = top.filter((n) => n.type === 'import_statement' || n.type === 'import_from_statement' || n.type === 'future_import_statement');
    const last = imports[imports.length - 1];
    if (last) {
      c.edits.push({ file: c.file, range: pos(last.endPosition.row, c.lines[last.endPosition.row].length), newText: `${c.eol}${line}`, label: opId, opId });
      return;
    }
    const doc = top[0]?.type === 'expression_statement' && top[0].namedChildren[0]?.type === 'string' ? top[0] : undefined;
    if (doc) {
      c.edits.push({ file: c.file, range: pos(doc.endPosition.row, c.lines[doc.endPosition.row].length), newText: `${c.eol}${c.eol}${line}`, label: opId, opId });
      return;
    }
    c.edits.push({ file: c.file, range: pos(0, 0), newText: `${line}${c.eol}${c.text.trim() === '' ? '' : c.eol}`, label: opId, opId });
  }

  private genAddBase(c: FileCtx, op: AddBase, ir: ProjectIR, draftEls: ReadonlyMap<FQN, DraftOp>): void {
    const el = this.fileElement(c, op.cls);
    if (!el) return;
    const cls = this.nodeAt(c, el.location.nameRange, 'class_definition');
    const nameNode = cls?.childForFieldName('name');
    if (!cls || !nameNode) return;
    const ref = this.baseRef(c, op.base, c.fileIR.moduleFqn, ir, draftEls, op.id);
    const args = cls.childForFieldName('superclasses');
    const edit = (range: Range, text: string): void => {
      c.edits.push({ file: c.file, range, newText: text, label: op.id, opId: op.id });
    };
    if (!args) {
      edit(pos(nameNode.endPosition.row, nameNode.endPosition.column), `(${ref})`);
      return;
    }
    const items = args.namedChildren.filter((n): n is Node => n !== null && n.type !== 'comment');
    const positional = items.filter((n) => n.type !== 'keyword_argument' && n.type !== 'dictionary_splat');
    const lastPositional = positional[positional.length - 1];
    if (lastPositional) edit(pos(lastPositional.endPosition.row, lastPositional.endPosition.column), `, ${ref}`);
    else if (items.length > 0) edit(pos(args.startPosition.row, args.startPosition.column + 1), `${ref}, `);
    else edit(pos(args.startPosition.row, args.startPosition.column + 1), ref);
  }

  private genRemoveBase(c: FileCtx, clsFqn: FQN, base: FQN, opId: string, ir: ProjectIR): void {
    const el = this.fileElement(c, clsFqn);
    if (!el) return;
    const cls = this.nodeAt(c, el.location.nameRange, 'class_definition');
    const args = cls?.childForFieldName('superclasses');
    if (!cls || !args) return;
    const baseName = ir.elements.get(base)?.name ?? base.slice(base.lastIndexOf('.') + 1);
    const items = args.namedChildren.filter((n): n is Node => n !== null && n.type !== 'comment');
    const idx = items.findIndex((n) => n.type !== 'keyword_argument' && (n.text.replace(/\[.*$/s, '') === baseName || n.text.replace(/\[.*$/s, '').endsWith(`.${baseName}`)));
    if (idx < 0) return;
    const target = items[idx];
    let range: Range;
    if (items.length === 1) range = { startLine: args.startPosition.row, startCol: args.startPosition.column, endLine: args.endPosition.row, endCol: args.endPosition.column };
    else if (idx < items.length - 1) range = { startLine: target.startPosition.row, startCol: target.startPosition.column, endLine: items[idx + 1].startPosition.row, endCol: items[idx + 1].startPosition.column };
    else range = { startLine: items[idx - 1].endPosition.row, startCol: items[idx - 1].endPosition.column, endLine: target.endPosition.row, endCol: target.endPosition.column };
    c.edits.push({ file: c.file, range, newText: '', label: opId, opId });
  }

  // ── delete ───────────────────────────────────────────────────────────────

  private genDelete(c: FileCtx, fqn: FQN, opId: string, keepClassBody: boolean): void {
    const el = this.fileElement(c, fqn);
    if (!el) return;
    const start = el.location.range.startLine;
    const end = el.location.range.endLine;
    const node = this.nodeAt(c, el.location.nameRange, el.kind === 'class' || el.kind === 'interface' ? 'class_definition' : el.kind === 'field' ? 'expression_statement' : 'function_definition');
    const outer = node?.parent?.type === 'decorated_definition' ? node.parent : node;
    const block = outer?.parent;
    const isBlank = (i: number): boolean => i >= 0 && i < c.lines.length && c.lines[i].trim() === '';
    const siblings = block ? block.namedChildren.filter((n): n is Node => n !== null && n.type !== 'comment') : [];
    const myIndex = outer ? siblings.findIndex((n) => n.id === outer.id) : -1;
    const deletedSiblings = new Set(siblings.filter((s) => c.deleteRanges.some(([a]) => a === s.startPosition.row)).map((s) => s.id));
    const nextAlive = siblings.slice(myIndex + 1).some((s) => !deletedSiblings.has(s.id));
    const prevAlive = siblings.slice(0, myIndex).some((s) => !deletedSiblings.has(s.id));
    const inClass = block?.type === 'block' && block.parent?.type === 'class_definition';
    // The class body would become empty → replace with `pass` (unless members are being added).
    if (inClass && !nextAlive && !prevAlive && !keepClassBody) {
      const indent = lineIndent(c.lines[start]);
      c.deleteRanges.push([start, end]);
      c.edits.push({ file: c.file, range: { startLine: start, startCol: 0, endLine: end, endCol: c.lines[end].length }, newText: `${indent}pass`, label: opId, opId });
      return;
    }
    let from = start;
    let to = end;
    if (nextAlive) {
      while (isBlank(to + 1)) to++;
    } else {
      while (isBlank(from - 1)) from--;
    }
    c.deleteRanges.push([from, to]);
    const lastLine = c.lines.length - 1;
    const range: Range = to + 1 <= lastLine ? { startLine: from, startCol: 0, endLine: to + 1, endCol: 0 } : from > 0 ? { startLine: from - 1, startCol: c.lines[from - 1].length, endLine: to, endCol: c.lines[to].length } : { startLine: from, startCol: 0, endLine: to, endCol: c.lines[to].length };
    c.edits.push({ file: c.file, range, newText: '', label: opId, opId });
  }

  // ── signatures and types ─────────────────────────────────────────────────

  private genChangeSignature(c: FileCtx, el: IRElement, params: readonly Param[], returns: string | undefined, opId: string, ir: ProjectIR, draftEls: ReadonlyMap<FQN, DraftOp>): void {
    const fileEl = this.fileElement(c, el.id);
    if (!fileEl) return;
    const fn = this.nodeAt(c, fileEl.location.nameRange, 'function_definition');
    const paramsNode = fn?.childForFieldName('parameters');
    if (!fn || !paramsNode) return;
    const existing = paramsNode.namedChildren.filter((n): n is Node => n !== null && n.type !== 'comment');
    const keepFirst = el.kind === 'method' && !el.modifiers.static && existing[0] && (existing[0].type === 'identifier' || existing[0].type === 'typed_parameter') ? existing[0].text : undefined;
    const moduleFqn = c.fileIR.moduleFqn;
    const typed = params.map((p) => (p.type !== undefined ? { ...p, type: this.annotation(p.type, moduleFqn, ir, draftEls, c.fileIR) } : p));
    const list = [keepFirst, paramsSource(typed)].filter((s): s is string => !!s).join(', ');
    const retNode = fn.childForFieldName('return_type');
    const endNode = retNode ?? paramsNode;
    const ret = returns ? ` -> ${this.annotation(returns, moduleFqn, ir, draftEls, c.fileIR)}` : '';
    c.edits.push({ file: c.file, range: { startLine: paramsNode.startPosition.row, startCol: paramsNode.startPosition.column, endLine: endNode.endPosition.row, endCol: endNode.endPosition.column }, newText: `(${list})${ret}`, label: opId, opId });
  }

  private genChangeFieldType(c: FileCtx, el: IRElement, type: string, opId: string): void {
    const fileEl = this.fileElement(c, el.id);
    if (!fileEl) return;
    const assignment = this.nodeAt(c, fileEl.location.nameRange, 'assignment');
    if (!assignment) return;
    const typeNode = assignment.childForFieldName('type');
    const left = assignment.childForFieldName('left');
    const text = this.annotation(type, c.fileIR.moduleFqn, { elements: new Map(), children: new Map(), relations: [], diagnostics: [], sourceRoots: [], version: 0, language: 'python' }, new Map(), c.fileIR);
    if (typeNode) {
      c.edits.push({ file: c.file, range: { startLine: typeNode.startPosition.row, startCol: typeNode.startPosition.column, endLine: typeNode.endPosition.row, endCol: typeNode.endPosition.column }, newText: text, label: opId, opId });
    } else if (left) {
      c.edits.push({ file: c.file, range: pos(left.endPosition.row, left.endPosition.column), newText: `: ${text}`, label: opId, opId });
    }
  }
}


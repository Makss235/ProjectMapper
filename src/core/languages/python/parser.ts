// FR-A1.1 / A1.2 / A1.5–A1.9 — Python file → FileIR (elements, import bindings, raw references).
//
// Conventions not fixed by the ТЗ:
// - `params` of methods omit the implicit first parameter (`self` / `cls`) — except for
//   `@staticmethod`; `def f(self, x)` is shown as `f(x)` and codegen adds `self` back (FR-C2).
// - Class-level fields get `defaultValue` (the assigned expression); instance fields do not.
// - `__slots__` is not a field.
import type { Node, Parser } from 'web-tree-sitter';
import type { Diagnostic, FQN, IRElement, Param, ParamKind, Range } from '../../../shared/ir';
import type { Localizer } from '../../l10n';
import type { FileIR, ImportBinding, ParseContext, RawRef, RawTypeRef } from '../adapter';
import { commentsAbove, docstringOf, docstringStatement, trailingComment } from './describe';
import { bodyHash, classSignatureHash, fieldSignatureHash, functionSignatureHash, normalizeWhitespace } from './hash';
import { isInitFile, normalizeRelPath, parentFqn, visibilityOf } from './modules';
import { aggregateModule } from '../../ir/aggregate';
import { bodyStatus } from './status';
import { annotationText, literalType, typeRefsOf } from './types';

const MAX_SYNTAX_DIAGNOSTICS = 10;
const ZERO_RANGE: Range = { startLine: 0, startCol: 0, endLine: 0, endCol: 0 };

const ABC_BASES = new Set(['ABC', 'abc.ABC']);
const PROTOCOL_BASES = new Set(['Protocol', 'typing.Protocol', 'typing_extensions.Protocol']);
const ABC_META = new Set(['ABCMeta', 'abc.ABCMeta']);
const DATACLASS_DECORATORS = new Set(['dataclass', 'dataclasses.dataclass', 'attr.s', 'attrs.define', 'define', 'attr.define', 'attrs.frozen', 'attr.attrs']);
const OVERLOAD = new Set(['overload', 'typing.overload', 'typing_extensions.overload']);
const ABSTRACT = new Set(['abstractmethod', 'abc.abstractmethod']);

function rangeOf(n: Node): Range {
  return { startLine: n.startPosition.row, startCol: n.startPosition.column, endLine: n.endPosition.row, endCol: n.endPosition.column };
}

function named(n: Node | null): Node[] {
  return n ? n.namedChildren.filter((c): c is Node => c !== null && c.type !== 'comment') : [];
}

/** Decorator text without "@" and without call arguments: `app.route("/")` → `app.route`. */
function decoratorName(text: string): string {
  const i = text.indexOf('(');
  return (i < 0 ? text : text.slice(0, i)).replace(/\s+/g, '');
}

/** Dotted name of a base expression without subscript / call: `Generic[T]` → `Generic`. */
function baseName(n: Node): string {
  if (n.type === 'subscript' || n.type === 'generic_type') {
    const v = n.childForFieldName('value') ?? n.namedChildren[0];
    return v ? baseName(v) : n.text;
  }
  if (n.type === 'call') {
    const f = n.childForFieldName('function');
    return f ? baseName(f) : n.text;
  }
  return n.text.replace(/\s+/g, '');
}

interface Built {
  el: IRElement;
  kids: Built[];
}

/** Ordered scope with "last definition wins" semantics (FR-A1.1). */
class Scope {
  readonly items = new Map<string, Built>();
  constructor(private readonly onDuplicate: (name: string, b: Built) => void) {}
  add(b: Built): void {
    if (this.items.has(b.el.name)) {
      this.onDuplicate(b.el.name, b);
      this.items.delete(b.el.name);
    }
    this.items.set(b.el.name, b);
  }
  has(name: string): boolean {
    return this.items.has(name);
  }
  list(): Built[] {
    return [...this.items.values()];
  }
}

interface ClassInfo {
  fqn: FQN;
  protocol: boolean;
}

interface MethodNode {
  name: string;
  isStatic: boolean;
  def: Node;
  params: Param[];
  rawParams: Map<string, string>; // parameter name → annotation text (incl. self)
}

export class PythonFileParser {
  private readonly lines: string[];
  private readonly elements: IRElement[] = [];
  private readonly imports: ImportBinding[] = [];
  private readonly rawBases = new Map<FQN, RawRef[]>();
  private readonly rawTypeRefs = new Map<FQN, RawTypeRef[]>();
  private readonly diagnostics: Diagnostic[] = [];
  private readonly path: string;
  private readonly moduleFqn: FQN;

  constructor(
    private readonly parser: Parser,
    path: string,
    private readonly text: string,
    ctx: ParseContext,
    private readonly l10n: Localizer,
  ) {
    this.path = normalizeRelPath(path);
    this.lines = text.split(/\r\n|\n|\r/);
    this.moduleFqn = ctx.moduleFqnOf(this.path) ?? this.path.replace(/\.py$/, '').replace(/\/__init__$/, '').split('/').join('.');
  }

  parse(): FileIR {
    const tree = this.parser.parse(this.text);
    if (!tree) throw new Error(`tree-sitter returned no tree for ${this.path}`);
    try {
      const root = tree.rootNode;
      const name = this.moduleFqn.slice(this.moduleFqn.lastIndexOf('.') + 1);
      const moduleEl: IRElement = {
        id: this.moduleFqn,
        kind: isInitFile(this.path) ? 'package' : 'module',
        name,
        parent: parentFqn(this.moduleFqn),
        location: { file: this.path, range: rangeOf(root), nameRange: ZERO_RANGE },
        visibility: visibilityOf(name),
        modifiers: {},
        decorators: [],
        status: 'none',
      };
      if (moduleEl.parent === undefined) delete moduleEl.parent;
      const doc = docstringOf(root);
      if (doc !== undefined) {
        moduleEl.description = doc;
        moduleEl.descriptionSource = 'docstring';
      }
      const scope = this.newScope();
      this.walkModule(root.namedChildren.filter((c): c is Node => c !== null), scope);
      this.elements.push(moduleEl);
      this.flatten(scope.list());
      const parseOk = this.checkSyntax(root);
      this.aggregateLocal(moduleEl);
      return {
        path: this.path,
        moduleFqn: this.moduleFqn,
        elements: this.elements,
        imports: this.imports,
        rawBases: this.rawBases,
        rawTypeRefs: this.rawTypeRefs,
        parseOk,
        diagnostics: this.diagnostics,
      };
    } finally {
      tree.delete();
    }
  }

  private newScope(): Scope {
    return new Scope((name, b) => {
      this.diagnostics.push({
        file: this.path,
        severity: 'warning',
        message: this.l10n.t('Duplicate definition of "{0}": the last one is used', name),
        range: b.el.location.nameRange,
      });
    });
  }

  private flatten(items: Built[]): void {
    const sorted = [...items].sort((a, b) => a.el.location.range.startLine - b.el.location.range.startLine || a.el.location.range.startCol - b.el.location.range.startCol);
    for (const b of sorted) {
      this.elements.push(b.el);
      this.flatten(b.kids);
    }
  }

  /** Per-file aggregate statuses (ProjectIndex recomputes them for packages after resolve). */
  private aggregateLocal(moduleEl: IRElement): void {
    const byParent = new Map<FQN, IRElement[]>();
    for (const el of this.elements) {
      if (el.parent === undefined) continue;
      const list = byParent.get(el.parent);
      if (list) list.push(el);
      else byParent.set(el.parent, [el]);
    }
    aggregateModule(moduleEl, byParent);
  }

  // ── module level ─────────────────────────────────────────────────────────

  private walkModule(nodes: Node[], scope: Scope): void {
    for (const n of nodes) {
      switch (n.type) {
        case 'class_definition':
          this.addClass(n, n, [], this.moduleFqn, scope);
          break;
        case 'function_definition':
          this.addFunction(n, n, [], this.moduleFqn, scope, undefined);
          break;
        case 'decorated_definition':
          this.addDecorated(n, this.moduleFqn, scope, undefined);
          break;
        case 'import_statement':
          this.addImport(n);
          break;
        case 'import_from_statement':
          this.addFromImport(n);
          break;
        case 'expression_statement':
          this.addModuleAssignments(n);
          break;
        case 'if_statement':
        case 'try_statement':
        case 'with_statement':
          this.walkCompound(n, scope);
          break;
        default:
          break;
      }
    }
  }

  /** `if`/`elif`/`else`, `try`/`except`/`else`/`finally`, `with` bodies are walked as module level. */
  private walkCompound(n: Node, scope: Scope): void {
    for (const c of named(n)) {
      if (c.type === 'block') this.walkModule(named(c), scope);
      else if (c.type.endsWith('_clause')) this.walkCompound(c, scope);
    }
  }

  private addDecorated(n: Node, parent: FQN, scope: Scope, cls: ClassInfo | undefined, methods?: MethodNode[]): void {
    const decorators = named(n).filter((c) => c.type === 'decorator').map((d) => normalizeWhitespace(d.text.replace(/^@/, '')));
    const def = n.childForFieldName('definition');
    if (!def) return;
    if (def.type === 'class_definition') this.addClass(def, n, decorators, parent, scope);
    else if (def.type === 'function_definition') this.addFunction(def, n, decorators, parent, scope, cls, methods);
  }

  private addImport(n: Node): void {
    for (const c of n.childrenForFieldName('name')) {
      if (!c) continue;
      if (c.type === 'dotted_name') {
        const module = c.text.replace(/\s+/g, '');
        this.imports.push({ kind: 'import', module, local: module.split('.')[0], bindsTopLevel: true, range: rangeOf(n) });
      } else if (c.type === 'aliased_import') {
        const module = (c.childForFieldName('name')?.text ?? '').replace(/\s+/g, '');
        const alias = c.childForFieldName('alias')?.text;
        if (module && alias) this.imports.push({ kind: 'import', module, local: alias, bindsTopLevel: false, range: rangeOf(n) });
      }
    }
  }

  private addFromImport(n: Node): void {
    const mod = n.childForFieldName('module_name');
    if (!mod) return;
    let module = '';
    let level = 0;
    if (mod.type === 'relative_import') {
      for (const c of named(mod)) {
        if (c.type === 'import_prefix') level = c.text.replace(/\s+/g, '').length;
        else if (c.type === 'dotted_name') module = c.text.replace(/\s+/g, '');
      }
    } else {
      module = mod.text.replace(/\s+/g, '');
    }
    if (named(n).some((c) => c.type === 'wildcard_import')) {
      this.imports.push({ kind: 'star', module, level, range: rangeOf(n) });
      return;
    }
    for (const c of n.childrenForFieldName('name')) {
      if (!c) continue;
      if (c.type === 'dotted_name') {
        const name = c.text.replace(/\s+/g, '');
        this.imports.push({ kind: 'from', module, level, name, local: name, range: rangeOf(n) });
      } else if (c.type === 'aliased_import') {
        const name = (c.childForFieldName('name')?.text ?? '').replace(/\s+/g, '');
        const alias = c.childForFieldName('alias')?.text;
        if (name && alias) this.imports.push({ kind: 'from', module, level, name, local: alias, range: rangeOf(n) });
      }
    }
  }

  private addModuleAssignments(stmt: Node): void {
    let a: Node | undefined = named(stmt).find((c) => c.type === 'assignment');
    while (a) {
      const left = a.childForFieldName('left');
      const right = a.childForFieldName('right');
      for (const id of left ? targetIdentifiers(left) : []) {
        if (id.text === '__all__') {
          const names = right ? stringList(right) : undefined;
          if (names) {
            this.imports.push({ kind: 'all', names, range: rangeOf(stmt) });
            continue;
          }
        }
        this.imports.push({ kind: 'assign', local: id.text, range: rangeOf(stmt) });
      }
      a = right?.type === 'assignment' ? right : undefined;
    }
  }

  // ── classes ──────────────────────────────────────────────────────────────

  private addClass(def: Node, outer: Node, decorators: string[], parent: FQN, scope: Scope): void {
    const nameNode = def.childForFieldName('name');
    if (!nameNode) return;
    const name = nameNode.text;
    const fqn = `${parent}.${name}`;
    const bases: RawRef[] = [];
    const baseTexts: string[] = [];
    let metaclass: string | undefined;
    for (const arg of named(def.childForFieldName('superclasses'))) {
      baseTexts.push(normalizeWhitespace(arg.text));
      if (arg.type === 'keyword_argument') {
        if (arg.childForFieldName('name')?.text === 'metaclass') metaclass = (arg.childForFieldName('value')?.text ?? '').replace(/\s+/g, '');
        continue;
      }
      if (arg.type === 'list_splat' || arg.type === 'dictionary_splat') continue;
      bases.push({ name: baseName(arg), text: normalizeWhitespace(arg.text), range: rangeOf(arg) });
    }
    const protocol = bases.some((b) => PROTOCOL_BASES.has(b.name));
    const abcLike = protocol || bases.some((b) => ABC_BASES.has(b.name)) || (metaclass !== undefined && ABC_META.has(metaclass));

    const el: IRElement = {
      id: fqn,
      kind: 'class',
      name,
      parent,
      location: { file: this.path, range: rangeOf(outer), nameRange: rangeOf(nameNode) },
      visibility: visibilityOf(name),
      modifiers: {},
      decorators,
      status: 'none',
      signatureHash: classSignatureHash(decorators, name, baseTexts),
    };
    this.describe(el, def.childForFieldName('body'), outer);
    if (decorators.some((d) => DATACLASS_DECORATORS.has(decoratorName(d)))) el.modifiers.dataclass = true;
    if (bases.length > 0) this.rawBases.set(fqn, bases);

    const info: ClassInfo = { fqn, protocol };
    const members = this.newScope();
    const methods: MethodNode[] = [];
    const body = def.childForFieldName('body');
    for (const stmt of named(body)) {
      switch (stmt.type) {
        case 'class_definition':
          this.addClass(stmt, stmt, [], fqn, members);
          break;
        case 'function_definition':
          this.addFunction(stmt, stmt, [], fqn, members, info, methods);
          break;
        case 'decorated_definition':
          this.addDecorated(stmt, fqn, members, info, methods);
          break;
        case 'expression_statement':
          this.addClassFields(stmt, fqn, members);
          break;
        default:
          break;
      }
    }
    this.addInstanceFields(methods, fqn, members);

    const kids = members.list();
    const methodEls = kids.filter((k) => k.el.kind === 'method').map((k) => k.el);
    const allAbstract = methodEls.length > 0 && methodEls.every((m) => m.status === 'abstract');
    if (abcLike && allAbstract) el.kind = 'interface';
    else if (methodEls.some((m) => m.status === 'abstract')) el.modifiers.abstract = true;
    scope.add({ el, kids });
  }

  private addClassFields(stmt: Node, owner: FQN, scope: Scope): void {
    let a: Node | undefined = named(stmt).find((c) => c.type === 'assignment');
    const typeNode = a?.childForFieldName('type') ?? null;
    let value: Node | null = null;
    const targets: Node[] = [];
    while (a) {
      const left = a.childForFieldName('left');
      if (left?.type === 'identifier') targets.push(left);
      const right = a.childForFieldName('right');
      if (right?.type === 'assignment') a = right;
      else {
        value = right;
        a = undefined;
      }
    }
    for (const id of targets) {
      const name = id.text;
      if (name === '__slots__') continue;
      const el = this.fieldElement(name, owner, stmt, id, 'class');
      if (typeNode) {
        el.type = annotationText(typeNode);
        this.addTypeRefs(el.id, 'field', el.type);
      } else {
        const lit = literalType(value);
        if (lit) {
          el.type = lit;
          el.typeInferred = true;
        }
      }
      if (value) el.defaultValue = normalizeWhitespace(value.text);
      el.signatureHash = fieldSignatureHash(name, el.type, el.defaultValue);
      scope.add({ el, kids: [] });
    }
  }

  /** `self.x = …` in any method; `__init__` has priority, then the first assignment in source order. */
  private addInstanceFields(methods: MethodNode[], owner: FQN, scope: Scope): void {
    const ordered = [...methods.filter((m) => m.name === '__init__'), ...methods.filter((m) => m.name !== '__init__')];
    const seen = new Set<string>();
    for (const m of ordered) {
      if (m.isStatic) continue;
      const self = m.def.childForFieldName('parameters');
      const first = named(self)[0];
      const selfName = first ? paramName(first) : undefined;
      if (selfName !== 'self') continue;
      for (const { stmt, attr, typeNode, value } of selfAssignments(m.def.childForFieldName('body'))) {
        const name = attr.text;
        if (seen.has(name) || scope.has(name)) continue;
        seen.add(name);
        const el = this.fieldElement(name, owner, stmt, attr, 'instance');
        if (typeNode) {
          el.type = annotationText(typeNode);
          this.addTypeRefs(el.id, 'field', el.type);
        } else if (m.name === '__init__' && value?.type === 'identifier' && m.rawParams.get(value.text)) {
          el.type = m.rawParams.get(value.text);
          el.typeInferred = true;
          if (el.type) this.addTypeRefs(el.id, 'field', el.type);
        } else {
          const lit = literalType(value);
          if (lit) {
            el.type = lit;
            el.typeInferred = true;
          }
        }
        el.signatureHash = fieldSignatureHash(name, el.type, undefined);
        scope.add({ el, kids: [] });
      }
    }
  }

  private fieldElement(name: string, owner: FQN, stmt: Node, nameNode: Node, fieldScope: 'class' | 'instance'): IRElement {
    const el: IRElement = {
      id: `${owner}.${name}`,
      kind: 'field',
      name,
      parent: owner,
      location: { file: this.path, range: rangeOf(stmt), nameRange: rangeOf(nameNode) },
      visibility: visibilityOf(name),
      modifiers: {},
      decorators: [],
      fieldScope,
      status: 'none',
    };
    const desc = trailingComment(this.lines, stmt.endPosition.row, stmt.endPosition.column) ?? commentsAbove(this.lines, stmt.startPosition.row);
    if (desc !== undefined) {
      el.description = desc;
      el.descriptionSource = 'comment';
    }
    return el;
  }

  // ── functions / methods ──────────────────────────────────────────────────

  private addFunction(def: Node, outer: Node, decorators: string[], parent: FQN, scope: Scope, cls: ClassInfo | undefined, methods?: MethodNode[]): void {
    const nameNode = def.childForFieldName('name');
    if (!nameNode) return;
    const name = nameNode.text;
    const decoNames = decorators.map(decoratorName);
    if (decoNames.some((d) => OVERLOAD.has(d))) return;
    const isMethod = cls !== undefined;
    if (isMethod && decoNames.some((d) => /\.(setter|deleter)$/.test(d))) return;

    const isStatic = isMethod && decoNames.includes('staticmethod');
    const isClassMethod = isMethod && decoNames.includes('classmethod');
    const isAbstract = decoNames.some((d) => ABSTRACT.has(d));
    const isAsync = def.children.some((c) => c?.type === 'async');
    const allParams = parseParams(def.childForFieldName('parameters'));
    const params = isMethod && !isStatic && allParams.length > 0 && (allParams[0].kind === 'positional' || allParams[0].kind === 'positional-only')
      ? allParams.slice(1)
      : allParams;
    const returnNode = def.childForFieldName('return_type');
    const returnType = returnNode ? annotationText(returnNode) : undefined;
    const body = def.childForFieldName('body');
    const fqn = `${parent}.${name}`;
    const bHash = bodyHash(this.bodyText(def, body));
    // Broken code in a body is still code, not a stub.
    const implStatus = hasBodyErrors(def) ? 'implemented' : bodyStatus(body);

    if (isMethod && decoNames.includes('property')) {
      const el: IRElement = {
        id: fqn,
        kind: 'field',
        name,
        parent,
        location: { file: this.path, range: rangeOf(outer), nameRange: rangeOf(nameNode) },
        visibility: visibilityOf(name),
        modifiers: { property: true },
        decorators,
        status: 'none',
      };
      if (isAbstract) el.modifiers.abstract = true;
      if (returnType !== undefined) {
        el.type = returnType;
        this.addTypeRefs(fqn, 'field', returnType);
      }
      this.describe(el, body, outer);
      el.signatureHash = fieldSignatureHash(name, el.type, undefined);
      el.bodyHash = bHash;
      scope.add({ el, kids: [] });
      return;
    }

    const el: IRElement = {
      id: fqn,
      kind: isMethod ? 'method' : 'function',
      name,
      parent,
      location: { file: this.path, range: rangeOf(outer), nameRange: rangeOf(nameNode) },
      visibility: visibilityOf(name),
      modifiers: {},
      decorators,
      params,
      status: isAbstract || cls?.protocol ? 'abstract' : implStatus,
      signatureHash: functionSignatureHash(decorators, name, params, returnType),
      bodyHash: bHash,
    };
    if (returnType !== undefined) el.returnType = returnType;
    if (isStatic) el.modifiers.static = true;
    if (isClassMethod) el.modifiers.classMethod = true;
    if (isAbstract) el.modifiers.abstract = true;
    if (isAsync) el.modifiers.async = true;
    this.describe(el, body, outer);
    if (isMethod) {
      for (const p of params) if (p.type) this.addTypeRefs(fqn, 'param', p.type, p.name);
      if (returnType) this.addTypeRefs(fqn, 'return', returnType);
      const rawParams = new Map<string, string>();
      for (const p of allParams) if (p.type) rawParams.set(p.name, p.type);
      methods?.push({ name, isStatic, def, params, rawParams });
    }
    scope.add({ el, kids: [] });
  }

  private describe(el: IRElement, body: Node | null, outer: Node): void {
    const doc = docstringOf(body);
    if (doc !== undefined) {
      el.description = doc;
      el.descriptionSource = 'docstring';
      return;
    }
    const comments = commentsAbove(this.lines, outer.startPosition.row);
    if (comments !== undefined) {
      el.description = comments;
      el.descriptionSource = 'comment';
    }
  }

  /** Body text (everything after the def's `:`) without comments and docstring (FR-A1.9). */
  private bodyText(def: Node, body: Node | null): string {
    const start = bodyStart(def) ?? body?.startIndex ?? def.endIndex;
    const end = def.endIndex;
    const cut: Array<[number, number]> = [];
    const doc = docstringStatement(body);
    if (doc) cut.push([doc.startIndex, doc.endIndex]);
    for (const c of def.descendantsOfType('comment')) if (c && c.startIndex >= start) cut.push([c.startIndex, c.endIndex]);
    cut.sort((a, b) => a[0] - b[0]);
    let out = '';
    let pos = start;
    for (const [s, e] of cut) {
      if (s < pos) continue;
      out += this.text.slice(pos, s);
      pos = e;
    }
    out += this.text.slice(pos, end);
    return out;
  }

  private addTypeRefs(owner: FQN, role: RawTypeRef['role'], annotation: string, param?: string): void {
    const refs = typeRefsOf(annotation);
    if (refs.length === 0) return;
    let list = this.rawTypeRefs.get(owner);
    if (!list) {
      list = [];
      this.rawTypeRefs.set(owner, list);
    }
    for (const r of refs) {
      const ref: RawTypeRef = { role, name: r.name, multiplicity: r.multiplicity, text: annotation };
      if (param !== undefined) ref.param = param;
      list.push(ref);
    }
  }

  // ── FR-A1.8 syntax errors ────────────────────────────────────────────────

  /** Returns parseOk: false if an ERROR/MISSING node lies outside function bodies. */
  private checkSyntax(root: Node): boolean {
    if (!root.hasError) return true;
    let ok = true;
    let reported = 0;
    const visit = (n: Node): void => {
      if (n.isError || n.isMissing) {
        if (!insideFunctionBody(n)) ok = false;
        if (reported < MAX_SYNTAX_DIAGNOSTICS) {
          reported++;
          this.diagnostics.push({
            file: this.path,
            severity: 'error',
            message: n.isMissing ? this.l10n.t('Syntax error: missing "{0}"', n.type) : this.l10n.t('Syntax error'),
            range: rangeOf(n),
          });
        }
        if (n.isError) return;
      }
      for (const c of n.children) if (c && (c.hasError || c.isMissing)) visit(c);
    };
    visit(root);
    return ok;
  }
}

/** Offset where the body of a `def` starts: after its `:` token (undefined if the colon is missing). */
function bodyStart(def: Node): number | undefined {
  const colon = def.children.find((c) => c?.type === ':' && !c.isMissing);
  return colon?.endIndex;
}

/** True if `n` lies in the body of some enclosing `def` (after its `:`), FR-A1.8. */
function insideFunctionBody(n: Node): boolean {
  for (let p = n.parent; p; p = p.parent) {
    if (p.type !== 'function_definition') continue;
    const start = bodyStart(p);
    if (start !== undefined && n.startIndex >= start) return true;
  }
  return false;
}

/** Errors after the `:` of a def: tree-sitter may attach them to the def instead of its body. */
function hasBodyErrors(def: Node): boolean {
  const start = bodyStart(def);
  return start !== undefined && def.children.some((c) => c !== null && c.startIndex >= start && (c.hasError || c.isError || c.isMissing));
}

function paramName(n: Node): string | undefined {
  switch (n.type) {
    case 'identifier': return n.text;
    case 'typed_parameter': {
      const inner = named(n).find((c) => c.type === 'identifier' || c.type === 'list_splat_pattern' || c.type === 'dictionary_splat_pattern');
      return inner ? paramName(inner) : undefined;
    }
    case 'default_parameter':
    case 'typed_default_parameter':
      return n.childForFieldName('name')?.text;
    case 'list_splat_pattern':
    case 'dictionary_splat_pattern':
      return named(n)[0]?.text;
    default:
      return undefined;
  }
}

/** FR-A1.1 parameters, incl. `/` and `*` separators. */
export function parseParams(paramsNode: Node | null): Param[] {
  const out: Param[] = [];
  let keywordOnly = false;
  for (const n of named(paramsNode)) {
    if (n.type === 'positional_separator') {
      for (const p of out) if (p.kind === 'positional') p.kind = 'positional-only';
      continue;
    }
    if (n.type === 'keyword_separator') {
      keywordOnly = true;
      continue;
    }
    let kind: ParamKind = keywordOnly ? 'keyword-only' : 'positional';
    let inner = n;
    let type: string | undefined;
    let def: string | undefined;
    if (n.type === 'typed_parameter') {
      const t = n.childForFieldName('type');
      if (t) type = annotationText(t);
      inner = named(n).find((c) => c.type !== 'type') ?? n;
    } else if (n.type === 'default_parameter' || n.type === 'typed_default_parameter') {
      const t = n.childForFieldName('type');
      if (t) type = annotationText(t);
      const v = n.childForFieldName('value');
      if (v) def = normalizeWhitespace(v.text);
      inner = n.childForFieldName('name') ?? n;
    }
    if (inner.type === 'list_splat_pattern') {
      kind = 'varargs';
      keywordOnly = true;
    } else if (inner.type === 'dictionary_splat_pattern') {
      kind = 'kwargs';
    }
    const name = paramName(inner);
    if (!name) continue;
    const p: Param = { name, kind };
    if (type !== undefined) p.type = type;
    if (def !== undefined) p.default = def;
    out.push(p);
  }
  return out;
}

function targetIdentifiers(left: Node): Node[] {
  if (left.type === 'identifier') return [left];
  if (left.type === 'pattern_list' || left.type === 'tuple_pattern' || left.type === 'list_pattern') {
    return named(left).flatMap(targetIdentifiers);
  }
  return [];
}

/** Literal list/tuple of strings → names; otherwise undefined. */
function stringList(n: Node): string[] | undefined {
  if (n.type !== 'list' && n.type !== 'tuple') return undefined;
  const names: string[] = [];
  for (const c of named(n)) {
    if (c.type !== 'string') return undefined;
    const content = c.namedChildren.filter((x) => x?.type === 'string_content').map((x) => x?.text ?? '').join('');
    names.push(content);
  }
  return names;
}

interface SelfAssignment {
  stmt: Node;
  attr: Node;
  typeNode: Node | null;
  value: Node | null;
}

/** `self.x = …` / `self.x: T = …` assignments in a method body (not in nested functions/classes). */
function selfAssignments(body: Node | null): SelfAssignment[] {
  const out: SelfAssignment[] = [];
  const visit = (n: Node, stmt: Node): void => {
    if (n.type === 'function_definition' || n.type === 'class_definition' || n.type === 'lambda' || n.type === 'decorated_definition') return;
    if (n.type === 'assignment') {
      const left = n.childForFieldName('left');
      const right = n.childForFieldName('right');
      const typeNode = n.childForFieldName('type');
      const value = right?.type === 'assignment' ? null : right;
      const targets = left ? (left.type === 'pattern_list' || left.type === 'tuple_pattern' ? named(left) : [left]) : [];
      for (const t of targets) {
        if (t.type !== 'attribute') continue;
        const obj = t.childForFieldName('object');
        const attr = t.childForFieldName('attribute');
        if (obj?.type === 'identifier' && obj.text === 'self' && attr) {
          out.push({ stmt, attr, typeNode: targets.length === 1 ? typeNode : null, value: targets.length === 1 ? value : null });
        }
      }
      if (right) visit(right, stmt);
      return;
    }
    for (const c of named(n)) visit(c, n.type === 'block' ? c : stmt);
  };
  if (body) for (const c of named(body)) visit(c, c);
  return out;
}

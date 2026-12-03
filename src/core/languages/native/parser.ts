import type { Node, Tree } from 'web-tree-sitter';
import type { Diagnostic, IRElement, Param, Range } from '../../../shared/ir';
import type { Localizer } from '../../l10n';
import type { FileIR, NativeFile, ParseContext, RawTypeRef } from '../adapter';
import { nativeModuleFqn } from '../files';
import { hash16, normalizeWhitespace } from '../python/hash';

const TYPES = new Set(['class_specifier', 'struct_specifier', 'union_specifier', 'enum_specifier']);
const DECLARATIONS = new Set(['declaration', 'field_declaration', 'type_definition', 'function_definition']);
const NAMES = new Set(['identifier', 'field_identifier', 'type_identifier', 'qualified_identifier', 'destructor_name', 'operator_name', 'operator_cast']);
const ZERO: Range = { startLine: 0, startCol: 0, endLine: 0, endCol: 0 };
const field = (node: Node | null, name: string): Node | null => node?.childForFieldName(name) ?? null;
const named = (node: Node | null): Node[] => node?.namedChildren.filter((child): child is Node => child !== null) ?? [];
const qualify = (scope: string, name: string): string => name.startsWith('::') ? name.slice(2) : scope ? `${scope}::${name}` : name;

function range(node: Node): Range {
  return { startLine: node.startPosition.row, startCol: node.startPosition.column, endLine: node.endPosition.row, endCol: node.endPosition.column };
}

function commentBefore(node: Node): string | undefined {
  const comments: string[] = [];
  for (let next: Node = node, c = node.previousNamedSibling; c?.type === 'comment' && next.startPosition.row - c.endPosition.row <= 1; c = c.previousNamedSibling) {
    comments.unshift(c.text.replace(/^\/\*+|\*\/$/g, '').replace(/^\s*(?:\/\/+!?|\*) ?/gm, '').trim());
    next = c;
  }
  return comments.filter(Boolean).join('\n') || undefined;
}

function innerDeclarator(node: Node): Node | null {
  return field(node, 'declarator') ?? (['reference_declarator', 'parenthesized_declarator', 'attributed_declarator'].includes(node.type)
    ? named(node).find((n) => NAMES.has(n.type) || n.type.endsWith('_declarator')) ?? null : null);
}

function declaratorName(node: Node | null): Node | null {
  return !node || NAMES.has(node.type) ? node : declaratorName(innerDeclarator(node));
}

function callable(node: Node | null): Node | null {
  if (!node) return null;
  if (node.type === 'function_declarator') {
    // A parenthesized pointer followed by a parameter list declares a function pointer.
    const inner = innerDeclarator(node);
    return inner?.type === 'parenthesized_declarator' ? null : node;
  }
  return callable(innerDeclarator(node));
}

function scopedName(node: Node): string {
  if (node.type === 'template_type' || node.type === 'template_function') return field(node, 'name')?.text ?? node.text;
  if (node.type === 'qualified_identifier') {
    const scope = field(node, 'scope');
    const name = field(node, 'name');
    if (name) return `${scope ? scopedName(scope) : ''}::${scopedName(name)}`;
  }
  return node.text.replace(/\s*::\s*/g, '::');
}

function declaredType(declaration: Node, type: Node | null, declarator: Node | null, name: Node | null): string | undefined {
  if (!type) return undefined;
  const qualifiers = named(declaration).filter((n) => n.type === 'type_qualifier').map((n) => n.text);
  const base = TYPES.has(type.type) ? field(type, 'name')?.text ?? type.type.replace('_specifier', '') : type.text;
  const suffix = declarator && name
    ? declarator.text.slice(0, name.startIndex - declarator.startIndex) + declarator.text.slice(name.endIndex - declarator.startIndex)
    : declarator?.text ?? '';
  return normalizeWhitespace([...qualifiers, base, suffix].join(' '));
}

function typeNames(node: Node | null): string[] {
  if (!node) return [];
  if (TYPES.has(node.type)) {
    const name = field(node, 'name');
    return name ? [scopedName(name)] : [];
  }
  if (node.type === 'type_identifier') return [node.text];
  if (node.type === 'qualified_identifier' || node.type === 'template_type') {
    const last = node.type === 'template_type' ? node : field(node, 'name');
    return [scopedName(node), ...named(field(last, 'arguments')).flatMap(typeNames)];
  }
  return named(node).flatMap(typeNames);
}

function refs(role: RawTypeRef['role'], ast: Node | null, text: string | undefined): RawTypeRef[] {
  if (!text) return [];
  const multiplicity = /\[|\b(?:vector|array|list|deque|set|map|span|unordered_set|unordered_map)\s*</.test(text) ? '*'
    : /\*|\b(?:optional|unique_ptr|shared_ptr|weak_ptr)\s*</.test(text) ? '0..1' : '1';
  return [...new Set(typeNames(ast))].map((name) => ({ role, name, text, multiplicity }));
}

interface Scope {
  owner: string;
  name: string;
  member?: IRElement['visibility'];
}

export function parseNativeTree(tree: Tree, path: string, ctx: ParseContext, language: NativeFile['language'], l10n: Localizer): FileIR {
  const moduleFqn = nativeModuleFqn(path, ctx.sourceRoots);
  const native: NativeFile = { language, includes: [], scopes: {}, aliases: {}, definitions: [] };
  const root = tree.rootNode;
  const rawBases: FileIR['rawBases'] = new Map();
  const rawTypeRefs: FileIR['rawTypeRefs'] = new Map();
  const elements = new Map<string, IRElement>();
  const diagnostics: Diagnostic[] = [];
  let parseOk = true;
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = moduleFqn.lastIndexOf('.');
  const module: IRElement = {
    id: moduleFqn, name: name.slice(0, name.lastIndexOf('.')), kind: 'module', ...(dot >= 0 ? { parent: moduleFqn.slice(0, dot) } : {}),
    location: { file: path, range: range(root), nameRange: ZERO }, visibility: 'public', modifiers: {}, decorators: [], status: 'none',
  };
  elements.set(moduleFqn, module);

  const put = (el: IRElement, qualified: string): void => {
    const old = elements.get(el.id);
    if (old?.status === 'implemented' && el.status !== 'implemented') return;
    if (!el.description && old?.description) {
      el.description = old.description;
      el.descriptionSource = old.descriptionSource;
    }
    native.scopes[el.id] = qualified;
    elements.set(el.id, el);
  };
  const make = (node: Node, nameNode: Node, scope: Scope, kind: IRElement['kind'], id: string, label: string): IRElement => {
    const description = commentBefore(node);
    return {
      id, kind, name: label, parent: scope.owner, location: { file: path, range: range(node), nameRange: range(nameNode) },
      visibility: scope.member ?? 'public', modifiers: {}, decorators: [], status: 'none',
      ...(description ? { description, descriptionSource: 'comment' } : {}),
    };
  };

  const visitType = (node: Node, scope: Scope, declaration: Node, alias?: Node): void => {
    const body = field(node, 'body');
    const tag = field(node, 'name');
    const nameNode = tag ?? alias;
    if (alias && (tag || nameNode)) native.aliases[qualify(scope.name, alias.text)] = qualify(scope.name, (tag ?? nameNode)!.text);
    if (!body || !nameNode) return;
    const local = nameNode.text;
    const qualified = qualify(scope.name, local);
    const id = `${moduleFqn}.${qualified.replace(/::/g, '.')}`;
    const el = make(declaration, nameNode, scope, 'class', id, scope.member ? local : qualified);
    switch (node.type) {
      case 'struct_specifier': el.nativeKind = 'struct'; break;
      case 'union_specifier': el.nativeKind = 'union'; break;
      case 'enum_specifier': el.nativeKind = 'enum'; break;
    }
    const bases = named(named(node).find((n) => n.type === 'base_class_clause') ?? null)
      .filter((n) => n.type !== 'access_specifier' && n.type !== 'comment')
      .map((n) => ({ name: scopedName(n), text: n.text, range: range(n) }));
    if (bases.length) rawBases.set(id, bases);
    el.signatureHash = hash16(`${node.type} ${qualified} ${bases.map((b) => b.text).join(',')}`);
    put(el, qualified);
    const member: Scope = { owner: id, name: qualified, member: node.type === 'class_specifier' ? 'private' : 'public' };
    for (const child of named(body)) {
      if (child.type === 'access_specifier') member.member = child.text === 'private' ? 'private' : child.text === 'protected' ? 'protected' : 'public';
      else if (child.type === 'enumerator') {
        const key = field(child, 'name');
        if (!key) continue;
        const constant = make(child, key, member, 'field', `${id}.${key.text}`, key.text);
        constant.fieldScope = 'class';
        constant.modifiers.static = true;
        constant.defaultValue = field(child, 'value')?.text;
        constant.signatureHash = hash16(child.text);
        put(constant, qualify(qualified, key.text));
      } else visit(child, member);
    }
  };

  const visitDeclaration = (node: Node, scope: Scope, declaration: Node): void => {
    const type = field(node, 'type');
    const declarators = node.childrenForFieldName('declarator');
    if (type && TYPES.has(type.type)) visitType(type, scope, declaration, node.type === 'type_definition' ? declaratorName(declarators[0] ?? null) ?? undefined : undefined);
    if (node.type === 'type_definition') {
      if (type && !TYPES.has(type.type)) for (const d of declarators) {
        const alias = declaratorName(d);
        const target = typeNames(type)[0];
        if (alias && target) native.aliases[qualify(scope.name, alias.text)] = target;
      }
      return;
    }
    for (const item of declarators) {
      const decl = item.type === 'init_declarator' ? innerDeclarator(item) : item;
      const func = callable(decl);
      const key = declaratorName(decl);
      if (!key || !decl) continue;
      const qualified = qualify(scope.name, scopedName(key));
      const local = qualified.split('::').at(-1)!;
      const isStatic = named(node).some((n) => n.type === 'storage_class_specifier' && n.text === 'static');
      if (!func) {
        if (!scope.member) continue;
        const el = make(declaration, key, scope, 'field', `${scope.owner}.${local}`, local);
        el.type = declaredType(node, type, decl, key);
        el.modifiers.static = isStatic || undefined;
        el.fieldScope = isStatic ? 'class' : 'instance';
        el.defaultValue = field(item, 'value')?.text ?? (declarators.length === 1 ? field(node, 'default_value')?.text : undefined);
        el.signatureHash = hash16(`${el.visibility}|${isStatic}|${el.type ?? ''}|${el.defaultValue ?? ''}`);
        rawTypeRefs.set(el.id, refs('field', type, el.type));
        put(el, qualified);
        continue;
      }
      const params: Param[] = [];
      const raw: RawTypeRef[] = [];
      for (const p of named(field(func, 'parameters'))) {
        if (p.type === 'comment' || p.text === 'void') continue;
        if (p.text === '...') { params.push({ name: '...', kind: 'positional' }); continue; }
        if (!p.type.includes('parameter_declaration')) continue;
        const pd = field(p, 'declarator');
        const pn = declaratorName(pd);
        const pt = field(p, 'type');
        const text = declaredType(p, pt, pd, pn);
        params.push({ name: pn?.text ?? '', type: text, default: field(p, 'default_value')?.text, kind: 'positional' });
        raw.push(...refs('param', pt, text));
      }
      const qualifiers = named(func).filter((n) => n.type === 'type_qualifier' || n.type === 'ref_qualifier').map((n) => n.text).join(' ');
      const signature = hash16(`${params.map((p) => p.type?.replace(/\s*([*&<>,])\s*/g, '$1') ?? '...').join(',')}|${qualifiers}`);
      const body = field(node, 'body');
      const bodyHash = body ? hash16(body.text) : undefined;
      if (bodyHash && !isStatic) native.definitions.push({ name: qualified, signature, bodyHash });
      if (key.type === 'qualified_identifier' && !scope.member) continue;
      const id = `${moduleFqn}.${qualified.replace(/::/g, '.')}#${signature}`;
      const el = make(declaration, key, scope, scope.member ? 'method' : 'function', id, scope.member ? local : qualified);
      el.params = params;
      el.returnType = declaredType(node, type, decl, func);
      el.nativeQualifiers = qualifiers || undefined;
      el.modifiers.static = isStatic || undefined;
      const pure = field(node, 'default_value')?.text === '0';
      el.modifiers.abstract = pure || undefined;
      const owner = elements.get(scope.owner);
      if (pure && scope.member && owner) owner.modifiers.abstract = true;
      el.status = pure ? 'abstract' : body || /\bdefault\s*;$/u.test(node.text) ? 'implemented' : 'stub';
      el.signatureHash = hash16(`${signature}|${el.returnType ?? ''}|${el.visibility}|${isStatic}`);
      if (bodyHash) el.bodyHash = bodyHash;
      rawTypeRefs.set(id, [...raw, ...refs('return', type, el.returnType)]);
      put(el, qualified);
    }
  };

  function visit(node: Node, scope: Scope, wrapper?: Node): void {
    if (TYPES.has(node.type)) { visitType(node, scope, wrapper ?? node); return; }
    if (DECLARATIONS.has(node.type)) { visitDeclaration(node, scope, wrapper ?? node); return; }
    if (node.type === 'alias_declaration') {
      const nameNode = field(node, 'name');
      const target = typeNames(field(node, 'type'))[0];
      if (nameNode && target) native.aliases[qualify(scope.name, nameNode.text)] = target;
    } else if (node.type === 'preproc_include') {
      const included = field(node, 'path');
      if (included?.type === 'string_literal' || included?.type === 'system_lib_string') native.includes.push({ path: included.text.slice(1, -1), quoted: included.type === 'string_literal' });
    } else if (node.type === 'namespace_definition') {
      const ns = field(node, 'name')?.text.replace(/\s*::\s*/g, '::') ?? '(anonymous)';
      for (const child of named(field(node, 'body'))) visit(child, { ...scope, name: qualify(scope.name, ns) });
    } else if (node.type === 'template_declaration') {
      for (const child of named(node)) if (child.type !== 'template_parameter_list') visit(child, scope, node);
    } else if (['translation_unit', 'declaration_list', 'linkage_specification', 'preproc_if', 'preproc_ifdef', 'preproc_else', 'preproc_elif'].includes(node.type)) {
      for (const child of named(node)) visit(child, scope);
    }
  }

  const checkErrors = (node: Node): void => {
    if (node.isError || node.isMissing) {
      if (diagnostics.length < 10) diagnostics.push({ file: path, range: range(node), severity: 'error', message: l10n.t('Syntax error') });
      for (let parent = node.parent; parent; parent = parent.parent) {
        if (parent.type === 'compound_statement') return;
      }
      parseOk = false;
    } else if (node.hasError) {
      for (const child of node.children) if (child) checkErrors(child);
    }
  };
  visit(root, { owner: moduleFqn, name: '' });
  checkErrors(root);
  return { path, moduleFqn, elements: [...elements.values()], imports: [], rawBases, rawTypeRefs, parseOk, diagnostics, native };
}

import type { Parser } from 'web-tree-sitter';
import type { IRRelation } from '../../../shared/ir';
import { englishLocalizer, type Localizer } from '../../l10n';
import type { FileIR, LanguageAdapter, ParseContext, ResolveResult, TextEditPlan } from '../adapter';
import { createParser } from '../tree-sitter';
import { parseNativeTree } from './parser';
import { resolveNative } from './resolver';

abstract class NativeAdapter implements LanguageAdapter {
  abstract readonly id: 'c' | 'cpp';
  abstract readonly fileGlobs: string[];
  private parser: Parser | undefined;

  constructor(protected readonly l10n: Localizer = englishLocalizer) {}

  async init(wasmDir: string): Promise<void> {
    this.parser ??= await createParser(wasmDir, `tree-sitter-${this.id}.wasm`);
  }

  parseFile(path: string, text: string, ctx: ParseContext): FileIR {
    const tree = this.parser?.parse(text);
    if (!tree) throw new Error(`The ${this.id} parser could not parse ${path}`);
    try { return parseNativeTree(tree, path, ctx, this.id, this.l10n); }
    finally { tree.delete(); }
  }

  resolve(files: ReadonlyMap<string, FileIR>, ctx: ParseContext): IRRelation[] {
    return this.resolveWithDetails(files, ctx).relations;
  }

  resolveWithDetails(files: ReadonlyMap<string, FileIR>, ctx: ParseContext): ResolveResult {
    return resolveNative(files, ctx);
  }

  validate(): { errors: string[]; warnings: string[] } {
    return { errors: [this.l10n.t('Diagram editing is supported only for Python source files.')], warnings: [] };
  }

  generate(): Promise<TextEditPlan> {
    return Promise.reject(new Error(this.validate().errors[0]));
  }

  dispose(): void {
    this.parser?.delete();
    this.parser = undefined;
  }
}

export class CAdapter extends NativeAdapter {
  readonly id = 'c';
  readonly fileGlobs = ['**/*.{c,h}'];
}

export class CppAdapter extends NativeAdapter {
  readonly id = 'cpp';
  readonly fileGlobs = ['**/*.{C,cc,cp,cpp,cxx,c++,h,hh,hpp,hxx,h++,inl,ipp,tpp}'];
}

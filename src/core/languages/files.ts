import type { FQN, IRElement } from '../../shared/ir';

const C_EXTENSIONS = ['c'];
const CPP_EXTENSIONS = ['C', 'cc', 'cp', 'cpp', 'cxx', 'c++', 'hh', 'hpp', 'hxx', 'h++', 'inl', 'ipp', 'tpp'];
export const SOURCE_GLOB = `**/*.{py,h,${[...C_EXTENSIONS, ...CPP_EXTENSIONS].join(',')}}`;

export function sourceLanguage(path: string): 'python' | 'c' | 'cpp' | 'header' | undefined {
  const ext = /\.([^./]+)$/.exec(path)?.[1];
  if (ext === 'py') return 'python';
  if (ext === 'C') return 'cpp';
  if (ext?.toLowerCase() === 'h') return 'header';
  if (ext && C_EXTENSIONS.includes(ext)) return 'c';
  if (ext && CPP_EXTENSIONS.includes(ext.toLowerCase())) return 'cpp';
  return undefined;
}

export function moduleFileName(el: IRElement): string {
  if (el.location.file.endsWith('.py')) return `${el.name}.py`;
  return el.location.file.slice(el.location.file.lastIndexOf('/') + 1);
}

/** Include the extension so example.c, example.cpp and example.h never share a module ID. */
export function nativeModuleFqn(path: string, roots: readonly string[]): FQN {
  const root = roots.filter((r) => r !== '.' && path.startsWith(`${r}/`)).sort((a, b) => b.length - a.length)[0];
  const relative = root ? path.slice(root.length + 1) : path;
  return relative.replace(/\.([^./]+)$/, '#$1').split('/').map((part) => part.replace(/%/g, '%25').replace(/\./g, '%2E')).join('.');
}

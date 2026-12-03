import type { ElementKind } from '../../shared/ir';
import { codiconPaths } from './codicons';

const iconPaths = {
  ...codiconPaths,
  'class-add': [
    { d: 'M6.5 2C3.45 2 1.25 4.45 1.25 8s2.2 6 5.25 6c1.33 0 2.45-.43 3.32-1.22a.625.625 0 1 0-.84-.93c-.65.59-1.49.9-2.48.9-2.36 0-4-1.85-4-4.75s1.64-4.75 4-4.75c.99 0 1.83.31 2.48.9a.625.625 0 0 0 .84-.93A4.89 4.89 0 0 0 6.5 2Z' },
    { d: 'M12.25 5.25a.625.625 0 0 1 .625.625v1.5h1.5a.625.625 0 1 1 0 1.25h-1.5v1.5a.625.625 0 1 1-1.25 0v-1.5h-1.5a.625.625 0 1 1 0-1.25h1.5v-1.5a.625.625 0 0 1 .625-.625Z' },
  ],
  'method-add': [
    { d: 'M6.64 1.75c.53 0 1.01.14 1.38.38a.625.625 0 0 1-.68 1.05 1.3 1.3 0 0 0-.7-.18c-.85 0-1.23.43-1.43 1.5l-.15.8h1.41a.625.625 0 0 1 0 1.25H4.82l-.9 4.77c-.25 1.32-.8 2.93-2.8 2.93a.625.625 0 1 1 0-1.25c.82 0 1.25-.42 1.58-1.91l.86-4.54H2.52a.625.625 0 0 1 0-1.25h1.27l.19-1.03c.32-1.71 1.17-2.52 2.66-2.52Z' },
    { d: 'M9.3 4a.625.625 0 0 1 .7 1.04C9 5.71 8.5 6.73 8.5 8S9 10.29 10 10.96A.625.625 0 0 1 9.3 12c-1.36-.9-2.05-2.28-2.05-4s.69-3.1 2.05-4Zm3.4 0c1.36.9 2.05 2.28 2.05 4s-.69 3.1-2.05 4a.625.625 0 0 1-.7-1.04c1-.67 1.5-1.69 1.5-2.96S13 5.71 12 5.04A.625.625 0 0 1 12.7 4Z' },
  ],
  'field-add': [
    { d: 'M2.125 3h7.25a.625.625 0 1 1 0 1.25h-7.25a.625.625 0 1 1 0-1.25Zm0 4.375h4.25a.625.625 0 1 1 0 1.25h-4.25a.625.625 0 1 1 0-1.25Zm0 4.375h7.25a.625.625 0 1 1 0 1.25h-7.25a.625.625 0 1 1 0-1.25Z' },
    { d: 'M11.5 4.875a.625.625 0 0 1 .625.625v1.875H14a.625.625 0 1 1 0 1.25h-1.875V10.5a.625.625 0 1 1-1.25 0V8.625H9a.625.625 0 1 1 0-1.25h1.875V5.5a.625.625 0 0 1 .625-.625Z' },
  ],
};

export type IconName = keyof typeof iconPaths;

export const kindIcons: Record<ElementKind, IconName> = {
  package: 'symbol-namespace',
  module: 'symbol-file',
  class: 'symbol-class',
  interface: 'symbol-interface',
  function: 'symbol-method',
  method: 'symbol-method',
  field: 'symbol-field',
};

export function Icon({ name, className = '', label }: {
  name: IconName;
  className?: string;
  label?: string;
}): JSX.Element {
  return (
    <svg
      className={className ? `pm-icon ${className}` : 'pm-icon'}
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden={label ? undefined : true}
      role={label ? 'img' : undefined}
      aria-label={label}
      focusable="false"
    >
      {label && <title>{label}</title>}
      {iconPaths[name].map((path) => <path key={path.d} {...path} />)}
    </svg>
  );
}

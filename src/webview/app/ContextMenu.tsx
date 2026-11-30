// §7.5 — context menu inside the webview (styled with --vscode-menu-*).
import { useEffect, useRef } from 'react';

export interface MenuItem {
  label: string;
  onClick(): void;
  disabled?: boolean;
}

export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose(): void }): JSX.Element | null {
  const ref = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const close = (e: Event): void => {
      if (ref.current && e.target instanceof Node && ref.current.contains(e.target)) return;
      onClose();
    };
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', close, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', onClose);
    ref.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    return () => {
      window.removeEventListener('mousedown', close, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);
  if (items.length === 0) return null;
  const left = Math.min(x, window.innerWidth - 220);
  const top = Math.min(y, window.innerHeight - items.length * 26 - 12);
  return (
    <ul ref={ref} className="pm-menu" role="menu" style={{ left, top }}>
      {items.map((it) => (
        <li key={it.label} role="none">
          <button
            type="button"
            role="menuitem"
            className="pm-menu-item"
            disabled={it.disabled}
            onClick={() => { onClose(); it.onClick(); }}
            onKeyDown={(e) => {
              const buttons = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
              const i = buttons.indexOf(e.currentTarget);
              if (e.key === 'ArrowDown') { e.preventDefault(); buttons[(i + 1) % buttons.length]?.focus(); }
              if (e.key === 'ArrowUp') { e.preventDefault(); buttons[(i - 1 + buttons.length) % buttons.length]?.focus(); }
            }}
          >
            {it.label}
          </button>
        </li>
      ))}
    </ul>
  );
}

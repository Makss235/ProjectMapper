// FR-D1.1 — Mermaid export (no libraries). module/class/custom/selection → classDiagram;
// package → flowchart LR (modules as nodes, subpackages as subgraphs, imports as -.->).
import type { DiagramModel, DiagramNode, MemberRow } from '../../../shared/diagram-model';
import type { ImplStatus } from '../../../shared/ir';

const SAFE_ID = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Mermaid entity codes for characters that break labels. */
export function escapeLabel(s: string): string {
  return s.replace(/#/g, '#35;').replace(/"/g, '#quot;').replace(/:/g, '#58;').replace(/</g, '#lt;').replace(/>/g, '#gt;');
}

/** Generic `X[T]` → `X~T~` (Mermaid generics). */
export function genericToTilde(s: string): string {
  return s.replace(/\[/g, '~').replace(/\]/g, '~');
}

function className(label: string): string {
  const name = genericToTilde(label);
  return SAFE_ID.test(name) ? name : `\`${name.replace(/`/g, '')}\``;
}

/** Member row → Mermaid member line: `+name(p1, p2) R`, `+name: T`, `*` abstract, `$` static. */
function memberLine(m: MemberRow): string {
  let text = m.text;
  if (m.section === 'method') {
    const arrow = text.lastIndexOf(' → ');
    if (arrow >= 0 && text.lastIndexOf(')') < arrow) text = `${text.slice(0, arrow)} ${text.slice(arrow + 3)}`;
  }
  // `__x__` would be rendered as Markdown bold: escape double underscores.
  text = genericToTilde(text).replace(/"/g, '#quot;').replace(/__/g, '#95;#95;').replace(/[{}]/g, '');
  const classifier = m.isAbstract && m.section === 'method' ? '*' : m.isStatic ? '$' : '';
  return `${m.visibility}${text}${classifier}`;
}

const STATUS_STYLES: Record<string, string> = {
  implemented: 'fill:#dafbe1,stroke:#1a7f37,color:#1f2328',
  partial: 'fill:#fff8c5,stroke:#9a6700,color:#1f2328',
  stub: 'fill:#fff1e5,stroke:#bc4c00,color:#1f2328',
};

function statusClass(status: ImplStatus): string | undefined {
  return status in STATUS_STYLES ? status : undefined;
}

function classDiagram(model: DiagramModel, colorByStatus: boolean): string {
  const lines = ['classDiagram'];
  const names = new Map<string, string>();
  const used = new Set<string>();
  for (const n of model.nodes) {
    let name = className(n.label);
    if (used.has(name)) name = className(n.fqn ?? n.id);
    used.add(name);
    names.set(n.id, name);
  }
  for (const n of model.nodes) {
    const name = names.get(n.id) as string;
    const body: string[] = [];
    const stereotype = n.kind === 'missing' ? undefined : n.stereotype;
    if (stereotype) body.push(`<<${stereotype}>>`);
    for (const m of n.members ?? []) body.push(memberLine(m));
    if (body.length === 0) lines.push(`  class ${name}`);
    else lines.push(`  class ${name} {`, ...body.map((b) => `    ${b}`), '  }');
  }
  for (const e of model.edges) {
    const s = names.get(e.source);
    const t = names.get(e.target);
    if (!s || !t) continue;
    switch (e.kind) {
      case 'inheritance':
        lines.push(`  ${t} <|-- ${s}`);
        break;
      case 'realization':
        lines.push(`  ${t} <|.. ${s}`);
        break;
      case 'association': {
        const mult = e.multiplicity ? ` "${e.multiplicity}"` : '';
        const label = e.label ? ` : ${escapeLabel(e.label)}` : '';
        lines.push(`  ${s} -->${mult} ${t}${label}`);
        break;
      }
      case 'dependency':
        lines.push(`  ${s} ..> ${t}`);
        break;
      case 'import':
        lines.push(`  ${s} ..> ${t}`);
        break;
    }
  }
  if (colorByStatus) appendStatusClasses(lines, model.nodes, (n) => names.get(n.id), (cls, ids) => ids.map((id) => `  class ${id}:::${cls}`));
  return `${lines.join('\n')}\n`;
}

function flowchart(model: DiagramModel, colorByStatus: boolean): string {
  const lines = ['flowchart LR'];
  const ids = new Map<string, string>();
  let i = 0;
  const idFor = (key: string): string => {
    let id = ids.get(key);
    if (!id) {
      id = `n${i++}`;
      ids.set(key, id);
    }
    return id;
  };
  for (const n of model.nodes) {
    const id = idFor(n.id);
    if (n.kind === 'package') {
      lines.push(`  subgraph ${id}["${escapeLabel(n.label)}"]`);
      for (const c of n.chips ?? []) lines.push(`    ${idFor(c.id)}["${escapeLabel(c.label)}"]`);
      if ((n.chips ?? []).length === 0) lines.push(`    ${id}_empty[" "]`);
      lines.push('  end');
    } else {
      lines.push(`  ${id}["${escapeLabel(n.label)}"]`);
    }
  }
  for (const e of model.edges) {
    const s = ids.get(e.source);
    const t = ids.get(e.target);
    if (s && t) lines.push(`  ${s} -.-> ${t}`);
  }
  if (colorByStatus) appendStatusClasses(lines, model.nodes.filter((n) => n.kind !== 'package'), (n) => ids.get(n.id), (cls, list) => [`  class ${list.join(',')} ${cls}`]);
  return `${lines.join('\n')}\n`;
}

function appendStatusClasses(lines: string[], nodes: DiagramNode[], idOf: (n: DiagramNode) => string | undefined, apply: (cls: string, ids: string[]) => string[]): void {
  const groups = new Map<string, string[]>();
  for (const n of nodes) {
    const cls = statusClass(n.status);
    const id = idOf(n);
    if (!cls || !id) continue;
    const list = groups.get(cls) ?? [];
    list.push(id);
    groups.set(cls, list);
  }
  for (const [cls, list] of groups) {
    lines.push(`  classDef ${cls} ${STATUS_STYLES[cls]}`);
    lines.push(...apply(cls, list));
  }
}

export function toMermaid(model: DiagramModel, opts: { colorByStatus: boolean }): string {
  return model.level === 'package' ? flowchart(model, opts.colorByStatus) : classDiagram(model, opts.colorByStatus);
}

/** `.md` file contents: a fenced `mermaid` block. */
export function toMermaidMarkdown(mermaid: string): string {
  return `\`\`\`mermaid\n${mermaid}\`\`\`\n`;
}

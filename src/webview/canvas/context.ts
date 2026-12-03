// Callbacks and view state shared by canvas nodes / edges (React context instead of node data).
import { createContext, useContext } from 'react';
import type { ChipView, DiagramEdge, DiagramNode, Level } from '../../shared/diagram-model';
import type { FQN } from '../../shared/ir';

export type MenuTarget =
  | { kind: 'node'; node: DiagramNode }
  | { kind: 'member'; node: DiagramNode; fqn: FQN }
  | { kind: 'edge'; edge: DiagramEdge }
  | { kind: 'pane' };

export interface CanvasActions {
  level: Level;
  selected: FQN | null;
  highlighted: FQN | null;
  onNodeClick(node: DiagramNode): void;
  onNodeDoubleClick(node: DiagramNode): void;
  onChipClick(node: DiagramNode, chip: ChipView): void;
  onSelect(fqn: FQN | null): void;
  onMemberDoubleClick(fqn: FQN): void;
  onPaneClick(): void;
  editMode: boolean;
  onContextMenu(e: React.MouseEvent, target: MenuTarget): void;
}

export const CanvasContext = createContext<CanvasActions | null>(null);

export function selectionKey(node: DiagramNode): FQN {
  return node.kind === 'module-functions' ? node.id : node.fqn ?? node.id;
}

export function useCanvas(): CanvasActions {
  const c = useContext(CanvasContext);
  if (!c) throw new Error('CanvasContext is missing');
  return c;
}

export interface NodeData extends Record<string, unknown> {
  node: DiagramNode;
}

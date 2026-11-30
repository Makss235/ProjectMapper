// Invisible connection points: React Flow needs handles to attach edges; edges are drawn by
// ELK routes or as floating edges between node borders (RoutedEdge).
import { Handle, Position } from '@xyflow/react';
import { useCanvas } from '../context';

/** In edit mode the handles of classes are visible: drag from a subclass to its base (FR-C1.1). */
export function HiddenHandles({ connectable = false }: { connectable?: boolean }): JSX.Element {
  const c = useCanvas();
  const on = connectable && c.editMode;
  return (
    <>
      <Handle type="target" position={Position.Top} className={on ? 'pm-handle pm-handle-on' : 'pm-handle'} isConnectable={on} />
      <Handle type="source" position={Position.Bottom} className={on ? 'pm-handle pm-handle-on' : 'pm-handle'} isConnectable={on} />
    </>
  );
}

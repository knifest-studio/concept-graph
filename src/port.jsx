import React from 'react';
import { Handle, Position } from '@xyflow/react';
import { useCanvasValue } from './canvas-context.jsx';
import { lodHandleProps } from './canvas.mjs';

// A zoomed-out card's connection dot. It is React Flow's own handle, so links can be dragged from and onto cards from afar
// as up close; `connectable` and `label` match the dot on the full card. Only on a crowded board at the farthest zoom is it
// a plain dot that React Flow just measures (lodHandleProps), so thousands of cards stay cheap to pan.
export function Port({ type, connectable = true, label }) {
  const plain = useCanvasValue(state => state.detail === 'tiny' && state.crowded);
  return plain ? <i {...lodHandleProps(type)}/> : <Handle type={type} position={type === 'source' ? Position.Right : Position.Left} isConnectable={connectable} aria-label={label}/>;
}

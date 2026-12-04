import React from 'react';
import { NodeResizeControl } from '@xyflow/react';
import { t } from './i18n.mjs';

export const textHeights = Object.freeze({ min:80, max:4000 });
export const hiddenBelow = input => input.scrollHeight - input.scrollTop - input.clientHeight > 2;

export function PromptHeightHandle({ minHeight = textHeights.min }) {
  return <NodeResizeControl position="bottom" variant="line" resizeDirection="vertical" minHeight={minHeight} maxHeight={textHeights.max}
    className="text-height-handle" title={t('Drag to change the height')}/>;
}

export function ShowFullPrompt({ editor, id, canvas }) {
  const expand = () => {
    const input = editor.current, card = input?.closest('.text-node');
    if (card) canvas.setPromptHeight(id, card.offsetHeight + input.scrollHeight - input.clientHeight + 4);
  };
  return <button type="button" className="prompt-more nodrag" onClick={expand}>{t('Show all')}</button>;
}

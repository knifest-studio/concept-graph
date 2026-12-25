import React, { useEffect, useMemo, useRef } from 'react';
import { useStoreApi } from '@xyflow/react';
import { drawOverview, overviewItems, PictureSheets } from './board-overview.mjs';

const readColors = element => {
  const style = getComputedStyle(element), value = name => style.getPropertyValue(`--${name}`).trim();
  return { card: value('card'), border: value('border'), muted: value('muted'), text: value('text'), purple: value('purple'), blue: value('blue'), placeholder: value('soft-purple') };
};

// The whole page as one picture (board-overview.mjs), kept in step with the board's pan and zoom. It takes no pointer:
// the canvas behind it does.
export function BoardOverview({ view, page, src }) {
  const ref = useRef(null), store = useStoreApi(), content = useMemo(() => overviewItems(view), [view]), latest = useRef(content), repaint = useRef(null), pictures = useRef(null);
  latest.current = content;
  pictures.current ||= new PictureSheets({ url: src, changed: () => repaint.current?.(true) });
  useEffect(() => {
    const element = ref.current, context = element.getContext('2d'), root = document.documentElement;
    let frame = 0, timer = 0, colors = readColors(element), dark = root.dataset.theme === 'dark';
    const paint = () => {
      frame = 0;
      const { width, height, transform: [x, y, zoom] } = store.getState(), ratio = Math.min(2, window.devicePixelRatio || 1);
      if (!width || !height) return;
      if (element.width !== Math.round(width * ratio) || element.height !== Math.round(height * ratio)) { element.width = Math.round(width * ratio); element.height = Math.round(height * ratio); }
      drawOverview(context, latest.current, { x, y, zoom }, { width, height, ratio, colors, dark, pictures: pictures.current });
    };
    // Pictures arrive by the hundred: they are shown a few times a second, a move at once.
    const request = later => { if (later) timer ||= setTimeout(() => { timer = 0; request(); }, 120); else frame ||= requestAnimationFrame(paint); };
    repaint.current = request;
    paint();
    const stop = store.subscribe((state, before) => { if (state.transform !== before.transform || state.width !== before.width || state.height !== before.height) request(); });
    const theme = new MutationObserver(() => { colors = readColors(element); dark = root.dataset.theme === 'dark'; request(); });
    theme.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    return () => { stop(); theme.disconnect(); cancelAnimationFrame(frame); clearTimeout(timer); repaint.current = null; };
  }, []);
  useEffect(() => { repaint.current?.(); }, [content]);
  useEffect(() => () => pictures.current.clear(), [page]);
  return <canvas ref={ref} className="board-overview" aria-hidden="true"/>;
}

// The full-screen view of an image that has an SVG: the vector itself (drawn by the browser at every zoom, so it stays
// sharp) or its outlines, every shape as a hairline on white, which shows how a vectorizer built the picture. Both are
// shown through <img>, where an SVG never runs scripts or loads anything.

const shapeTag = /<(?:path|rect|circle|ellipse|polygon|polyline|line)\b/g;
const comments = /<!--[\s\S]*?-->/g;

// How many shapes the SVG draws (tags in comments do not count).
export const svgShapeCount = text => (text.replace(comments, '').match(shapeTag) || []).length;

// Hairlines keep one screen pixel at any zoom. Masks and clips would hide outlines whose fill is gone, so they are dropped.
export const outlineStyle = '*{fill:none!important;stroke:#1d1d2b!important;stroke-width:1px!important;stroke-opacity:1!important;fill-opacity:1!important;opacity:1!important;'
  + 'vector-effect:non-scaling-stroke!important;filter:none!important;mask:none!important;clip-path:none!important}'
  + 'text,tspan{fill:#1d1d2b!important;stroke:none!important}image{display:none!important}';

// The same SVG with the outline style added as the first child of its root, or null when no root is found.
export function outlineSvg(text) {
  const body = text.replace(comments, ''), root = /<svg\b(?:[^>"']|"[^"]*"|'[^']*')*>/.exec(body);
  if (!root) return null;
  const tag = root[0], end = root.index + tag.length, style = `<style>${outlineStyle}</style>`;
  // An empty `<svg/>` gets a body so the style has somewhere to go.
  return tag.endsWith('/>') ? `${body.slice(0, root.index)}${tag.slice(0, -2)}>${style}</svg>${body.slice(end)}` : `${body.slice(0, end)}${style}${body.slice(end)}`;
}

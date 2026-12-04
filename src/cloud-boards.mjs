// `words` lets the interface word it in its own language; this module is also bundled into the worker, so it stays plain.
const englishTime = { recently: 'recently', now: 'just now', ago: (count, unit) => `${count} ${unit}${count === 1 ? '' : 's'} ago` };
export function relativeTime(value, now = Date.now(), words = englishTime) {
  const date = Date.parse(value);
  if (!Number.isFinite(date)) return words.recently;
  const seconds = Math.max(0, Math.floor((now - date) / 1000));
  if (seconds < 60) return words.now;
  for (const [unit, size] of [['year', 31536000], ['month', 2592000], ['day', 86400], ['hour', 3600], ['minute', 60]]) {
    if (seconds >= size) return words.ago(Math.floor(seconds / size), unit);
  }
}

// The interface's own words for relativeTime: catalog keys, translated where they are used.
export const agoForms = { year: ['{count} year ago', '{count} years ago'], month: ['{count} month ago', '{count} months ago'], day: ['{count} day ago', '{count} days ago'], hour: ['{count} hour ago', '{count} hours ago'], minute: ['{count} minute ago', '{count} minutes ago'] };

export function coverHue(id) {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return (hash >>> 0) % 360;
}

// Board links are /b/<board ID>: the app opens that board after sign-in, and Back returns to the boards home.
export const pageHash = pageId => `#page=${encodeURIComponent(pageId)}`;
export const boardPath = (id, pageId) => `/b/${encodeURIComponent(id)}${pageId == null ? '' : pageHash(pageId)}`;
export function boardFromPath(pathname) {
  const match = /^\/b\/([^/]+)\/?$/.exec(pathname);
  try { return match ? decodeURIComponent(match[1]) : null; } catch { return null; }
}
export const nodePath = (boardId, nodeId) => `${boardPath(boardId)}#node=${encodeURIComponent(nodeId)}`;
function fragmentId(hash, prefix) {
  if (typeof hash !== 'string' || hash.length > 1500 || hash.trim() !== hash || !hash.toLowerCase().startsWith(prefix)) return null;
  const encoded = hash.slice(prefix.length);
  if (!/^(?:[\w.!~*'()-]|%[\da-f]{2})+$/i.test(encoded)) return null;
  try { const id = decodeURIComponent(encoded); return id.length <= 120 ? id : null; } catch { return null; }
}
export const nodeFromHash = hash => fragmentId(hash, '#node=');
export const pageFromHash = hash => fragmentId(hash, '#page=');
// Sign-in may return only to a board link on this site, or to an agent's connection waiting for it.
export function signInReturn(value) {
  if (typeof value !== 'string' || /[\s\\]/.test(value)) return '/';
  if (value.length <= 2000 && /^\/oauth\/authorize\?[^#]*$/.test(value)) return value;
  const [path] = value.split('#', 1), hash = value.slice(path.length);
  if (!/^\/b\/[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/.test(path)) return '/';
  return !hash || nodeFromHash(hash) || pageFromHash(hash) ? value : '/';
}

export const accessNames = { private: 'Only invited people', link: 'Anyone with the link', everyone: 'Everyone who signs in' };
export const accessBadges = { private: 'Private', link: 'Link', everyone: 'Everyone' };
export const roleNames = { owner: 'Owner', edit: 'Can edit', view: 'Can view' };

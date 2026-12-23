import * as Y from 'yjs';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import { cardsFormat, lightForm, readCard } from '../src/board-cards.mjs';

// A board's document remembers every edit: a value that was replaced or removed stays as an empty record for as long
// as the document lives. On Dec 19 2026 the team's largest board held 82,000 live records and 156,000 dead ones, and
// took about 85 MiB of a room’s 128 MiB (measured in Node; about 50 MiB when rebuilt). Yjs cannot drop those records
// from a document in use, so the room rebuilds the document from its contents: the same maps and values, written once.
// A rebuilt document is a different document to Yjs. A tab that still holds the old one would merge all of it back, so
// every rebuild raises the board's epoch and the room lets in only tabs that hold the document of that epoch.
// A rebuild also makes a board's cards light (src/board-cards.mjs), which takes that board from 57 to 35 MiB.

const mb = 1024 * 1024, hour = 60 * 60 * 1000;
// What one record costs in memory, live or dead, and what a stored byte costs as a value: fitted to that board before
// and after a rebuild (238,690 records and 11.4 MiB stored took 84.6 MiB; 82,260 and 9.4 MiB took 50.9 MiB).
export const structBytes = 175, contentFactor = 4;
// A board below this many stored bytes is far from any limit and is left alone, and so is one with less than a
// quarter of its records left over from edits: a rebuild would free too little to be worth turning tabs away.
export const compactFrom = mb;
export const worthRebuilding = ({ structs, dead }) => dead * 4 >= structs;
// The owner hears of a board at half the room's memory that will not get smaller by itself. Past 80 MiB the document
// leaves generations less than half of their usual memory (room-memory.mjs memoryBudgetFor), and a rebuild waits for
// nothing and nobody: on Dec 21 2026 a board at about 86 MiB lost its room, and everybody's running generations, to
// one call with many references.
export const warnBytes = 64 * mb, urgentBytes = 80 * mb;
// At most one rebuild a day, and a week's pause after one that did not finish. Until a board is close to the limit, a
// rebuild also waits for three days after this code first opened it, while tabs from before epochs may still be about,
// and for an hour with no tab on the board, so that nobody loses what they did in a moment without a connection.
export const compactEvery = 24 * hour, diedWait = 7 * 24 * hour, legacyWait = 72 * hour, quietFor = hour;
// A release from before light cards cannot read them, nor show the runs a board keeps in files (run-archive.mjs). Both
// wait until none of its tabs has been on the board for a day, so a tab left open overnight still works in the morning,
// where the site asks to reload it. Until then this release can also be taken back. A board close to the limit does not
// wait for such tabs: one forgotten in the background, coming back every morning, would keep it there.
export const lightAfter = 24 * hour;
// Every map a board keeps. A document with anything else at its root is never rebuilt.
export const rootMaps = ['nodes', 'edges', 'groups', 'pages', 'sections', 'templates', 'runs', 'archive', 'meta'];

export class NotRebuildable extends Error {}

export const structCount = doc => { let count = 0; for (const structs of doc.store.clients.values()) count += structs.length; return count; };
export const memoryEstimate = (structs, storedBytes) => structs * structBytes + storedBytes * contentFactor;

// How much of the document is history. `dead` counts records of replaced and removed values.
export function weigh(doc, storedBytes) {
  let structs = 0, dead = 0;
  for (const list of doc.store.clients.values()) { structs += list.length; for (const struct of list) if (struct.deleted) dead++; }
  return { structs, dead, bytes: memoryEstimate(structs, storedBytes) };
}

// Whether a rebuild is due: `{ weight, light }` when it is, `{ wait }` with the reason when not. `sockets` are tabs
// attached to the room, asleep ones included; `tabsAt` is when a tab last joined or left, `first` when a release with
// epochs first opened the board, `oldTabsAt` when a tab from before light cards was last here, `hold` the time a failed
// attempt is not repeated before. A board close to the room's limit (`urgent`) is rebuilt under open tabs too: they are
// then told to open it anew. `light` says whether the rebuilt board has light cards; once it does, it always will.
export function compactionDue({ storedBytes, sockets, light = false, last = 0, hold = 0, first, oldTabsAt, tabsAt = 0, now }, weight) {
  if (storedBytes < compactFrom) return { wait: 'small' };
  if (now < hold || now - last < compactEvery) return { wait: 'rebuilt recently' };
  const measured = weight(), urgent = measured.bytes >= urgentBytes, lighten = !light && (urgent || now - (oldTabsAt ?? now) >= lightAfter), due = { weight: measured, light: light || lighten };
  if (!lighten && !worthRebuilding(measured)) return { wait: 'little history' };
  if (urgent) return { ...due, urgent: true };
  if (sockets) return { wait: 'tabs are attached' };
  if (now - tabsAt < quietFor) return { wait: 'tabs were here a moment ago' };
  if (now - (first ?? now) < legacyWait) return { wait: 'old tabs may return' };
  return due;
}

// One value as bytes, shared types included. Plain values use lib0's own encoding, the one Yjs stores them in, so
// undefined, NaN, binary data and key order all survive, which JSON would not keep.
const plainValue = 0, mapValue = 1, arrayValue = 2, textValue = 3;
function writeValue(encoder, value) {
  // A plain Map is a shared one that is not in a document yet.
  if (value instanceof Y.AbstractType || value instanceof Map) {
    if (value.constructor === Y.Map || value.constructor === Map) {
      encoding.writeUint8(encoder, mapValue); encoding.writeVarUint(encoder, value.size);
      for (const [key, item] of value) { encoding.writeVarString(encoder, key); writeValue(encoder, item); }
    } else if (value.constructor === Y.Array) {
      const items = value.toArray();
      encoding.writeUint8(encoder, arrayValue); encoding.writeVarUint(encoder, items.length);
      for (const item of items) writeValue(encoder, item);
    } else if (value.constructor === Y.Text) {
      const delta = value.toDelta();
      if (delta.some(part => part.insert instanceof Y.AbstractType)) throw new NotRebuildable('A text holds a shared type.');
      encoding.writeUint8(encoder, textValue); encoding.writeAny(encoder, delta);
    } else throw new NotRebuildable(`Unknown shared type ${value.constructor?.name}.`);
    return;
  }
  encoding.writeUint8(encoder, plainValue); encoding.writeAny(encoder, value);
}
function readValue(decoder) {
  const kind = decoding.readUint8(decoder);
  if (kind === plainValue) return decoding.readAny(decoder);
  if (kind === mapValue) { const map = new Y.Map(); for (let count = decoding.readVarUint(decoder); count > 0; count--) { const key = decoding.readVarString(decoder); map.set(key, readValue(decoder)); } return map; }
  if (kind === arrayValue) { const array = new Y.Array(), items = []; for (let count = decoding.readVarUint(decoder); count > 0; count--) items.push(readValue(decoder)); array.push(items); return array; }
  if (kind === textValue) { const text = new Y.Text(); text.applyDelta(decoding.readAny(decoder)); return text; }
  throw new NotRebuildable('Unknown value kind.');
}
const valueBytes = value => { const encoder = encoding.createEncoder(); writeValue(encoder, value); return encoding.toUint8Array(encoder); };
const sameBytes = (a, b) => { if (a.length !== b.length) return false; for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) return false; return true; };

// A card as a light one, if that reads exactly as the card does; otherwise as it is.
function lightBytes(entry) {
  const form = lightForm(entry);
  return valueBytes(form && sameBytes(valueBytes(readCard('', form)), valueBytes(readCard('', entry))) ? form : entry);
}

// The document's contents, entry by entry, as bytes that no longer refer to it: once taken apart, the old document can
// be let go before the new one is built, so the two never share the room's memory. With `light` the cards are light ones,
// and the board says so.
export function takeApart(doc, { light = false } = {}) {
  const roots = [];
  for (const [name, type] of doc.share) {
    const empty = type._start === null && !type._map.size;
    if (!rootMaps.includes(name)) { if (empty) continue; throw new NotRebuildable(`Unknown root ${name}.`); }
    if (type._start !== null) throw new NotRebuildable(`Root ${name} is not a map.`);
    const entries = [];
    for (const [key, value] of doc.getMap(name)) entries.push([key, light && name === 'nodes' ? lightBytes(value) : valueBytes(value)]);
    roots.push([name, entries]);
  }
  if (light) {
    let meta = roots.find(([name]) => name === 'meta')?.[1];
    if (!meta) roots.push(['meta', meta = []]);
    const mark = meta.find(([key]) => key === 'cards') || meta[meta.push(['cards']) - 1];
    mark[1] = valueBytes(cardsFormat);
  }
  return roots;
}

// Writes the contents into an empty document in one transaction: one author, no history.
export function rebuild(doc, roots, origin = 'compact') {
  doc.transact(() => {
    for (const [name, entries] of roots) { const map = doc.getMap(name); for (const [key, bytes] of entries) map.set(key, readValue(decoding.createDecoder(bytes))); }
  }, origin);
}

// Whether the document holds exactly these contents: the same roots, the same keys in each and, byte for byte, the
// same values and shared types.
export function holds(doc, roots) {
  const named = new Map(roots);
  for (const [name, type] of doc.share) if (!named.has(name) && (type._start !== null || type._map.size)) return false;
  for (const [name, entries] of roots) {
    const map = doc.getMap(name);
    if (map.size !== entries.length) return false;
    for (const [key, bytes] of entries) if (!map.has(key) || !sameBytes(valueBytes(map.get(key)), bytes)) return false;
  }
  return true;
}

// Which document a connecting tab holds, from the `epoch` it sends: none (a tab from before epochs), 'new' (a tab that
// has just opened and holds nothing) or the epoch it last synced in. True when the tab must not sync with this room.
export function staleEpoch(given, epoch) {
  if (given === null) return epoch > 0;
  if (given === 'new') return false;
  return !/^\d{1,9}$/.test(given) || Number(given) !== epoch;
}

export const megabytes = bytes => Math.round(bytes / mb);

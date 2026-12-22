import * as Y from 'yjs';
import { validLayer } from './layers.mjs';

// How a card (a node of a board) is kept in the shared document.
//
// At first every value of a card was a record of its own: `type`, `x`, `y`, `page`, `z`, and in a nested map one more for
// each field of its data. On Dec 22 2026 the team's largest board held 5,500 cards that way, and they took 38 of its 57
// MiB in a room and in every open tab. A light card is three records: the map, `at` with its place, and `card` with all
// the rest as one plain value:
//
//   at: [x, y]    card: { type, page?, z?, data }    stampAttachment?
//
// Whatever changes later is written beside `card` and counts instead of what is in it: `page`, `z`, and `data.<field>` for
// a field of the data. A field that is taken away is there as undefined. So two people who change different fields of one
// card at the same moment both keep their change, undo works field by field, and an edit sends only what it changed, all
// as before. The next rebuild of the document (cloud/compact.mjs) folds these changes into `card`.
//
// Boards become light when they are rebuilt, card by card, and new cards follow the board. Everything that reads or
// writes cards goes through this file, takes either form, and leaves a card in the form it has.
export const cardsFormat = 2;
export const hasLightCards = doc => doc.getMap('meta').get('cards') === cardsFormat;

const datum = 'data.', plainFields = ['type', 'page', 'z'];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const copy = value => structuredClone(value);
const defined = fields => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
const field = (entry, card, name) => entry.has(name) ? entry.get(name) : card[name];

export function cardType(entry) {
  const card = entry.get('card');
  return card ? field(entry, card, 'type') : entry.get('type');
}

// One field of a card's data, without reading the rest.
export function cardDatum(entry, name) {
  const card = entry.get('card');
  if (card) return entry.has(datum + name) ? entry.get(datum + name) : card.data[name];
  const data = entry.get('data');
  return data instanceof Y.Map ? data.get(name) : undefined;
}

// A card as the rest of the code knows it. Shared document fields only; editor-only ones (selection, measurements) are
// added by the caller's local copy. `data` is a new object, the values in it are the document's own.
export function readCard(id, entry) {
  const card = entry.get('card');
  let type, x, y, page, z, data;
  if (card) {
    [x, y] = entry.get('at') || [];
    data = { ...card.data };
    for (const key of entry.keys()) if (key.startsWith(datum)) {
      const name = key.slice(datum.length), value = entry.get(key);
      if (value === undefined) delete data[name]; else data[name] = value;
    }
    [type, page, z] = plainFields.map(name => field(entry, card, name));
  } else {
    [type, x, y, page, z] = ['type', 'x', 'y', 'page', 'z'].map(name => entry.get(name));
    data = entry.get('data').toJSON();
  }
  // An out-of-range layer from another replica falls back to the default instead of invalidating the board.
  return { id, type, position: { x, y }, data, ...(page === undefined ? {} : { page }), ...(validLayer(z) ? { z } : {}) };
}

// What is written beside a light card. `base` is what the card itself has there: taking that away has to be said.
function put(entry, name, value, base) {
  if (value !== undefined) entry.set(name, copy(value));
  else if (base !== undefined) entry.set(name, undefined);
  else entry.delete(name);
}

export function setCardDatum(entry, name, value) {
  const card = entry.get('card'), data = entry.get('data');
  if (card) put(entry, datum + name, value, card.data[name]);
  else if (value === undefined) data.delete(name);
  else data.set(name, copy(value));
}

function patchFields(map, next, before) {
  for (const key of new Set([...Object.keys(before), ...Object.keys(next)])) {
    if (same(next[key], before[key])) continue;
    if (next[key] === undefined) map.delete(key);
    else map.set(key, copy(next[key]));
  }
}

// `fields` are { type, x, y, page?, z?, stampAttachment? }.
export function createCard(map, id, fields, data, light) {
  const entry = new Y.Map();
  map.set(id, entry);
  if (!light) {
    const values = new Y.Map();
    patchFields(entry, fields, {}); entry.set('data', values); patchFields(values, data, {});
    return;
  }
  const { x, y, stampAttachment, ...rest } = fields;
  entry.set('at', [x, y]);
  entry.set('card', { ...defined(rest), data: copy(defined(data)) });
  if (stampAttachment) entry.set('stampAttachment', copy(stampAttachment));
}

// Writes what differs between two readings of a card, so whatever anyone else changed meanwhile stays.
export function patchCard(entry, fields, before, data, dataBefore) {
  const card = entry.get('card');
  if (!card) {
    patchFields(entry, fields, before);
    let values = entry.get('data');
    if (!values) { values = new Y.Map(); entry.set('data', values); }
    return patchFields(values, data, dataBefore);
  }
  const differs = name => !same(fields[name], before[name]);
  if (differs('x') || differs('y')) {
    const [x, y] = entry.get('at') || [];
    entry.set('at', [differs('x') ? fields.x : x, differs('y') ? fields.y : y]);
  }
  for (const name of plainFields) if (differs(name)) put(entry, name, fields[name], card[name]);
  if (differs('stampAttachment')) put(entry, 'stampAttachment', fields.stampAttachment);
  for (const name of new Set([...Object.keys(dataBefore), ...Object.keys(data)])) if (!same(data[name], dataBefore[name])) put(entry, datum + name, data[name], card.data[name]);
}

const writtenOut = new Set(['type', 'x', 'y', 'page', 'z', 'stampAttachment', 'data']);
// The same card with nothing beside it, as a plain Map of its keys; null for one a light card has no place for, which
// then stays as it is.
export function lightForm(entry) {
  if (!(entry instanceof Y.Map)) return null;
  const card = entry.get('card'), data = entry.get('data'), isPlain = map => [...map.values()].every(value => !(value instanceof Y.AbstractType));
  for (const key of entry.keys()) if (card ? !(key === 'at' || key === 'card' || key === 'stampAttachment' || plainFields.includes(key) || key.startsWith(datum)) : !writtenOut.has(key)) return null;
  if (card ? !isPlain(entry) : !(data instanceof Y.Map) || !isPlain(data)) return null;
  const { type, position, data: values } = readCard('', entry), z = card ? field(entry, card, 'z') : entry.get('z'), page = card ? field(entry, card, 'page') : entry.get('page'), stampAttachment = entry.get('stampAttachment');
  if (typeof type !== 'string' || !Number.isFinite(position.x) || !Number.isFinite(position.y)) return null;
  return new Map([['at', [position.x, position.y]], ['card', { ...defined({ type, page, z }), data: values }], ...(stampAttachment === undefined ? [] : [['stampAttachment', stampAttachment]])]);
}

// Shared types cannot move between documents, so a card for another one is made anew, in the form that document has.
export function copyCard(entry, light) {
  if (light) { const form = lightForm(entry); return form && new Y.Map(form); }
  if (!entry.get('card')) return null;
  const { type, position: { x, y }, page, z, data } = readCard('', entry), copied = new Y.Map(Object.entries(defined({ type, x, y, page, z, stampAttachment: entry.get('stampAttachment') })));
  copied.set('data', new Y.Map(Object.entries(data)));
  return copied;
}

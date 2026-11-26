import { imageName } from '../graph.mjs';
import { sectionContents } from './canvas.mjs';

// Several images download as one zip. Nov 26 2026: people downloaded results one by one, 468 in a week, and one person
// flipped through a run's slideshow to download 70 of them in half an hour.

// A file name from an image's name: no characters file systems refuse, one line, at most 100 characters.
export const fileBase = name => String(name ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
// The file an image downloads as: its original before a Resize, as the single Download does.
export const downloadAsset = node => node.data.unresized?.asset || node.data.asset;

// The images a download takes on this page: the whole selection when the chosen item is part of it, otherwise that
// item alone. A group gives its images in its own order and a section what it holds; each image counts once.
export function downloadTargets(page, id, measure) {
  const groups = page.groups || [], sections = page.sections || [], items = [...page.nodes, ...groups, ...sections];
  const chosen = items.find(item => item.id === id);
  if (!chosen) return [];
  const take = chosen.selected ? item => item.selected : item => item.id === id;
  const byId = new Map(page.nodes.map(node => [node.id, node])), found = new Map();
  const add = node => { if (node?.type === 'image' && downloadAsset(node) && !found.has(node.id)) found.set(node.id, node); };
  page.nodes.filter(take).forEach(add);
  for (const group of groups.filter(take)) for (const nodeId of group.nodeIds) add(byId.get(nodeId));
  const roots = new Set(sections.filter(take).map(section => section.id));
  if (roots.size) for (const nodeId of sectionContents(page, roots, measure).nodeIds) add(byId.get(nodeId));
  return [...found.values()];
}

// Names inside the zip: each image's own name, with (2), (3)… when two share one.
export function archiveEntries(nodes) {
  const used = new Set();
  return nodes.map(node => {
    const asset = downloadAsset(node), extension = asset.split('.').pop().toLowerCase(), base = fileBase(imageName(node)) || asset.replace(/\.[^.]+$/, '');
    let name = `${base}.${extension}`;
    for (let copy = 2; used.has(name.toLowerCase()); copy++) name = `${base} (${copy}).${extension}`;
    used.add(name.toLowerCase());
    return { id: node.id, asset, name };
  });
}

// Stored, not compressed: PNG, JPEG and WebP already are. Files are read a few at a time and each is added as soon as
// its turn comes, so the browser never holds every original and the zip at once.
export async function zipImages(entries, read, { parallel = 4 } = {}) {
  const { Zip, ZipPassThrough } = await import('three/examples/jsm/libs/fflate.module.js');
  const parts = [];
  let settle;
  const finished = new Promise((resolve, reject) => { settle = { resolve, reject }; });
  const zip = new Zip((error, chunk, final) => { if (error) settle.reject(error); else { parts.push(chunk); if (final) settle.resolve(); } });
  const reads = [];
  // A failed read stops the zip where it is awaited; the reads already started must not also report it unhandled.
  const start = index => { if (index < entries.length) { reads[index] = read(entries[index]); reads[index].catch(() => {}); } };
  for (let index = 0; index < parallel; index++) start(index);
  for (let index = 0; index < entries.length; index++) {
    const bytes = await reads[index];
    reads[index] = null; start(index + parallel);
    const file = new ZipPassThrough(entries[index].name);
    zip.add(file); file.push(bytes, true);
  }
  zip.end();
  await finished;
  return new Blob(parts, { type: 'application/zip' });
}

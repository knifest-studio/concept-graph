import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync } from 'three/examples/jsm/libs/fflate.module.js';
import { archiveEntries, downloadAsset, downloadTargets, fileBase, zipImages } from '../src/image-download.mjs';
import { plural, setLanguage } from '../src/i18n.mjs';

const image = (id, data = {}, extra = {}) => ({ id, type: 'image', position: { x: 0, y: 0 }, data: { asset: `${id}.png`, ...data }, ...extra });
const page = () => ({
  nodes: [
    image('a', { caption: 'Hero' }, { selected: true }), image('b', { caption: 'Hero' }), image('c', { caption: 'Side' }),
    image('d', { caption: 'Inside', asset: 'd.jpg' }, { position: { x: 1200, y: 1200 } }),
    { id: 'p', type: 'text', position: { x: 0, y: 0 }, data: { text: 'prompt' }, selected: true },
    image('r', { caption: 'Resized', asset: 'small.png', unresized: { asset: 'original.webp' } }),
  ],
  groups: [{ id: 'g', name: 'Run 1', nodeIds: ['c', 'b'], collapsed: true }],
  sections: [{ id: 's', name: 'Finals', x: 1100, y: 1100, width: 800, height: 800 }],
});

test('Download takes the chosen item, or the whole selection when the item is part of it', () => {
  const ids = (graph, id) => downloadTargets(graph, id).map(node => node.id);
  // A group alone gives its images in its own order; a section what it holds; a lone image itself.
  assert.deepEqual(ids(page(), 'g'), ['c', 'b']);
  assert.deepEqual(ids(page(), 's'), ['d']);
  assert.deepEqual(ids(page(), 'c'), ['c']);
  // The selection: images, groups and sections together, each image once, prompts left out.
  const graph = page(); graph.groups[0].selected = true; graph.sections[0].selected = true; graph.nodes[1].selected = true;
  assert.deepEqual(ids(graph, 'a'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(ids(graph, 'g'), ['a', 'b', 'c', 'd']);
  // An unselected item downloads alone even while something else is selected.
  assert.deepEqual(ids(graph, 'r'), ['r']);
  assert.deepEqual(ids(graph, 'missing'), []);
  assert.deepEqual(ids({ nodes: [image('x')] }, 'x'), ['x']);
});

test('zip entries keep image names, the original before a resize, and never repeat a name', () => {
  const nodes = page().nodes.filter(node => node.type === 'image');
  assert.equal(downloadAsset(nodes.at(-1)), 'original.webp');
  assert.deepEqual(archiveEntries(nodes).map(entry => entry.name), ['Hero.png', 'Hero (2).png', 'Side.png', 'Inside.jpg', 'Resized.webp']);
  assert.deepEqual(archiveEntries([image('n', { caption: 'a/b:c*?' }), image('m', { caption: 'A/B:C*?' })]).map(entry => entry.name), ['a b c.png', 'A B C (2).png']);
  assert.equal(fileBase(' line\none\t'), 'line one');
});

test('the zip holds every file byte for byte, stored, and reads only a few files at a time', async () => {
  const entries = Array.from({ length: 7 }, (_, index) => ({ asset: `${index}.png`, name: `Image ${index + 1}.png` }));
  let open = 0, most = 0;
  const read = async ({ asset }) => {
    open++; most = Math.max(most, open);
    await new Promise(resolve => setTimeout(resolve, 2));
    open--; return new Uint8Array([...asset].map(char => char.charCodeAt(0)).concat([0, 255]));
  };
  const blob = await zipImages(entries, read, { parallel: 3 });
  assert.equal(blob.type, 'application/zip');
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  assert.deepEqual(Object.keys(files), entries.map(entry => entry.name));
  assert.deepEqual([...files['Image 3.png']], [...'2.png'].map(char => char.charCodeAt(0)).concat([0, 255]));
  assert.ok(most <= 3, `at most 3 reads at once, saw ${most}`);
  // A failed read fails the zip once, with its own message.
  await assert.rejects(zipImages(entries, async ({ asset }) => { if (asset === '4.png') throw new Error('Could not download the images. Try again.'); return new Uint8Array([1]); }), /Could not download the images/);
});

test('download labels count images in Ukrainian forms', () => {
  setLanguage('uk');
  try {
    assert.equal(plural(2, 'Download {count} image', 'Download {count} images'), 'Завантажити 2 зображення');
    assert.equal(plural(5, 'Download {count} image', 'Download {count} images'), 'Завантажити 5 зображень');
    assert.equal(plural(21, 'Download all {count} image', 'Download all {count} images'), 'Завантажити всі 21 зображення');
    assert.equal(plural(12, 'Preparing {count} image…', 'Preparing {count} images…'), 'Готуємо 12 зображень…');
  } finally { setLanguage('en'); }
  assert.equal(plural(4, 'Download all {count} image', 'Download all {count} images'), 'Download all 4 images');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { collectInputs, validateGraph } from '../graph.mjs';
import { imageAssets } from '../src/image-edits.mjs';
import { objectInstruction, objectPromptData, staleObjectEdit } from '../src/object-edits.mjs';
import { nanoEditPrompt } from '../cloud/nano-banana.mjs';
import { gptImagePrompt } from '../cloud/gpt-image.mjs';
import { promptGenerators } from '../src/generator.mjs';
import { findThings, greyPng } from '../scripts/fake-sam3.mjs';
import { pngPixels } from '../cloud/png-frame.mjs';

const [source, mask, marked, base] = [1, 2, 3, 4].map(number => `${String(number).repeat(8)}-abcd-abcd-abcd-123456789abc.png`);
const edit = { action: 'move', source, mask, marked, base };
const graph = { nodes: [
  { id: 'i', type: 'image', position: { x: 0, y: 0 }, data: { asset: source, mask: { asset: mask, marked, base, source: base } } },
  { id: 'p', type: 'text', position: { x: 500, y: 0 }, data: objectPromptData(edit, { width: 2048, height: 2048 }) },
], edges: [{ id: 'e', source: 'i', target: 'p' }] };

test('object-edit prompts keep their file references and validate action, value, assets and node kind', () => {
  validateGraph(graph);
  assert.deepEqual(imageAssets(graph.nodes[1]), [source, mask, marked, base]);
  assert.equal(graph.nodes[1].data.nanoImageSize, '2K');
  for (const fields of [{ source: '../picture.png' }, { base: undefined }, { action: 'translate' }, { value: 'x'.repeat(301) },
    { mask: 'bad.png' }, { action: 'colour', base: undefined, value: 'red' }, { action: 'font', base: undefined, value: undefined }]) {
    const next = structuredClone(graph); Object.assign(next.nodes[1].data.objectEdit, fields);
    assert.throws(() => validateGraph(next), /Invalid object edit/);
  }
  const next = structuredClone(graph); next.nodes[1].data.task = 'describe';
  assert.throws(() => validateGraph(next), /Invalid object edit/);
});

test('object-edit prompts use their own mask even if the image’s painted mask went stale', () => {
  const request = nanoEditPrompt(graph, 'p');
  assert.deepEqual(request.images.map(image => image.asset), [base, marked]);
  assert.deepEqual(request.hard.images.map(image => image.asset), [base]);
  assert.equal(request.hard.mask, mask); assert.equal(request.hard.binary, true);
  assert.match(request.prompt, /marked copy showing the edit area in magenta/);
  assert.equal(graph.nodes[0].data.mask.source, base);
  const stale = structuredClone(graph); stale.nodes[0].data.asset = base;
  assert.throws(() => nanoEditPrompt(stale, 'p'), { message: staleObjectEdit });
  assert.throws(() => nanoEditPrompt({ ...graph, edges: [] }, 'p'), { message: staleObjectEdit });
});

test('other generators expose the object-edit reason and cannot run it', () => {
  const models = promptGenerators({ cloud: true, nano: { ready: true }, objectEdit: true }).models;
  assert.deepEqual(models.map(({ generator, disabled }) => [generator, disabled]), [['nano-banana', false], ['gpt-image', true], ['codex', true]]);
  assert.ok(models.slice(1).every(model => model.note === 'Object edits run on Nano Banana'));
  assert.throws(() => gptImagePrompt(graph, 'p'), /Object edits run on Nano Banana/);
  const codex = structuredClone(graph); delete codex.nodes[1].data.generator;
  assert.throws(() => collectInputs(codex, 'p'), /Object edits run on Nano Banana/);
});

test('six actions produce editable English instructions with the correct masked-area constraint', () => {
  assert.deepEqual(['font', 'colour', 'material', 'remove', 'move', 'custom'].map((action, index) => objectInstruction(action, ['Phudu Black', '#B8800C', 'chrome', undefined, undefined, 'Add a stripe.'][index])), [
    'Change the font of the text inside the masked area to Phudu Black. Keep the same words, size, position and colour, and keep everything outside the mask identical.',
    'Change the colour of the masked object to #B8800C. Keep its shape, texture, lighting and shading, and keep everything outside the mask identical.',
    "Change the material of the masked object to chrome. Keep its shape, pose and size, match the scene's lighting, and keep everything outside the mask identical.",
    'Remove the masked object and fill its area with the background that would be behind it. Keep everything outside the mask identical.',
    'The masked object was moved to a new place. Fill the blurred patch where it used to be with the background that belongs there, and blend the object at its new place naturally, with matching lighting and a contact shadow. Keep everything outside the mask identical.',
    'Add a stripe. Change only the masked area and keep everything outside it identical.',
  ]);
});

test('fake SAM selects the patch at a point or a disc, while keeping text segmentation', async () => {
  const sheet = greyPng(40, 40, (x, y) => (x > 4 && x < 12 && y > 4 && y < 12 || x > 24 && x < 32 && y > 20 && y < 32) ? 0 : 255);
  assert.equal((await findThings(sheet)).masks.length, 2);
  for (const [x, y] of [[6, 6], [18, 30]]) {
    const selected = await findThings(sheet, 3, [{ x, y, label: 1 }]), pixels = await pngPixels(selected.masks[0].png);
    assert.equal(selected.masks.length, 1);
    assert.equal(pixels.data[(y * 40 + x) * 4], 255);
    assert.equal(pixels.data[(24 * 40 + 28) * 4], 0);
  }
});

test('a MagicTouch category mask becomes the clicked object, whichever number marks it, and nothing when it fills the picture', async () => {
  const { objectMaskPixels } = await import('../src/object-edits.mjs');
  // 4×2: the object is category 1 on the right half.
  const categories = Uint8Array.from([0, 0, 1, 1, 0, 0, 1, 1]);
  const object = objectMaskPixels(categories, 4, 2, 3, 1);
  assert.deepEqual([...object].filter((_, i) => i % 4 === 0), [0, 0, 255, 255, 0, 0, 255, 255]);
  // Clicked the other category: it is the object instead (the model's numbering does not matter).
  assert.deepEqual([...objectMaskPixels(categories, 4, 2, 0, 0)].filter((_, i) => i % 4 === 0), [255, 255, 0, 0, 255, 255, 0, 0]);
  // One category everywhere: nothing was found.
  assert.equal(objectMaskPixels(new Uint8Array(8), 4, 2, 1, 1), null);
});

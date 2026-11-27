import test from 'node:test';
import assert from 'node:assert/strict';
import { extractConcept, plainConcept } from '../cloud/extract.mjs';

// Nov 27 2026: "extract boxes" found nothing on a sheet of three boxes, since SAM 3 wants the thing's name, not a request.
test('an Extract request becomes the short noun phrase SAM 3 looks for', async () => {
  assert.equal(plainConcept('extract boxes'), 'boxes');
  assert.equal(plainConcept('Cut out all the characters.'), 'characters');
  assert.equal(plainConcept('red car'), 'red car');
  assert.equal(plainConcept('extract'), 'extract');
  const asked = [];
  const gemini = text => async (url, init) => { asked.push({ url, body: JSON.parse(init.body) }); return Response.json({ outputs: [{ type: 'text', text }] }); };
  assert.equal(await extractConcept('вирізати персонажів', { key: 'k', endpoint: 'https://g.example', fetcher: gemini('"Character"\n') }), 'character');
  assert.match(asked[0].body.input[0].text, /вирізати персонажів/);
  assert.equal(asked[0].url, 'https://g.example/v1beta/interactions');
  // Without the key, or when Gemini answers something that is not a short name, the request is cleaned up instead.
  assert.equal(await extractConcept('extract boxes', { key: '', endpoint: 'https://g.example', fetcher: () => { throw new Error('no call'); } }), 'boxes');
  assert.equal(await extractConcept('extract boxes', { key: 'k', endpoint: 'https://g.example', fetcher: gemini('Sure! Here is the phrase: box.') }), 'boxes');
  assert.equal(await extractConcept('extract boxes', { key: 'k', endpoint: 'https://g.example', fetcher: async () => Response.json({ error: { code: 'unavailable' } }, { status: 503 }) }), 'boxes');
});

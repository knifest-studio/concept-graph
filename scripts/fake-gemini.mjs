// A stand-in for the Gemini Interactions API (POST /v1beta/interactions) for local Nano Banana tests.
// It answers in the documented response shape with a generated PNG and never contacts Google.
//
//   node fake-gemini.mjs            # listens on http://127.0.0.1:8788 (PORT=... to change)
//
// Put a word in the prompt to pick an answer:
//   [two]     two images            [text]   text only, no image (the run fails with the model's text)
//   [refuse]  HTTP 400 safety block [busy]   HTTP 429 rate limit
//   [billing] HTTP 402 billing not set up (pauses the key for everyone)
//   [error]   HTTP 500              [slow]   answers after 30 s (try Cancel)
// Any other model (the description model) answers with a short text.
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { imageSize, nanoModel, legacyNanoModel } from '../graph.mjs';
import { nanoImageTokens, nanoUpscaleTiers } from '../cloud/nano-banana.mjs';
import { picture, rgbPng, send } from './fake-image.mjs';

const port = Number(process.env.PORT) || 8788;

const pixels = image => image?.data && imageSize(Buffer.from(image.data, 'base64'));
const image = (mime, bytes) => ({ type: 'image', mime_type: mime, data: bytes.toString('base64') });
const dimensions = (width, height, tier) => {
  const scale = 1024 * parseInt(tier, 10) / Math.max(width, height);
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
};

function alphaPng(width, height, index) {
  const stride = 4 * width + 1, rows = Buffer.alloc(stride * height);
  const x = Math.round(width * (index === 2 ? .5 : .16)), w = Math.max(1, Math.round(width / 3));
  const top = Math.floor(height / 4), bottom = Math.floor(height * .76);
  const color = index === 2 ? [60, 170, 225, 255] : [230, 100, 145, 255];
  for (let y = top; y < bottom; y++) rows.fill(Buffer.from(color), y * stride + 1 + x * 4, y * stride + 1 + (x + w) * 4);
  return rgbPng(width, height, rows, 6);
}

// A valid one-component baseline JPEG: each 8×8 block encodes DC=0 and end-of-block. Comments exercise the large-response path.
function largeJpeg(width, height) {
  const marker = (id, bytes) => Buffer.concat([Buffer.from([255, id, (bytes.length + 2) >> 8, (bytes.length + 2) & 255]), bytes]);
  const frame = Buffer.from([8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0]);
  const lengths = [1, ...Array(15).fill(0)], bits = Math.ceil(width / 8) * Math.ceil(height / 8) * 2;
  const scan = Buffer.alloc(Math.ceil(bits / 8));
  if (bits % 8) scan[scan.length - 1] = (1 << (8 - bits % 8)) - 1;
  const comment = marker(254, Buffer.alloc(65532, 65));
  return Buffer.concat([Buffer.from([255, 216]), marker(219, Buffer.from([0, ...Array(64).fill(1)])), marker(192, frame),
    ...Array(96).fill(comment), marker(196, Buffer.from([0, ...lengths, 0, 0x10, ...lengths, 0])),
    marker(218, Buffer.from([1, 1, 0, 0, 63, 0])), scan, Buffer.from([255, 217])]);
}

export function fakeImages(body, input, prompt, count = 1) {
  const format = body.response_format || {}, task = body.generation_config?.image_config?.task;
  const sources = input.filter(item => item.type === 'image'), role = (item, value) => item.annotations?.some(a => a.type === 'image_metadata' && a.reference_type === value);
  const base = pixels(sources.find(item => role(item, 'base_image'))), mask = sources.find(item => role(item, 'mask')), selection = pixels(mask);
  if (mask && (mask.mime_type !== 'image/png' || !base || !selection || base.width !== selection.width || base.height !== selection.height
    || Buffer.from(mask.data, 'base64').subarray(0, 8).toString('hex') !== '89504e470d0a1a0a')) throw new Error('Expected a PNG mask matching the base dimensions.');
  if (format.background === 'transparent' && format.mime_type === 'image/jpeg') throw new Error('Transparent backgrounds require PNG.');
  const tier = format.image_size || (task === 'upscale' || task === 'svg_layering' ? '2K' : '1K');
  const render = (width, height, seed, alpha = false) => alpha ? image('image/png', alphaPng(width, height, 1))
    : tier === '8K' && format.mime_type !== 'image/png' ? image('image/jpeg', largeJpeg(width, height)) : image('image/png', picture(seed, width, height));
  if (task === 'upscale') {
    if (!sources.length || sources.length > 14 || input.length !== sources.length || format.aspect_ratio) throw new Error('Upscale takes 1–14 images and no aspect ratio or text.');
    return sources.map((source, i) => {
      const size = pixels(source);
      if (!size || !['2K', '4K', '8K'].includes(tier) || (tier === '8K' && nanoUpscaleTiers(8, size).length > 1)) throw new Error('8K needs at least a 2K input.');
      return render(...dimensions(size.width, size.height, tier), `upscale ${i}`);
    });
  }
  const [w, h] = (format.aspect_ratio || '1:1').split(':').map(Number), [width, height] = base ? [base.width, base.height]
    : format.image_size || task === 'svg_layering' ? dimensions(w, h, tier) : dimensions(w, h, '1K').map(x => Math.max(1, Math.round(x / 2)));
  if (prompt.startsWith('Decompose the layers in this image')) {
    return [render(width, height, prompt), image('image/png', alphaPng(width, height, 1)), image('image/png', alphaPng(width, height, 2))];
  }
  if (task === 'svg_layering' && count) {
    return [image('image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><g id="headline"><text x="20" y="60">Fake Gemini</text></g></svg>')), image('image/png', picture(prompt, width, height))];
  }
  return Array.from({ length: count }, (_, i) => render(width, height, `${prompt}#${i}#${Date.now()}`, format.background === 'transparent'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) createServer(async (request, response) => {
  if (request.method !== 'POST' || request.url !== '/v1beta/interactions') return send(response, 404, { error: { code: 'not_found', message: 'Only POST /v1beta/interactions is faked.' } });
  if (!request.headers['x-goog-api-key']) return send(response, 401, { error: { code: 'authentication', message: 'API key missing.' } });
  let body;
  try { const parts = []; for await (const part of request) parts.push(part); body = JSON.parse(Buffer.concat(parts).toString()); }
  catch { return send(response, 400, { error: { code: 'invalid_request', message: 'Body is not JSON.' } }); }
  const input = Array.isArray(body.input) ? body.input : [{ type: 'text', text: String(body.input || '') }];
  const prompt = input.filter(item => item.type === 'text').map(item => item.text).join('\n'), references = input.filter(item => item.type === 'image').length;
  const mode = ['two', 'text', 'refuse', 'busy', 'billing', 'error', 'slow'].find(word => prompt.includes(`[${word}]`)) || 'one';
  console.log(`${new Date().toISOString()} ${mode} · model ${body.model} · revision ${request.headers['api-revision'] || '-'} · ${prompt.length} chars · ${references} reference image(s) · store ${body.store}`);
  if (mode === 'refuse') return send(response, 400, { error: { code: 'safety', message: 'Request blocked due to safety violations (harmful content). Please modify your input and retry.' } });
  if (mode === 'busy') return send(response, 429, { error: { code: 'rate_limit_exceeded', message: 'Resource has been exhausted.' } });
  if (mode === 'billing') return send(response, 402, { error: { code: 'payment_required', message: 'Billing is not set up for this project.' } });
  if (mode === 'error') return send(response, 500, { error: { code: 'api_error', message: 'Internal error.' } });
  if (mode === 'slow') await new Promise(resolve => setTimeout(resolve, 30000));
  // FAKE_DELAY_MS makes every answer take that long, so progress and parallel runs can be watched.
  if (Number(process.env.FAKE_DELAY_MS) > 0) await new Promise(resolve => setTimeout(resolve, Number(process.env.FAKE_DELAY_MS)));
  if (response.destroyed) return;
  // Text models (descriptions) answer in words only.
  if (![nanoModel, legacyNanoModel].includes(body.model)) {
    const input_tokens = Math.ceil(prompt.length / 4) + references * 258, text = `A fake description of ${references} image(s): a centred subject on a soft gradient background, even light, calm mood.`;
    return send(response, 200, { id: `fake-${Date.now()}`, object: 'interaction', status: 'completed', model: body.model, created: new Date().toISOString(), updated: new Date().toISOString(),
      steps: [{ type: 'model_output', content: [{ type: 'text', text }] }], usage: { total_input_tokens: input_tokens, total_output_tokens: 40, total_thought_tokens: 120, total_tokens: input_tokens + 160 } });
  }
  let images;
  try { images = fakeImages(body, input, prompt, mode === 'two' ? 2 : mode === 'text' ? 0 : 1); }
  catch (error) { return send(response, 400, { error: { code: 'invalid_argument', message: error.message } }); }
  const count = images.length, input_tokens = Math.ceil(prompt.length / 4) + references * 1120;
  const task = body.generation_config?.image_config?.task, thinking = task === 'upscale' ? 0 : 380;
  const imageTokens = (nanoImageTokens[body.response_format?.image_size || (task ? '2K' : '1K')] || 1120) * images.filter(item => item.mime_type !== 'image/svg+xml').length;
  const text = count ? 'Here is the image.' : 'I can’t create that image. Try describing it differently.';
  send(response, 200, {
    id: `fake-${Date.now()}`, object: 'interaction', status: 'completed', model: body.model, created: new Date().toISOString(), updated: new Date().toISOString(),
    steps: [{ type: 'thought', summary: [{ type: 'text', text: 'Planning the composition.' }] }, { type: 'model_output', content: [{ type: 'text', text }, ...images] }],
    usage: { total_input_tokens: input_tokens, total_output_tokens: imageTokens + 12, total_thought_tokens: thinking, total_tokens: input_tokens + imageTokens + 12 + thinking,
      input_tokens_by_modality: [{ modality: 'text', tokens: Math.ceil(prompt.length / 4) }, ...(references ? [{ modality: 'image', tokens: references * 1120 }] : [])],
      output_tokens_by_modality: [...(count ? [{ modality: 'image', tokens: imageTokens }] : []), { modality: 'text', tokens: 12 }] },
  });
}).listen(port, '127.0.0.1', () => console.log(`Fake Gemini listening on http://127.0.0.1:${port}`));

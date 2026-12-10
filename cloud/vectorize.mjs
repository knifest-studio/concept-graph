import { baiduMaxTokens, baiduUsdPerThousand, runInputs, vectorizeOptions, vectorizerOf, vectorizers } from '../graph.mjs';
import { readBody } from './assets.mjs';
import { falHost, falQueue, falResultUrl, safeFalEndpoint } from './fal-queue.mjs';
import { base64, NanoError, variantRunTimeout } from './nano-banana.mjs';

export const maxVectorSvgBytes = 20 * 1024 * 1024;
export const vectorizePurpose = request => request.vectorizer === 'ideogram' ? 'vectorizeIdeogram' : 'vectorize';
export const vectorizeTimeout = (vectorizer, count) => vectorizer === 'baidu' ? 14 * 60 * 1000 : variantRunTimeout(count, 1);
export function vectorizeInputOrigin(value, endpoint = falHost) {
  try {
    const { protocol, origin } = new URL(value);
    if (protocol === 'https:' || (endpoint !== falHost && safeFalEndpoint(origin) === origin)) return origin;
  } catch {}
  return null;
}

export function vectorizeRequest(graph, nodeId) {
  const { target, images } = runInputs(graph, nodeId), vectorizer = vectorizerOf(target.data);
  return { vectorize: true, target, images, vectorizer, model: vectorizers[vectorizer], ...vectorizeOptions(target.data, vectorizer) };
}

export const vectorizeInput = (request, imageUrl) => ({
  image_url: imageUrl,
  ...(request.vectorizer === 'recraft-pro' ? { shape_stacking: request.vectorizeStacking } : {}),
  ...(request.vectorizer === 'ideogram' ? { mode: request.vectorizeDetail } : {}),
  ...(request.vectorizer === 'baidu' ? { max_tokens: baiduMaxTokens } : {}),
});

export function vectorizeCost(request, result) {
  const tokens = result?.output_tokens;
  return request.vectorizer === 'baidu' && Number.isSafeInteger(tokens) && tokens >= 0 ? tokens * baiduUsdPerThousand / 1000 : request.model.usd;
}

// Recraft and Baidu take a data URI. Encoding in chunks avoids holding the entire request in memory.
export function vectorizeBody(input, stream, byteLength) {
  const encoder = new TextEncoder(), { image_url, ...options } = input;
  const suffix = JSON.stringify(options).slice(1);
  let rest = new Uint8Array();
  const body = stream.pipeThrough(new TransformStream({
    start(controller) { controller.enqueue(encoder.encode('{"image_url":' + JSON.stringify(image_url).slice(0, -1))); },
    transform(value, controller) {
      const bytes = new Uint8Array(rest.length + value.length), end = bytes.length - bytes.length % 3;
      bytes.set(rest); bytes.set(value, rest.length);
      rest = bytes.slice(end);
      if (end) controller.enqueue(encoder.encode(base64(bytes.subarray(0, end))));
    },
    flush(controller) { controller.enqueue(encoder.encode(base64(rest) + '"' + (suffix === '}' ? suffix : ',' + suffix))); },
  }));
  if (typeof FixedLengthStream !== 'function') return body;
  // Keep the Content-Length header that fal sees with our other JSON requests.
  const fixed = new FixedLengthStream(encoder.encode(JSON.stringify(input)).length + 4 * Math.ceil(byteLength / 3));
  body.pipeTo(fixed.writable).catch(() => {});
  return fixed.readable;
}

export async function falVectorize({ key, endpoint, request, submit, signal, onQueued, onResult, fetcher = fetch }) {
  const linked = request.vectorizer === 'ideogram';
  const result = await falQueue({ key, endpoint, model: request.model.endpoint, signal, onQueued, fetcher, name: 'vectorizer',
    submit, encode: linked ? url => JSON.stringify(vectorizeInput(request, url))
      : reference => vectorizeBody(vectorizeInput(request, `data:${reference.mimeType};base64,`), reference.stream, reference.byteLength) });
  onResult(vectorizeCost(request, result));
  const file = linked ? result?.images?.[0] : result?.image;
  if (typeof file?.url !== 'string' || !falResultUrl(file.url, safeFalEndpoint(endpoint))) throw new NanoError('upstream', 'The vectorizer returned no downloadable SVG.');
  if (Number(file.file_size) > maxVectorSvgBytes) throw new NanoError('upstream', 'The vectorizer returned an SVG larger than 20 MiB.');
  return file.url;
}

export async function openVectorSvg(url, signal) {
  const response = await fetch(url, { signal, redirect: 'manual' });
  const length = Number(response.headers.get('Content-Length'));
  if (!response.ok || length > maxVectorSvgBytes) {
    await response.body?.cancel();
    throw new NanoError('upstream', response.ok ? 'The vectorizer returned an SVG larger than 20 MiB.' : 'Could not download the SVG from the vectorizer.');
  }
  // Content-Length only bounds decoded bytes when the response has no content encoding.
  const limit = length > 0 && !response.headers.get('Content-Encoding') ? length : maxVectorSvgBytes;
  return { response, limit };
}

export async function readVectorSvg(response, limit) {
  let bytes;
  try { bytes = await readBody(response, limit); }
  catch (cause) {
    if (cause.status !== 413) throw cause;
    throw new NanoError('upstream', limit === maxVectorSvgBytes ? 'The vectorizer returned an SVG larger than 20 MiB.' : 'The SVG download exceeded its declared file size.');
  }
  if (!hasSvgRoot(bytes)) throw new NanoError('upstream', 'The vectorizer returned a file that is not SVG.');
  return bytes;
}

export function hasSvgRoot(bytes) {
  // Only the preamble is needed here. The download remains available if resvg cannot draw it.
  let start = new TextDecoder().decode(bytes.subarray(0, 64 * 1024)).trimStart().replace(/^<\?xml\s[^?]*\?>\s*/, '');
  while (start.startsWith('<!--')) {
    const end = start.indexOf('-->', 4);
    if (end === -1) return false;
    start = start.slice(end + 3).trimStart();
  }
  return /^<svg(?=[\s/>])/.test(start);
}

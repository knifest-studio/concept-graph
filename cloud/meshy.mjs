import { NanoError } from './nano-banana.mjs';
import { maxModelBytes } from '../src/model-assets.mjs';
import { meshyCreditUsd } from '../src/model3d-generation.mjs';

// Meshy's own API v2 with the site's MESHY_API_KEY (https://docs.meshy.ai/en/api/v2, read 2026-12-04). A create answers
// 202 with the task; GET /tasks/{id} is polled after its Retry-After (5 s when missing) until SUCCEEDED, FAILED or
// CANCELED. A finished task reports `consumed_credits` (0 when it failed: Meshy refunds it) and its signed result links,
// which stop working three days after it finished (Text to 3D reports no expiry but deletes its files then too), so results
// are copied to R2 at once. DELETE refunds a PENDING task.
// Errors are { type, code, message } (https://docs.meshy.ai/en/api/v2/errors). Pro allows 20 requests a second and 10
// tasks at once.
const defaultEndpoint = 'https://api.meshy.ai/openapi/v2', defaultPollMs = 5000, maxAttempts = 5, maxWaitMs = 14 * 60 * 1000;
// Create routes the site uses (https://docs.meshy.ai/api/v2/llms-full.txt, read 2026-12-04).
const meshyRoutes = ['image-to-3d', 'multi-image-to-3d', 'text-to-3d', 'remesh', 'model-edit', 'retexture', 'rigging', 'rigging/check', 'animations', 'text-to-motion', 'uv-unwrap', 'print/split', 'print/repair', 'print/analyze', 'relief', 'convert'];
// The card keeps a finished task's ID, finish time and type, so a later tool can start from it.
export const meshyTaskOf = (task, id) => ({ id: token(task.id) && /^[\w-]{1,64}$/.test(task.id) ? task.id : id, at: Number.isSafeInteger(task.finished_at) ? task.finished_at : Date.now(),
  ...(typeof task.type === 'string' && /^[a-z0-9-]{1,40}$/.test(task.type) ? { kind: task.type } : {}) });
const finished = ['SUCCEEDED', 'FAILED', 'CANCELED'];
const token = value => typeof value === 'string' && value.trim();

// Tests and the local stand (scripts/fake-meshy.mjs) may point MESHY_ENDPOINT at this machine only.
export function meshyEndpoint(override) {
  try {
    const url = new URL(override);
    if (['http:', 'https:'].includes(url.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && !url.username && !url.password) return url.origin + '/openapi/v2';
  } catch {}
  return defaultEndpoint;
}

// Result links carry no key (Meshy's examples use assets.meshy.ai). As for fal, any credential-free HTTPS host is taken:
// a stricter list would strand a paid result if Meshy moved its files. A local stand may serve its own.
function resultUrl(value, endpoint) {
  if (!token(value)) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password && ((url.protocol === 'https:' && !url.port) || (endpoint !== defaultEndpoint && url.origin === new URL(endpoint).origin));
  } catch { return false; }
}

function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, ms);
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    signal.addEventListener('abort', abort, { once: true });
  });
}
// Retry-After in seconds or as a date; `fallback` when missing, kept within a few seconds to a minute.
function afterMs(value, fallback) {
  const ms = value && /^\d+$/.test(value) ? Number(value) * 1000 : value ? Date.parse(value) - Date.now() : NaN;
  return Math.min(60000, Math.max(1000, Number.isFinite(ms) ? ms : fallback));
}

export const meshyMessages = Object.freeze({
  credits: 'The Meshy account is out of credits. Ask the site owner to top it up.',
  limit: 'The Meshy key has reached its credit limit. Ask the site owner to raise it.',
  plan: 'The site’s Meshy plan doesn’t allow this request. Ask the site owner to check it.',
  key: 'Meshy rejected the site’s key. Ask the site owner to check MESHY_API_KEY.',
  rate: 'Meshy is getting too many requests. Try again in a minute.',
  busy: 'Meshy is already running as many tasks as the site’s plan allows. Try again in a few minutes.',
  download: 'Meshy could not download the input. Try again.',
  file: 'Meshy could not read the input file.',
  moderation: 'Meshy’s content filter blocked this input.',
  task: 'Meshy no longer has the source model’s task.',
  complex: 'Meshy found this image too complex to turn into 3D. Try a simpler image.',
  timeout: 'Meshy took too long and refunded the task. Try again.',
  convert: 'Meshy made the model but could not convert it. Try again.',
  cancelled: 'The Meshy task was cancelled.',
  down: 'Meshy is not answering right now. Try again in a few minutes.',
  unsafe: 'Meshy returned an unsafe or missing model or poster URL.',
  watertight: 'Edit needs a closed (watertight) model without a texture.',
  shape: 'Meshy found no change of shape to make. Describe a part to add, remove or reshape.',
  uv: 'Meshy can’t keep this model’s UVs. Choose UVs: Auto or New.',
  rigFaces: 'Rigging takes up to 380,000 triangles. Optimize or Remesh the model first.',
  splitTexture: 'Meshy couldn’t keep the texture on the parts. Turn off Keep texture.',
});
const detail = value => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, 200) : '';
const meshyError = (kind, message, code) => Object.assign(new NanoError(kind, message), code ? { code } : {});
const other = (kind, message, code) => meshyError(kind, `Meshy: ${detail(message) || 'The request failed. Try again.'}`, code);

// A refused request created no task. Billing and key errors pause the key for everyone (cloud/directory.mjs pauseKey).
export function meshyRequestError(status, body) {
  const code = typeof body?.code === 'string' ? body.code : '';
  if (code === 'insufficient_credits' || (status === 402 && !code)) return meshyError('billing', meshyMessages.credits, code);
  if (code === 'credit_limit_reached') return meshyError('billing', meshyMessages.limit, code);
  if (code === 'plan_upgrade_required') return meshyError('billing', meshyMessages.plan, code);
  if (status === 401 || code.startsWith('api_key_') || ['ip_not_authorized', 'team_access_denied', 'access_denied'].includes(code)) return meshyError('key', meshyMessages.key, code);
  if (code === 'rate_limit_exceeded') return meshyError('busy', meshyMessages.rate, code);
  if (status === 429) return meshyError('busy', meshyMessages.busy, code);
  if (code === 'input_download_failed') return meshyError('bad_request', meshyMessages.download, code);
  if (code === 'input_file_invalid') return meshyError('bad_request', /watertight|texture/i.test(body?.message || '') ? meshyMessages.watertight : meshyMessages.file, code);
  if (/380,?000|too many (faces|triangles)/i.test(body?.message || '')) return meshyError('bad_request', meshyMessages.rigFaces, code);
  if (code.startsWith('moderation_blocked')) return meshyError('bad_request', meshyMessages.moderation, code);
  if (code.startsWith('input_task_')) return meshyError('bad_request', meshyMessages.task, code);
  if (status >= 500) return meshyError('upstream', meshyMessages.down, code);
  return other(status >= 400 && status < 500 ? 'bad_request' : 'upstream', body?.message, code);
}

// A task that ended without a result (https://docs.meshy.ai/en/api/v2/errors#task-error-codes).
export function meshyTaskError(task) {
  if (task?.status === 'CANCELED') return meshyError('upstream', meshyMessages.cancelled);
  const { type, code, message } = task?.task_error || {};
  if (typeof code === 'string' && code.startsWith('moderation_blocked')) return meshyError('bad_request', meshyMessages.moderation, code);
  if (code === 'image_too_complex') return meshyError('bad_request', meshyMessages.complex, code);
  if (type === 'timeout' || ['timeout', 'queue_timeout'].includes(code)) return meshyError('busy', meshyMessages.timeout, code);
  if (code === 'format_conversion_failed') return meshyError('upstream', meshyMessages.convert, code);
  if (code === 'model_edit_no_shape_edit') return meshyError('bad_request', meshyMessages.shape, code);
  if (['model_missing_uv', 'model_insufficient_uv'].includes(code)) return meshyError('bad_request', meshyMessages.uv, code);
  if (code === 'textured_split_refused') return meshyError('bad_request', meshyMessages.splitTexture, code);
  if (code === 'provider_content_refused') return meshyError('bad_request', meshyMessages.moderation, code);
  return other(type === 'invalid_input' ? 'bad_request' : 'upstream', message || 'The task failed. Try again.', code);
}

// The run's message when a model is too big for the board (cloud/model3d.mjs keeps 80 MB): Ultra 4K can reach about
// 10M faces and 490 MB (https://docs.meshy.ai/en/api/v2/image-to-3d), more than a board can show.
export function meshyTooLarge(applied = {}) {
  if (applied.meshOptimize !== false) return 'The model is over 80 MB, the board’s limit. Lower the polycount or the texture resolution.';
  if (applied.meshDetail === '4k') return 'The high-poly model is over 80 MB, the board’s limit. Use Ultra 2K or turn on Optimize.';
  if (applied.meshDetail === '2k') return 'The high-poly model is over 80 MB, the board’s limit. Use Standard detail or turn on Optimize.';
  return 'The model is over 80 MB, the board’s limit. Turn on Optimize.';
}

// Create, wait and download are separate so the room can release its image memory once the task is created.
export function meshyClient({ key, endpoint: override, signal = AbortSignal.timeout(maxWaitMs), fetcher = fetch }) {
  // A key pasted with a stray space or line break is still the key.
  const endpoint = meshyEndpoint(override), headers = { Authorization: `Bearer ${String(key || '').trim()}` };
  async function request(path, options = {}) {
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted();
      const response = await fetcher(endpoint + path, { ...options, headers: { ...headers, ...options.headers }, redirect: 'manual', signal });
      const body = await response.json().catch(() => null);
      if (response.ok) return { body, after: response.headers.get('Retry-After') };
      signal.throwIfAborted();
      const error = meshyRequestError(response.status, body);
      // Only a 429 surely made no task. Network failures, 5xx and unreadable answers may have, so they are not sent again.
      if (response.status !== 429 || attempt + 1 === maxAttempts) throw error;
      await delay(afterMs(response.headers.get('Retry-After'), 1000 * 2 ** attempt), signal);
    }
  }
  // Deleting a task Meshy has not started refunds it; one already running answers 409 and is paid.
  async function cancel(id) {
    try {
      const response = await fetcher(`${endpoint}/tasks/${encodeURIComponent(id)}`, { method: 'DELETE', headers, redirect: 'manual', signal: AbortSignal.timeout(10000) });
      await response.body?.cancel();
      return response.ok;
    } catch { return false; }
  }

  return {
    // `kind`: the create route, such as image-to-3d, text-to-3d (https://docs.meshy.ai/en/api/v2/text-to-3d), remesh
    // (https://docs.meshy.ai/en/api/v2/remesh) or a Meshy tool's (src/meshy-tools.mjs).
    async create(kind, input) {
      if (!meshyRoutes.includes(kind)) throw new Error('Unknown Meshy task.');
      const { body } = await request('/' + kind, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
      if (!token(body?.id)) throw new NanoError('upstream', 'Meshy returned no task ID.');
      return body.id;
    },
    // The task once it has succeeded, with `onCost` given its charge in dollars; a task that ended otherwise throws.
    async task(id, onCost) {
      let status;
      try {
        for (;;) {
          const { body: task, after } = await request('/tasks/' + encodeURIComponent(id));
          status = task?.status;
          if (finished.includes(status)) {
            const credits = task.consumed_credits;
            if (Number.isFinite(credits) && credits >= 0) onCost?.(Math.round(credits * meshyCreditUsd * 10000) / 10000);
            else if (status !== 'SUCCEEDED') onCost?.(0);
            if (status !== 'SUCCEEDED') throw meshyTaskError(task);
            return task;
          }
          await delay(afterMs(after, defaultPollMs), signal);
        }
      } catch (cause) {
        // A run stopped while Meshy still queues the task takes it back, so the person isn't charged for it.
        if (signal.aborted && status === 'PENDING' && await cancel(id)) onCost?.(0);
        throw cause;
      }
    },
    // The finished task's model in `format` (a GLB stores quads as triangles, so quad runs keep the FBX), its poster, and
    // the task itself for a later tool.
    async wait(id, onCost, { format = 'glb' } = {}) {
      const task = await this.task(id, onCost), urls = task.output?.model_urls || {}, url = urls[format] || urls.glb, thumbnail = task.output?.thumbnail_url ?? undefined;
      if (!resultUrl(url, endpoint) || (thumbnail !== undefined && !resultUrl(thumbnail, endpoint))) throw new NanoError('upstream', meshyMessages.unsafe);
      return { url, ...(thumbnail ? { thumbnail } : {}), meshyTask: meshyTaskOf(task, id) };
    },
    // Whether a result link may be downloaded (see resultUrl).
    safe: url => resultUrl(url, endpoint),
    // Meshy's animation library, free (https://docs.meshy.ai/api/v2/animation#list-animations).
    async library({ search } = {}) {
      const query = typeof search === 'string' && search.trim() ? '?search=' + encodeURIComponent(search.trim().slice(0, 100)) : '';
      const { body } = await request('/animations/library' + query);
      if (!Array.isArray(body)) throw new NanoError('upstream', 'Meshy returned no animation library.');
      return body;
    },
    // `tooLarge` stops a model over the board's limit with that message, before or while it downloads.
    async file(url, { tooLarge } = {}) {
      if (!resultUrl(url, endpoint)) throw new NanoError('upstream', meshyMessages.unsafe);
      const response = await fetcher(url, { signal });
      if (!response.ok) { await response.body?.cancel(); throw new NanoError('upstream', 'Could not download the Meshy model or poster. Try again.'); }
      if (!tooLarge || !response.body) return response;
      if (Number(response.headers.get('Content-Length')) > maxModelBytes) { await response.body.cancel(); throw new NanoError('bad_request', tooLarge); }
      let total = 0;
      const counted = response.body.pipeThrough(new TransformStream({ transform(chunk, controller) {
        total += chunk.byteLength;
        if (total > maxModelBytes) controller.error(new NanoError('bad_request', tooLarge)); else controller.enqueue(chunk);
      } }));
      return new Response(counted, { status: response.status, headers: response.headers });
    },
  };
}

import { NanoError } from './nano-banana.mjs';

const defaultEndpoint = 'https://openapi.tripo3d.ai/v3', pollMs = 2000, maxAttempts = 5, maxWaitMs = 14 * 60 * 1000;
const terminal = ['failed', 'cancelled', 'banned', 'expired'];
const token = value => typeof value === 'string' && value.trim();

function tripoEndpoint(override) {
  try {
    const url = new URL(override);
    if (['http:', 'https:'].includes(url.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && !url.username && !url.password) return url.origin + '/v3';
  } catch {}
  return defaultEndpoint;
}

function resultUrl(value, endpoint) {
  if (!token(value)) return false;
  try {
    const url = new URL(value);
    return !url.username && !url.password && ((url.protocol === 'https:' && !url.port && /\.tripo3d\.(ai|com)$/.test(url.hostname))
      || (endpoint !== defaultEndpoint && url.origin === new URL(endpoint).origin));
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

const detail = value => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, 200) : '';
const tripoError = (kind, message) => new NanoError(kind, `Tripo API: ${detail(message) || 'The request failed. Try again.'}`);
function requestError(status, body) {
  const { code, message } = body || {};
  if (code === 2010 || status === 402) return new NanoError('billing', 'Tripo API is out of credits. Top up at developers.tripo3d.ai.');
  if ([1004, 2008].includes(code)) return tripoError('bad_request', message);
  if ([2, 1002].includes(code) || [401, 403].includes(status)) return new NanoError('key', 'Tripo API rejected the site’s key. Ask the site owner to check TRIPO_API_KEY.');
  if (status === 429 || [1007, 2000].includes(code)) return tripoError('busy', message);
  return tripoError(status === 400 ? 'bad_request' : 'upstream', message);
}

// Upload, create and query are separate so the room can release its image memory lease before creating or polling.
export function tripoClient({ key, endpoint: override, signal = AbortSignal.timeout(maxWaitMs), fetcher = fetch }) {
  const endpoint = tripoEndpoint(override), headers = { Authorization: `Bearer ${key}` };
  async function request(path, options = {}) {
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted();
      const response = await fetcher(endpoint + path, { ...options, headers: { ...headers, ...options.headers }, redirect: 'manual', signal });
      const body = await response.json().catch(() => null);
      if (response.ok && body?.code === 0) return body.data;
      signal.throwIfAborted();
      const error = requestError(response.status, body);
      // Retry only a definite throttling rejection. Network failures, 5xx and unreadable create replies may already have created a task.
      if (error.kind !== 'busy' || !(response.status === 429 || response.ok) || attempt + 1 === maxAttempts) throw error;
      const after = response.headers.get('Retry-After'), reset = response.headers.get('X-RateLimit-Reset');
      const ms = after && /^\d+$/.test(after) ? Number(after) * 1000 : after ? Date.parse(after) - Date.now() : reset ? Number(reset) * 1000 - Date.now() : NaN;
      await delay(Number.isFinite(ms) ? Math.min(Math.max(0, ms), maxWaitMs) : 1000 * 2 ** attempt, signal);
    }
  }
  async function createTask(path, input) {
    const data = await request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
    if (!token(data?.task_id)) throw new NanoError('upstream', 'Tripo API returned no task ID.');
    return data.task_id;
  }

  return {
    // https://developers.tripo3d.ai/en/docs/files
    async upload(bytes, mimeType) {
      if (!['image/png', 'image/jpeg'].includes(mimeType) || !bytes?.byteLength || bytes.byteLength > 20 * 1024 * 1024) throw new NanoError('bad_request', 'Tripo API needs PNG or JPEG images up to 20 MB each.');
      const body = new FormData();
      body.set('file', new Blob([bytes], { type: mimeType }), mimeType === 'image/png' ? 'view.png' : 'view.jpg');
      const data = await request('/files', { method: 'POST', body });
      if (!token(data?.file_token)) throw new NanoError('upstream', 'Tripo API returned no file token.');
      return data.file_token;
    },
    // https://developers.tripo3d.ai/en/docs/generation-multiview-to-model/p
    create: input => createTask('/generation/multiview-to-model', input),
    // https://developers.tripo3d.ai/en/docs/mesh-decimate.md
    decimate: input => createTask('/mesh/decimate', input),
    // https://developers.tripo3d.ai/en/docs/task-lifecycle and https://developers.tripo3d.ai/en/docs/task-query
    // Tripo documents no cancel endpoint. An aborted board run stops polling and retains the accepted task's estimate.
    async wait(taskId, onCost) {
      for (;;) {
        const task = await request('/tasks/' + encodeURIComponent(taskId));
        const status = task?.status, failed = terminal.includes(status);
        if (status === 'success' || failed) {
          const credits = task.credits_consumed;
          if (Number.isFinite(credits) && credits >= 0) onCost?.(credits / 100);
          else if (failed) onCost?.(0); // A terminal remote failure releases frozen credits per Tripo's billing guide.
          if (failed) throw tripoError(status === 'banned' || task.error_code === 2008 ? 'bad_request' : 'upstream', task.error_message || `The task ended with status ${status}.`);
          const { model_url: url, rendered_image_url: thumbnail } = task.output || {};
          if (!resultUrl(url, endpoint) || (thumbnail != null && !resultUrl(thumbnail, endpoint))) throw new NanoError('upstream', 'Tripo API returned an unsafe or missing model or poster URL.');
          return { url, thumbnail };
        }
        await delay(pollMs, signal);
      }
    },
    async file(url) {
      if (!resultUrl(url, endpoint)) throw new NanoError('upstream', 'Tripo API returned an unsafe or missing model or poster URL.');
      const response = await fetcher(url, { redirect: 'manual', signal });
      if (!response.ok) { await response.body?.cancel(); throw new NanoError('upstream', 'Could not download the Tripo model or poster. Try again.'); }
      return response;
    },
  };
}

import { runInputs } from '../graph.mjs';
import { mp4Info } from '../src/video-assets.mjs';
import { maxMocapBytes, mocapInput, mocapReasons, resolveMocap } from '../src/mocap-generation.mjs';
import { NanoError, nanoSettings } from './nano-banana.mjs';

// AIMoCap's API, read 2026-12-04 from https://aimocap.net/docs/api-reference: Bearer key, every JSON answer wraps its
// payload in { data }. A job is created, its clip PUT to the returned presigned uploadUrl, then complete-upload admits it
// (checking the file, trim, plan limits and credit; a refusal there consumes nothing), and it is polled until it ends.
const defaultEndpoint = 'https://aimocap.net', pollMs = 5000, slowPollMs = 10000, slowAfterMs = 2 * 60 * 1000, pollFailures = 3;
const token = value => typeof value === 'string' && value.trim() && value.length <= 200;

// The key only goes to AIMoCap or an explicit loopback fake (scripts/fake-aimocap.mjs, tests).
export function mocapEndpoint(override) {
  try {
    const url = new URL(override);
    if (['http:', 'https:'].includes(url.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && !url.username && !url.password) return url.origin;
  } catch {}
  return defaultEndpoint;
}
// Upload and result links point at AIMoCap's storage, whose host the docs leave open: any https URL without credentials,
// or the loopback fake's own origin. The key never goes to them.
const fileUrl = (value, endpoint) => {
  if (typeof value !== 'string' || value.length > 4000) return false;
  try { const url = new URL(value); return !url.username && !url.password && ((url.protocol === 'https:' && !url.port) || (endpoint !== defaultEndpoint && url.origin === endpoint)); }
  catch { return false; }
};

export async function mocapStatus(user, env, directory) {
  const configured = typeof env.AIMOCAP_API_KEY === 'string' && !!env.AIMOCAP_API_KEY.trim(), allowed = await directory.model3dAllowed(user.email);
  if (!configured || !allowed) return { configured, allowed };
  const { dailyImages, monthlyUsd } = nanoSettings(env), { usedToday, teamSpentUsd, paused } = await directory.nanoUsage(user.email);
  return { configured, allowed, dailyImages, usedToday, monthlyUsd, teamSpentUsd: Math.round(teamSpentUsd * 100) / 100, ...(paused?.aimocap ? { paused: paused.aimocap } : {}) };
}

export function mocapRequest(graph, nodeId) {
  const { target, videos } = runInputs(graph, nodeId), resolved = resolveMocap(target, videos);
  if (resolved.blocked) throw new NanoError('bad_request', resolved.issues[0].reason);
  return { mocap: true, target, images: [], videos, resolved };
}

// Checked before anything is reserved. The stored file decides its size, and its length when the card never learned it
// (read from the MP4's moov box with ranged reads), so the estimate and the 30-second cut match what AIMoCap will bill.
export async function mocapSourceProblem(request, files) {
  const { source } = request.resolved, key = `assets/${source.asset}`, object = await files.head(key);
  if (!object) return `The video “${source.label}” is missing from storage.`;
  if (object.size > maxMocapBytes) return mocapReasons.size;
  let duration = source.duration;
  if (!(duration > 0)) {
    const read = async (offset, length) => { const part = await files.get(key, { range: { offset, length: Math.max(1, Math.min(length, object.size - offset)) } }); return part ? new Uint8Array(await part.arrayBuffer()) : new Uint8Array(); };
    try { ({ duration } = await mp4Info(read, object.size)); } catch {}
  }
  request.resolved = resolveMocap(request.target, [{ ...source, bytes: object.size, ...(duration > 0 ? { duration } : {}) }]);
}

// Error codes from the docs, at create or complete-upload time. The body's shape is not documented, so a code is looked
// for where APIs usually put one, then anywhere in the body. Messages are fixed text: nothing from the answer (which may
// echo the upload link) reaches the shared run record.
export const mocapErrors = Object.freeze({
  export_fps_invalid: ['bad_request', 'Mocap doesn’t take this frame rate. Choose 24, 30, 60 or 120 fps.'],
  mocap_type_invalid: ['bad_request', 'Mocap doesn’t take this body setting. Choose Full body or Upper body.'],
  api_target_ids_required: ['config', 'The mocap service needs a skeleton target. Ask the site owner.'],
  api_target_unsupported: ['config', 'The mocap account can’t use the default skeleton. Ask the site owner.'],
  api_source_duration_invalid: ['bad_request', 'Mocap couldn’t read how long this clip is. Try another MP4.'],
  api_duration_limit_exceeded: ['bad_request', 'Mocap takes clips up to 30 seconds.'],
  api_file_size_limit_exceeded: ['bad_request', 'Mocap takes videos up to 50 MB.'],
  api_trim_range_invalid: ['bad_request', 'Mocap couldn’t use this part of the clip. Try another video.'],
  api_concurrency_limit_exceeded: ['busy', 'Mocap is busy with other clips. Try again in a minute.'],
  // Billing and key errors pause the key for everyone for a while (cloud/directory.mjs pauseKey).
  api_plan_inactive: ['billing', 'The mocap plan isn’t active. Ask the site owner to renew it.'],
  insufficient_api_v_credits: ['billing', 'The mocap account is out of credit. Ask the site owner to top it up.'],
});
export const mocapKeyError = 'The mocap key is not valid. Ask the site owner.';
const codes = Object.keys(mocapErrors);
export function mocapErrorCode(body) {
  const places = [body?.error?.code, body?.code, body?.errorCode, body?.error_code, body?.error, body?.data?.code, body?.data?.errorCode, body?.data?.error?.code, body?.data?.error, body?.message, body?.error?.message];
  for (const value of places) if (typeof value === 'string' && codes.includes(value.trim())) return value.trim();
  let text = '';
  try { text = JSON.stringify(body ?? '').slice(0, 20000); } catch {}
  return codes.find(code => text.includes(code));
}
export function mocapError(status, body) {
  const code = mocapErrorCode(body);
  if (code) return new NanoError(...mocapErrors[code]);
  if ([401, 403].includes(status)) return new NanoError('key', mocapKeyError);
  if (status === 402) return new NanoError(...mocapErrors.insufficient_api_v_credits);
  if (status === 429) return new NanoError(...mocapErrors.api_concurrency_limit_exceeded);
  return new NanoError(status >= 400 && status < 500 ? 'bad_request' : 'upstream', status ? 'The mocap service refused the request. Try again.' : 'The mocap service sent an unreadable answer. Try again.');
}
// A job that ended without a result: its own code when it has a known one. AIMoCap gives such a job's v-credit back
// (its API ledger showed job_consume -3 then job_refund +3 for an untrackable clip on 2026-12-04), so it costs nothing.
function jobError(job, status) {
  const code = mocapErrorCode(job);
  const error = code ? new NanoError(...mocapErrors[code]) : new NanoError('upstream', status === 'failed' ? 'Mocap couldn’t track this clip. Try a clip with one person fully in view.' : 'The mocap job was cancelled on the mocap service.');
  return Object.assign(error, { refunded: true });
}

function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, ms);
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    signal?.addEventListener('abort', abort, { once: true });
  });
}

export function aimocapClient({ key, endpoint: override, signal, fetcher = fetch, poll = pollMs, slowPoll = slowPollMs }) {
  // A key pasted with a stray space or line break is still the key.
  const endpoint = mocapEndpoint(override), headers = { Authorization: `Bearer ${String(key || '').trim()}` };
  async function call(path, init = {}) {
    signal?.throwIfAborted();
    const response = await fetcher(endpoint + path, { ...init, headers: { ...headers, ...init.headers }, redirect: 'manual', signal });
    const body = await response.json().catch(() => null);
    if (response.ok && body?.data && typeof body.data === 'object') return body.data;
    signal?.throwIfAborted();
    throw mocapError(response.ok ? 0 : response.status, body);
  }
  const job = id => `/api/v1/mocap/jobs/${encodeURIComponent(id)}`;
  return {
    async create(input) {
      const data = await call('/api/v1/mocap/jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
      if (!token(data.jobId) || !fileUrl(data.uploadUrl, endpoint)) throw new NanoError('upstream', 'The mocap service sent no upload link. Try again.');
      return { jobId: data.jobId, uploadUrl: data.uploadUrl };
    },
    // The R2 object streams to the presigned link: a FixedLengthStream gives the PUT its Content-Length, which S3-style
    // links need, without the room ever holding the clip (https://developers.cloudflare.com/workers/runtime-apis/streams/transformstream/#fixedlengthstream, read 2026-12-04).
    async upload(url, object) {
      if (!fileUrl(url, endpoint)) throw new NanoError('upstream', 'The mocap service sent no upload link. Try again.');
      const Fixed = globalThis.FixedLengthStream, stop = new AbortController(), forward = () => stop.abort(signal.reason);
      signal?.addEventListener('abort', forward, { once: true });
      let body = object.body, piping = Promise.resolve(null), response;
      if (Fixed) { const fixed = new Fixed(object.size); piping = object.body.pipeTo(fixed.writable, { signal: stop.signal }).then(() => null, cause => cause || new Error('Upload stopped.')); body = fixed.readable; }
      try { response = await fetcher(url, { method: 'PUT', headers: { 'Content-Type': 'video/mp4' }, body, redirect: 'manual', signal, ...(Fixed ? {} : { duplex: 'half' }) }); }
      catch (cause) {
        stop.abort(cause); await piping;
        if (!Fixed) await object.body.cancel?.().catch(() => {});
        if (signal?.aborted) throw cause;
        throw new NanoError('upstream', 'Could not send the clip to the mocap service. Try again.');
      } finally { signal?.removeEventListener('abort', forward); }
      // An early refusal leaves the rest of the clip unread; stopping the pipe releases the R2 stream.
      if (!response.ok) stop.abort(new Error('Upload refused.'));
      const failed = await piping;
      await response.body?.cancel().catch(() => {});
      if (!response.ok) throw response.status === 413 ? new NanoError(...mocapErrors.api_file_size_limit_exceeded) : new NanoError('upstream', 'The mocap service refused the clip upload. Try again.');
      if (failed) throw new NanoError('upstream', 'Could not send the clip to the mocap service. Try again.');
    },
    complete: id => call(`${job(id)}/complete-upload`, { method: 'POST' }),
    // Polled every 5 s as the docs' example does, then every 10 s after two minutes, so a long job stays well inside the
    // Worker's subrequest limit. A few failed polls in a row are tolerated: the admitted job is already paid for.
    async wait(id) {
      const started = Date.now();
      for (let failures = 0; ;) {
        let data;
        try { data = await call(job(id)); failures = 0; }
        catch (cause) {
          if (signal?.aborted || (cause instanceof NanoError && !['upstream', 'busy'].includes(cause.kind)) || ++failures >= pollFailures) throw cause;
        }
        const current = data?.job || data, status = current?.status;
        if (status === 'completed') return;
        if (['failed', 'canceled', 'cancelled'].includes(status)) throw jobError(current, status);
        await delay(Date.now() - started > slowAfterMs ? slowPoll : poll, signal);
      }
    },
    async result(id) {
      const data = await call(`${job(id)}/result`), outputs = Array.isArray(data.outputs) ? data.outputs : [];
      const output = outputs.find(item => item?.targetId === 'default' && item.fbxUrl) || outputs.find(item => item?.resultType === 'fbx' && item.fbxUrl);
      if (!fileUrl(output?.fbxUrl, endpoint)) throw new NanoError('upstream', 'The mocap service returned no FBX. Try again.');
      return { fbxUrl: output.fbxUrl, ...(fileUrl(data.previewVideoUrl, endpoint) ? { previewUrl: data.previewVideoUrl } : {}) };
    },
    // Result links carry no key, so a CDN redirect is fine; the Worker's public fetch keeps them off private hosts.
    async file(url) {
      if (!fileUrl(url, endpoint)) throw new NanoError('upstream', 'The mocap service returned an unsafe file link.');
      const response = await fetcher(url, { signal });
      if (!response.ok) { await response.body?.cancel().catch(() => {}); throw new NanoError('upstream', 'Could not download the mocap result. Try again.'); }
      return response;
    },
  };
}

// One clip through AIMoCap: create, stream the stored clip, admit, wait, read the result links. `onAdmitted` marks the
// moment it may be billed: before that every failure costs nothing.
export async function generateMocap({ env, request, signal, onAdmitted, onStarted, fetcher, poll, slowPoll }) {
  const { resolved } = request, client = aimocapClient({ key: env.AIMOCAP_API_KEY, endpoint: env.AIMOCAP_ENDPOINT, signal, fetcher, poll, slowPoll });
  const { jobId, uploadUrl } = await client.create(mocapInput(resolved));
  onStarted?.();
  const object = await env.FILES.get(`assets/${resolved.source.asset}`);
  if (!object?.body) throw new NanoError('bad_request', `The video “${resolved.source.label}” is missing from storage.`);
  await client.upload(uploadUrl, object);
  await client.complete(jobId);
  onAdmitted?.();
  await client.wait(jobId);
  return { ...await client.result(jobId), file: client.file };
}

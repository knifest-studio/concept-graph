// A Mocap node turns one connected video (an uploaded clip or a Video node's result) into an animated FBX: AIMoCap tracks
// the body in the clip and moves its default MetaHuman-style skeleton with it. Shared by the card, the board room and MCP,
// like src/retopo-generation.mjs. API and plan read 2026-12-04 from https://aimocap.net/docs/api-reference:
//   POST /api/v1/mocap/jobs { sourceFilename, sourceDurationSec?, trimStartSec, trimEndSec?, exportFps 24|30|60|120,
//   mocapType full_body|upper_body, targetIds ['default'] }, then PUT the clip to its uploadUrl, complete-upload, poll, result.
//   Billing: 1 v-credit per second of processed clip, rounded up; the site's direct plan is $1 = 60 v-credits.
//   Plan limits: clips up to 30 s, files up to 50 MB, 5 jobs at once.

export const mocapTask = 'mocap';
export const isMocap = node => node?.type === 'text' && node.data?.task === mocapTask;
export const mocapTypes = Object.freeze(['full_body', 'upper_body']);
export const mocapFpsOptions = Object.freeze([24, 30, 60, 120]);
// Defaults are never stored on a node, so a stored value is always someone's own choice.
export const mocapDefaults = Object.freeze({ mocapType: 'full_body', mocapFps: 30 });
// The run's model and the generator name its results show (graph.mjs modelNames).
export const mocapModel = 'aimocap/mocap';
export const mocapNames = Object.freeze({ [mocapModel]: 'AIMoCap' });
export const maxMocapSeconds = 30, maxMocapBytes = 50 * 1024 * 1024, mocapCreditsPerUsd = 60;

export function validateMocap(data) {
  if (data.mocapType !== undefined && !mocapTypes.includes(data.mocapType)) throw new Error('Invalid mocap body setting.');
  if (data.mocapFps !== undefined && !mocapFpsOptions.includes(data.mocapFps)) throw new Error('Invalid mocap frame rate.');
}

export const mocapReasons = Object.freeze({
  none: 'Connect a video to capture its motion.',
  many: 'Connect one video to a Mocap node.',
  size: 'Mocap takes videos up to 50 MB.',
});

// Seconds AIMoCap bills: the clip up to 30 s, rounded up; a clip of unknown length is reserved at the most it can cost.
export const mocapSeconds = duration => Number.isFinite(duration) && duration > 0 ? Math.ceil(Math.min(maxMocapSeconds, duration)) : maxMocapSeconds;
export const mocapUsd = seconds => Math.round(seconds / mocapCreditsPerUsd * 10000) / 10000;

// `videos` are the connected video nodes' { nodeId, asset, label, duration?, bytes?, poster? } in connection order.
export function resolveMocap(node, videos = []) {
  const data = node?.data || {}, requested = { ...mocapDefaults, ...Object.fromEntries(['mocapType', 'mocapFps'].filter(key => data[key] !== undefined).map(key => [key, data[key]])) };
  const applied = { mocapType: mocapTypes.includes(requested.mocapType) ? requested.mocapType : mocapDefaults.mocapType, mocapFps: mocapFpsOptions.includes(requested.mocapFps) ? requested.mocapFps : mocapDefaults.mocapFps };
  const source = videos[0], duration = Number.isFinite(source?.duration) && source.duration > 0 ? source.duration : undefined;
  const issues = [], issue = (reason, list = []) => issues.push({ reason, nodeIds: list.map(video => video.nodeId) });
  if (!videos.length) issue(mocapReasons.none);
  if (videos.length > 1) issue(mocapReasons.many, videos);
  if (source?.bytes > maxMocapBytes) issue(mocapReasons.size, [source]);
  const seconds = mocapSeconds(duration), usd = mocapUsd(seconds);
  // A longer clip is cut to its first 30 seconds rather than refused, and is charged for those.
  return { requested, applied, inputs: videos, source, duration, seconds, trimmed: duration > maxMocapSeconds, issues, blocked: !!issues.length, callUsd: usd, usd };
}

// AIMoCap's create-job body. The file name only tells it the container; the clip's own name stays on the board.
export function mocapInput(resolved) {
  if (resolved.blocked) throw new Error(resolved.issues[0].reason);
  const { applied, duration, trimmed } = resolved;
  return { sourceFilename: 'clip.mp4', ...(duration ? { sourceDurationSec: Math.round(duration * 1000) / 1000 } : {}), trimStartSec: 0, ...(trimmed ? { trimEndSec: maxMocapSeconds } : {}),
    exportFps: applied.mocapFps, mocapType: applied.mocapType, targetIds: ['default'] };
}

// What the animated model card keeps for its Info panel.
export function mocapOutputSettings(resolved) {
  return { mocapType: resolved.applied.mocapType, fps: resolved.applied.mocapFps, ...(resolved.duration ? { durationSec: Math.round(Math.min(maxMocapSeconds, resolved.duration) * 1000) / 1000 } : {}) };
}
export function validateMocapSettings(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings) || Object.keys(settings).some(key => !['mocapType', 'fps', 'durationSec'].includes(key))
    || !mocapTypes.includes(settings.mocapType) || !mocapFpsOptions.includes(settings.fps)
    || (settings.durationSec !== undefined && (!Number.isFinite(settings.durationSec) || settings.durationSec <= 0 || settings.durationSec > 3600))) throw new Error('Invalid mocap output settings.');
}

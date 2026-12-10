import { imageAuthor } from './annotations.mjs';
import { modelNames, imageName } from '../graph.mjs';
import { plural, t } from './i18n.mjs';

const settingId = value => typeof value === 'string' && /^[\w.\/:+-]{1,128}$/.test(value) ? value : undefined;
const time = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : undefined;
const text = value => typeof value === 'string' && value.trim() ? value.trim() : undefined;
const pixels = value => Number.isSafeInteger(value) && value > 0 ? value : undefined;

export function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return undefined;
  const total = Math.round(ms / 1000), hours = Math.floor(total / 3600), minutes = Math.floor(total % 3600 / 60), seconds = total % 60;
  if (!total) return t('under 1 s');
  if (hours) return minutes ? t('{hours} h {minutes} min', { hours, minutes }) : t('{hours} h', { hours });
  return minutes ? seconds ? t('{minutes} min {seconds} s', { minutes, seconds }) : t('{minutes} min', { minutes }) : t('{seconds} s', { seconds });
}

// Facts for the full-screen view. Unknown values are left out instead of guessed.
const fileSize = bytes => bytes < 1024 * 1024 ? t('{size} KB', { size: Math.max(1, Math.round(bytes / 1024)) }) : t('{size} MB', { size: (bytes / 1024 / 1024).toFixed(1) });

export function imageInfo(node, runs = [], { width, height, svgShapes, formatDate = value => new Date(value).toLocaleString() } = {}) {
  const data = node?.data || {}, run = data.runId ? runs.find(item => item.id === data.runId) : undefined;
  const generated = !!(run || data.runId), diagnostics = run?.diagnostics, author = imageAuthor(data, runs), caption = imageName(node);
  // Codex's reported thread values win over the recorded request; older local runs only have diagnostics.
  const model = settingId(diagnostics?.model) || settingId(run?.model) || settingId(diagnostics?.requestedModel);
  const effort = settingId(diagnostics?.effort) || settingId(run?.effort) || settingId(diagnostics?.requestedEffort);
  const started = time(run?.startedAt), finished = time(run?.finishedAt);
  const duration = started && finished ? formatDuration(Date.parse(finished) - Date.parse(started)) : undefined;
  const outputs = Math.max(run?.outputIds?.length || 0, Number.isSafeInteger(run?.count) ? run.count : 0);
  // Local runs keep a snapshot that lists every custom node with its instructions separately.
  const template = run && !run.snapshot ? text(run.target?.data?.template?.name) || text(run.template) : undefined;
  let prompt = run ? text(run.target?.data?.text) || text(run.label) : undefined;
  if (prompt === template) prompt = undefined;
  const createdAt = time(data.createdAt) || time(run?.finishedAt) || time(run?.createdAt);
  const size = pixels(width) && pixels(height) ? `${width} × ${height} px` : undefined;
  const rows = [
    template && { key: 'template', label: t('Custom node'), value: template },
    model && { key: 'model', label: t('Model'), value: Object.hasOwn(modelNames, model) ? modelNames[model] : model },
    effort && { key: 'effort', label: t('Reasoning effort'), value: t(effort[0].toUpperCase() + effort.slice(1)) },
    duration && { key: 'duration', label: t('Generation time'), value: duration, ...(outputs > 1 ? { note: plural(outputs, 'Whole run, {count} image', 'Whole run, {count} images') } : {}) },
    createdAt && { key: 'created', label: generated ? t('Created') : t('Added'), value: formatDate(createdAt) },
    size && { key: 'size', label: t('Size'), value: size },
    // An SVG's shape count says how simple the vector is; it is known once the file has been read.
    Number.isSafeInteger(data.svg?.bytes) && { key: 'svg', label: 'SVG', value: [Number.isSafeInteger(svgShapes) && plural(svgShapes, '{count} shape', '{count} shapes'), fileSize(data.svg.bytes)].filter(Boolean).join(' · ') },
    // The names a prompt can use for this image besides the one above it: the downloaded file and the node ID.
    text(data.asset) && { key: 'file', label: t('File'), value: text(data.asset), copy: 'file' },
    !generated && text(data.label) && /\.[a-z\d]{2,5}$/i.test(text(data.label)) && text(data.label) !== text(data.asset) && { key: 'uploaded', label: t('Uploaded as'), value: text(data.label), copy: 'file' },
    text(node?.id) && { key: 'node', label: t('Node ID'), value: text(node.id), copy: 'id' },
  ].filter(Boolean);
  return { kind: generated ? 'generated' : 'reference', ...(author ? { author } : {}), caption, ...(prompt ? { prompt } : {}), rows };
}

// What a model card can play (src/ModelNode.jsx): the takes inside its own file and the clips kept beside it.
import { t } from './i18n.mjs';

// A take's name as people read it: exporters wrap it (Meshy: "Armature|walking_man|baselayer"), so the wrapping goes.
export function takeLabel(name) {
  const raw = String(name || '').trim(), parts = raw.split('|').map(part => part.trim()).filter(part => part && !/^(armature|baselayer|base layer)$/i.test(part));
  const label = (parts.length ? parts.join(' ') : raw).replace(/[_\s]+/g, ' ').trim();
  return label ? label[0].toUpperCase() + label.slice(1) : t('Animation');
}
// The still model first (the only view the full-screen inspector gives), then the file's takes, then its clips.
export function motionOptions(data, takes = []) {
  const options = [{ id: 'pose', label: t('Pose') }, ...takes.map((name, index) => ({ id: `take:${index}`, label: takeLabel(name), title: name, take: name }))];
  // A clip the card can't show (no file, no name) is left out rather than breaking the board.
  (Array.isArray(data.clips) ? data.clips : []).forEach((clip, index) => { if (typeof clip?.asset === 'string' && typeof clip.name === 'string' && clip.name.trim()) options.push({ id: `clip:${index}`, label: t(clip.name.trim()), clip }); });
  const seen = new Map();
  for (const option of options) { const count = (seen.get(option.label) || 0) + 1; seen.set(option.label, count); if (count > 1) option.label = `${option.label} ${count}`; }
  return options;
}
export function motionView(data, option) {
  if (!option?.clip) return data;
  const { fbx, clips, ...rest } = data;
  return { ...rest, asset: option.clip.asset, ...(option.clip.fbx ? { fbx: option.clip.fbx } : {}), name: `${data.name.replace(/ Rigged$/, '')} ${option.clip.name}` };
}

// A card with a skeleton shows a bone in its header. A Meshy rig, the clips beside it and an Animate result built on it say
// so themselves; any other GLB is read: its glTF JSON chunk lists `skins`
// (https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html#binary-gltf-layout, read 2026-12-10).
export const knownRigged = data => data?.meshyTask?.kind === 'rig' || !!data?.meshyRig || (Array.isArray(data?.clips) && data.clips.length > 0);
const glbMagic = 0x46546c67, jsonChunk = 0x4e4f534a, maxJsonBytes = 64 * 1024 * 1024;
// Reads only the header and the JSON chunk, then stops the download (the card's viewer has usually cached the file).
export async function glbRigged(url, fetcher = fetch) {
  const response = await fetcher(url);
  if (!response.ok || !response.body) return false;
  const reader = response.body.getReader(), chunks = [];
  let have = 0, need = 20, bytes = new Uint8Array(0);
  const joined = () => { if (chunks.length > 1) { bytes = new Uint8Array(have); let at = 0; for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.length; } chunks.splice(0, chunks.length, bytes); } else bytes = chunks[0] || bytes; return bytes; };
  try {
    while (have < need) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); have += value.length;
      if (need === 20 && have >= 20) {
        const view = new DataView(joined().buffer, bytes.byteOffset, 20);
        if (view.getUint32(0, true) !== glbMagic || view.getUint32(16, true) !== jsonChunk) return false;
        need = 20 + view.getUint32(12, true);
        if (need - 20 > maxJsonBytes) return false;
      }
    }
  } finally { reader.cancel().catch(() => {}); }
  if (have < need) return false;
  try { const json = JSON.parse(new TextDecoder().decode(joined().subarray(20, need))); return Array.isArray(json.skins) && json.skins.length > 0; }
  catch { return false; }
}

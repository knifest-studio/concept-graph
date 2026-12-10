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

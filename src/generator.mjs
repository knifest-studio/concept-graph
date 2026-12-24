import { dollars } from './dollars.mjs';
import { objectEditNanoOnly } from './object-edits.mjs';
import { codexGenerator, describeTask, generators, isSiteGenerator, referenceCapOf, upscaleTask, model3dTask, retopoTask, mocapTask, meshyToolTask, poseTask, controlnetTask } from '../graph.mjs';
import { t } from './i18n.mjs';

// Upscaling always runs on the site, whatever the node's generator says.
export const usesSiteGenerator = data => isSiteGenerator(data?.generator) || [upscaleTask, model3dTask, retopoTask, mocapTask, meshyToolTask, 'video', 'extract', 'vectorize', 'layers', poseTask, controlnetTask].includes(data?.task);
export { dollars };

// Exhausted site models stay visible, so limits never masquerade as a missing model. Codex is also the setup fallback.
// One prompt runs on every model, and each takes its own number of references (graph.mjs referenceCapOf). A model the
// connected images exceed is disabled on its button and says why, instead of refusing only after the click. The count
// is the connected images plus the custom node's own; Generate still checks the exact set.
export function withReferenceCaps(models, references) {
  return models.map(model => {
    const [cap] = referenceCapOf(model.generator);
    return references > cap ? { ...model, disabled: true, note: t('Takes at most {count} reference images; this prompt has {connected}', { count: cap, connected: references }) } : model;
  });
}

export function promptGenerators({ cloud, describe = false, codexReady, known, nano, gpt, objectEdit = false }) {
  if (objectEdit) return { models: [
    { generator: generators.nanoBanana, name: 'Nano Banana', disabled: !cloud || !nano?.ready, note: nano?.note },
    { generator: generators.gptImage, name: 'GPT Image', disabled: true, note: t(objectEditNanoOnly) },
    { generator: codexGenerator, name: 'Codex', disabled: true, note: t(objectEditNanoOnly) },
  ], connect: false, request: !!cloud && !!nano?.requestable };
  const models = cloud && known ? [[generators.nanoBanana, describe ? 'Gemini' : 'Nano Banana', nano], [generators.gptImage, describe ? 'GPT' : 'GPT Image', gpt]]
    .filter(([, , status]) => status?.selectable).map(([generator, name, status]) => ({ generator, name, disabled: !(describe ? status.selectable : status.ready), note: status.note })) : [];
  if (!cloud || codexReady || !models.length) models.unshift({ generator: codexGenerator, name: 'Codex', disabled: false, note: '' });
  return { models, connect: !!cloud && !codexReady && models[0].generator !== codexGenerator, request: !!cloud && !!nano?.requestable };
}

// The generator a new image prompt or describe node starts on (null is Codex). On Nov 16 a fifth of the newcomers'
// Generate presses opened helper pairing because every new prompt started on Codex, though they could use the team
// key. So a prompt starts on the generator this person last used, while it still works for them; failing that, on the
// team key when their own Codex isn't ready and the key is theirs to use; otherwise on Codex, the only generator
// everyone has. Until the site says what this person may use, only a generator they used before is assumed to work.
// `nano` and `gpt` are nanoState results; describe nodes use Gemini or GPT on the respective site key.
export function startingGenerator({ describe = false, last, codexReady, known, nano, gpt }) {
  const works = generator => generator === codexGenerator ? codexReady
    : generator === generators.nanoBanana ? (known || last === generator) && (describe ? nano.selectable : nano.ready)
      : generator === generators.gptImage ? (known || last === generator) && (describe ? gpt.selectable : gpt.ready) : false;
  if (last && works(last)) return last === codexGenerator ? null : last;
  if (!codexReady) for (const generator of [generators.nanoBanana, generators.gptImage]) if (known && works(generator)) return generator;
  return null;
}
// Per browser and kind: what this person last chose or ran. Image prompts and describe nodes are remembered apart.
export const lastGeneratorKey = 'concept-graph-last-generator';
export const generatorKind = data => data?.task === describeTask ? 'describe' : data?.task === undefined ? 'image' : null;
export function readLastGenerators(storage = globalThis.localStorage) {
  try { const value = JSON.parse(storage.getItem(lastGeneratorKey)); return value && typeof value === 'object' ? value : {}; } catch { return {}; }
}
export function rememberGenerator(data, generator, storage = globalThis.localStorage) {
  const kind = generatorKind(data), value = isSiteGenerator(generator) ? generator : codexGenerator;
  if (!kind) return;
  try { storage.setItem(lastGeneratorKey, JSON.stringify({ ...readLastGenerators(storage), [kind]: value })); } catch {}
}

// What a site provider can do for this person, from GET /api/nano. Until it answers, Generate is left to the server.
// `access` says who gives access and whether this person asked for it (GET /api/nano adds both for people without it);
// `short` labels an option that can't be chosen, and `requestable` offers Request access for the team's image key.
export function nanoState(status, generator = generators.nanoBanana, access = status) {
  const names = Array.isArray(access?.admins) ? access.admins.filter(name => typeof name === 'string' && name).join(', ') : '', requested = !!access?.requested;
  const fal = status?.fal !== false, gpt = generator === generators.gptImage, model3d = generator === model3dTask;
  if (!status) return { selectable: true, ready: true, note: model3d ? t('3D generation runs on the site, not in Codex.') : gpt ? t('Uses the site’s OpenAI key') : t('Uses the site’s Gemini key'), budget: '', fal };
  if (!status.configured) return { selectable: false, ready: false, short: t('not set up'), note: model3d ? t('3D generation isn’t set up on this site. Ask the site owner to add a fal.ai key.') : gpt ? t('GPT Image isn’t set up on this site') : t('Nano Banana isn’t set up on this site'), budget: '', fal };
  if (!status.allowed && requested && !model3d) return { selectable: false, ready: false, short: t('requested'), requestable: false, requested, budget: '', fal,
    note: names ? t('Access requested. {names} will see it in Team access.', { names }) : t('Access requested. A site admin will see it in Team access.') };
  if (!status.allowed) return { selectable: false, ready: false, short: t('no access'), requestable: !model3d, requested: false, note: names ? model3d ? t('3D generation isn’t available for your account yet. Ask {names}: site admins give access in Team access.', { names }) : t('Not available for your account yet. Ask {names}: site admins give access in Team access.', { names })
    : model3d ? t('3D generation isn’t available for your account. Ask a site admin for access.') : t('Not available for your account. Ask a site admin for access.'), budget: '', fal };
  // Only site admins get the team's budget and spend (cloud/nano-banana.mjs personalStatus); others get budgetUsedUp.
  const team = typeof status.monthlyUsd === 'number', left = Math.max(0, status.dailyUsd - status.spentTodayUsd);
  const budget = team ? t('Team: {spent} of {limit} this month', { spent: dollars(status.teamSpentUsd), limit: dollars(status.monthlyUsd) }) : '';
  // The site's key is paused after a billing or key error (cloud/directory.mjs pauseKey). Why is the site owner's
  // business (cloud/alerts.mjs); people learn when to try again.
  if (status.paused?.until > Date.now()) return { selectable: true, ready: false, paused: true, budget, fal,
    note: t('Unavailable right now. Try again at {time}.', { time: new Date(status.paused.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }) };
  if (!left) return { selectable: true, ready: false, note: t('Daily limit reached ({used}/{limit})', { used: dollars(Math.min(status.spentTodayUsd, status.dailyUsd)), limit: dollars(status.dailyUsd) }), budget, fal };
  if (status.budgetUsedUp || (team && status.teamSpentUsd >= status.monthlyUsd)) return { selectable: true, ready: false, note: t('Team budget for this month is used up'), budget, fal };
  return { selectable: true, ready: true, note: t('{left} of {limit} left today', { left: dollars(left), limit: dollars(status.dailyUsd) }), budget, fal };
}

// Extract runs on fal.ai under the team key's access and limits; the site's Gemini key plays no part.
export function extractState(status, access = status) {
  if (!status) return { ...nanoState(status), note: t('Extract runs on the site, not in Codex.') };
  if (status.fal === false) return { selectable: false, ready: false, note: t('Extract isn’t set up on this site. Ask the site owner to add a fal.ai key.'), budget: '', fal: false };
  return nanoState({ ...status, configured: true }, generators.nanoBanana, access);
}

export function vectorizeState(status) {
  if (status?.fal === false) return { selectable: false, ready: false, note: t('Vectorize isn’t set up on this site. Ask the site owner to add a fal.ai key.'), fal: false };
  return nanoState(status?.falImages || (status && { ...status, configured: true }), generators.nanoBanana, status);
}

export function imageControlState(status) {
  if (status?.fal === false) return {
    selectable: false, ready: false, budget: '', fal: false,
    note: t('ControlNet isn’t set up on this site. Ask the site owner to add a fal.ai key.'),
  };
  return nanoState(status?.falImages || (status && { ...status, configured: true }), generators.nanoBanana, status);
}

// Mocap runs on the site's AIMoCap key under the per-person 3D access, with the team's shared limits.
export function mocapState(status, access) {
  const state = nanoState(status, model3dTask, access);
  if (!status) return { ...state, note: t('Mocap runs on the site, not in Codex.') };
  if (!status.configured) return { ...state, note: t('Mocap isn’t set up on this site. Ask the site owner to add an AIMoCap key.') };
  if (!status.allowed) return { ...state, note: t('Mocap uses 3D access, which your account doesn’t have yet. Ask a site admin for access.') };
  return state;
}

export function videoState(status, access) {
  const state = nanoState(status, model3dTask, access);
  if (!status) return { ...state, note: t('Video generation runs on the site, not in Codex.') };
  if (!status.configured) return { ...state, note: t('Video generation isn’t set up on this site. Ask the site owner to add a fal.ai key.') };
  if (!status.allowed) return { ...state, note: t('Video generation isn’t available for your account. Ask a site admin for access.') };
  return state;
}

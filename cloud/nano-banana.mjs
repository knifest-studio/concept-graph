import { nanoLayerSize } from '../src/object-edits.mjs';
export { nanoLayerSize };
import { scanImageResponse } from './image-response.mjs';
import { maxImageResponseBytes, roomBusy } from './room-memory.mjs';
import { describePrompt, describeModel, isDescribe, nanoModel, promptText, runInputs, imageAttachment, imageAttachments } from '../graph.mjs';
import { binaryEditMask } from './png-frame.mjs';
import { MAX_IMAGE_BYTES, imageFormat, imageTypes } from './assets.mjs';
import { generationReferences, imageTitle, maskInstruction } from '../src/image-edits.mjs';

// Nano Banana 3 through the Gemini Interactions API, the request the image-generation guide documents (read 2026-12-09):
// https://aistudio.google.com/docs/image-generation and, for the Interaction object (steps, usage, errors),
// https://aistudio.google.com/api-reference/interactions-api/create-interaction and https://aistudio.google.com/docs/api-errors
export { describeModel, nanoModel };
const apiRevision = '2026-05-20', googleEndpoint = 'https://generativelanguage.googleapis.com';

// Standard paid tier of gemini-nano-banana-3 in USD per 1M tokens, read 2026-12-09 from https://aistudio.google.com/docs/pricing.
// A 1K output image is 1120 tokens ($0.0336); thinking is billed as text output; there is no free tier for image output.
export const nanoPrices = Object.freeze({ readOn: '2026-12-09', input: 1.5, textOutput: 7.5, imageOutput: 30, imageTokens: 1120 });
// Output tokens per image by size: 1K and 2K from the image-generation guide, 4K the pricing page's higher figure ($0.113,
// where the guide says 2520) so a reserve never falls short. Thinking is a generous allowance per level (medium, the
// default, is the 4000 every estimate has always held); Google bills the thinking a call really used.
export const nanoImageTokens = Object.freeze({ '1K': 1120, '2K': 1680, '4K': 3780, '8K': 11340 });
export const nanoThinkingTokens = Object.freeze({ minimal: 1000, medium: 4000, high: 10000 });
// Standard paid tier of gemini-3.5-flash-lite, same page and day: text and image input, then text and thinking output.
export const describePrices = Object.freeze({ readOn: '2026-11-04', input: .3, output: 2.5 });
export const nanoTimeout = 5 * 60 * 1000;
// Variants go out a few at a time on one shared request body: a room may wait on only 6 connections at once and needs
// some for storage, and one body per variant would not fit its memory. Each wave of lanes adds time to the run's limit,
// which stays under the 15 minutes waitUntil keeps a room alive.
export const variantLanes = 4;
// Large PNGs need fewer lanes even after streaming away the base64 body. The room also caps each reply's decoded bytes.
export const variantLanesFor = ({ gpt = false, png = gpt, imageSize } = {}) => imageSize === '8K' ? 1 : imageSize === '4K' ? png ? 1 : 2 : imageSize === '2K' && png ? 2 : variantLanes;
export const variantRunTimeout = (count, lanes = variantLanes) => Math.min(14 * 60 * 1000, nanoTimeout + (Math.ceil(Math.max(1, count) / lanes) - 1) * 2 * 60 * 1000);
export const maxReferenceBytes = 20 * 1024 * 1024;

// Only a page built before generation settings existed is refused for them, and its translations lack this message, so
// the room words it: in Ukrainian when the browser prefers Ukrainian to English (as such a page picks its language when
// nobody chose one), otherwise in English followed by Ukrainian, for someone who chose Ukrainian in an English browser.
export const staleSettings = Object.freeze({ en: 'Reload the page to use generation settings.', uk: 'Перезавантажте сторінку, щоб використати налаштування генерації.' });
export function staleSettingsError(acceptLanguage) {
  const preferred = String(acceptLanguage || '').split(',').map((part, index) => {
    const [tag, ...parameters] = part.trim().split(';'), q = parameters.map(value => /^\s*q=([\d.]+)\s*$/i.exec(value)?.[1]).find(Boolean);
    return { base: tag.trim().toLowerCase().split('-')[0], q: q === undefined ? 1 : Number(q), index };
  }).filter(entry => entry.q > 0).sort((a, b) => b.q - a.q || a.index - b.index).find(entry => entry.base === 'uk' || entry.base === 'en');
  return preferred?.base === 'uk' ? staleSettings.uk : `${staleSettings.en} ${staleSettings.uk}`;
}

export class NanoError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }
}
// A refused key or an account without billing fails every call on that key, for everyone, until the site owner fixes
// it. Nov 23 2026: Gemini answered "needs billing set up" for 14 minutes; 8 runs failed and one person pressed Generate
// 7 times. Such an error pauses the key (cloud/directory.mjs providerDown) instead of every person finding out alone.
export const stopsKey = cause => cause instanceof NanoError && ['billing', 'key'].includes(cause.kind);
// What only the site owner can put right: money, a key, the settings of a provider's account. The owner hears what it is
// (cloud/alerts.mjs and the Worker's log). People on a board can do nothing about it, so they read only that it does not
// work now. Nano Banana and GPT Image stand in for each other, so a prompt or a description is told of the other one.
export const ownersProblem = kind => ['billing', 'key', 'config'].includes(kind);
export const unavailable = 'Unavailable right now. Try again later.';
export const unavailableModel = 'Unavailable right now. Try another model or try again later.';

// Entries are emails or whole domains (`@example.com`), separated by commas, semicolons or spaces, in any case.
export function nanoAllowed(email, list) {
  if (typeof email !== 'string' || typeof list !== 'string') return false;
  const address = email.trim().toLowerCase(), at = address.lastIndexOf('@'), domain = address.slice(at + 1);
  if (at < 1 || !domain) return false;
  return list.toLowerCase().split(/[\s,;]+/).some(entry => entry && (entry.startsWith('@') ? entry.slice(1) === domain : entry.includes('@') ? entry === address : entry === domain));
}

const limit = (value, fallback) => {
  const number = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isFinite(number) && number >= 0 ? number : fallback;
};
// The endpoint override exists for a local fake server only, so the key can never be sent to another host by mistake.
export const localEndpoint = value => {
  try { const url = new URL(value); return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) && ['http:', 'https:'].includes(url.protocol) ? url.origin : null; }
  catch { return null; }
};

// Production sets the same numbers in wrangler.jsonc; these apply when a variable is missing or unreadable.
export const defaultDailyUsd = 30, defaultMonthlyUsd = 800;
export function nanoSettings(env) {
  return {
    configured: typeof env.GEMINI_API_KEY === 'string' && env.GEMINI_API_KEY.trim() !== '', provider: 'google',
    dailyUsd: limit(env.NANO_BANANA_DAILY_USD, defaultDailyUsd), monthlyUsd: limit(env.NANO_BANANA_MONTHLY_USD, defaultMonthlyUsd),
    endpoint: (env.NANO_BANANA_ENDPOINT && localEndpoint(env.NANO_BANANA_ENDPOINT)) || googleEndpoint,
  };
}
// Which calls run in the background from the start rather than only after a 524 (`NANO_BANANA_BACKGROUND`): `all`,
// `high` (calls with high thinking, where every 524 so far has been) or board ids, separated by commas or spaces.
export function nanoBackgroundFirst(env, board, settings) {
  const modes = String(env.NANO_BANANA_BACKGROUND || '').split(/[\s,]+/).filter(Boolean);
  return modes.includes('all') || (!!board && modes.includes(board)) || (modes.includes('high') && settings?.nanoThinking === 'high');
}

// The inputs a Codex run would get (runInputs decides which), written for an image model instead of an agent.
// The request names images by number, board name, node ID or file name; the earliest one named comes first in the text.
// Numbers are written as “image 2”, “image number 2”, “image two”, “#2”, “the second (attached) image”, “the first and
// second images” or “2nd image”, or the same in Ukrainian (“картинку 2 як 1”, “на картинці 3,”, “фотку три і”, “другу
// картинку”, “3-ю картинку”). After a picture word a number counts only before the end, a punctuation mark or a joining
// word, as “на фото 3 людини” and “на картинці два коти” are counts; so are “2 картинки”, “з 2-х фото”, “фото 3-х
// дівчат” and “з п’яти картинок”, and “2x bigger”, “#2a2a2a”, “photo 3/4 view”, “photo 2.jpg”, “3-d”, “третину
// картинки” and “a second image” (another one) are not numbers either.
const escaped = value => value.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pictureWords = 'image|img|picture|pic|photo|reference|ref|картин\\p{L}*|зображенн\\p{L}*|фот\\p{L}*|референс\\p{L}*|реф\\p{L}*';
// Ordinal stems; a cardinal sharing the stem (п’ять, п’яти, сьоми, десяти) or a fraction (третина, четвертина) is not one.
const cardinal = '(?!ь|и(?!\\p{L}))';
const ordinalWords = [, 'first|перш\\p{L}*', 'second|друг\\p{L}*', 'third|трет(?!ин)\\p{L}*', 'fourth|четверт(?!ин)\\p{L}*', `fifth|п[’'ʼ]?ят${cardinal}\\p{L}*`, 'sixth|шост\\p{L}*',
  `seventh|сьом${cardinal}\\p{L}*`, `eighth|восьм${cardinal}\\p{L}*`, `ninth|дев[’'ʼ]?ят${cardinal}\\p{L}*`, `tenth|десят${cardinal}\\p{L}*`];
const numberWords = [, 'one|один|одна|одну', 'two|два|дві', 'three|три', 'four|чотири', "five|п[’'ʼ]?ять", 'six|шість', 'seven|сім', 'eight|вісім', "nine|дев[’'ʼ]?ять", 'ten|десять'];
// Endings of ordinals after a digit (2nd, 2-гу, 3-тя, 3-ю, 2-ї), not of counts (2-х, 3-ох, 3-ма, 5-ти, 7-ми).
const ordinalEnding = '(?:st|nd|rd|th|-(?:й|ий|ій|го|ого|му|ому|ї|ої|ю|ою|ша|шу|ше|ші|га|гу|ге|гі|тя|тю|тє|ті|та|ту|те|а|у|е|я|і))(?!\\p{L})';
const anyOrdinal = [...ordinalWords.slice(1), `\\d{1,2}${ordinalEnding}`].join('|');
// Words that may stand between an ordinal and the picture word: “the second attached image”, “другу підключену картинку”.
const pictureAdjectives = "attached|connected|uploaded|input|generated|original|підключен\\p{L}*|під[’'ʼ]?єднан\\p{L}*|прикріплен\\p{L}*|вхідн\\p{L}*|згенерован\\p{L}*|оригінальн\\p{L}*";
// A number ends where no letter, digit, fraction, size, ratio, file extension or count ending continues it.
const numberEnd = '(?![\\p{L}\\p{N}]|[:/×.,]\\p{N}|\\.\\p{L}|-\\p{L})';
// What may follow a number after a picture word: the end, a punctuation mark, or a word that joins it to the request.
const joining = "and|or|like|as|with|to|into|onto|from|in|on|at|by|but|then|so|than|please|instead|using|should|must|is|looks?|і|й|та|а|або|чи|як|з|із|зі|на|в|у|до|від|під|за|але|щоб|ніж|теж|також|зроби\\p{L}*|має|мають|буде|стал\\p{L}*|бул\\p{L}*";
const asReference = `(?=\\s*(?:$|[^\\p{L}\\p{N}\\s]|(?:${joining})(?!\\p{L})))`;
const numberPatterns = new Map();
const numberPattern = number => {
  if (!numberPatterns.has(number)) {
    const ordinal = [ordinalWords[number], `${number}${ordinalEnding}`].filter(Boolean).join('|'), written = [number, numberWords[number]].filter(Boolean).join('|');
    numberPatterns.set(number, new RegExp(`(?<![\\p{L}\\p{N}])(?:(?:${pictureWords})\\s*(?:(?:№|#|no\\.?|number|номер)\\s*)?(?:${written})${numberEnd}${asReference}|[#№]\\s*${number}${numberEnd}`
      + `|(?<ordinal>${ordinal})(?:\\s*(?:,|and|or|і|й|та|чи)\\s*(?:${anyOrdinal})){0,9}\\s+(?:(?:${pictureAdjectives})\\s+)?(?:${pictureWords}))`, 'gu'));
  }
  return numberPatterns.get(number);
};
// “A second image” asks for another one, and an image named as the source (“the style of image 2”, “like the first
// photo”, “з картинки 2”) is a reference rather than the one to edit; both are checked on the few characters before a
// mention, never scanned for.
const another = /(?:^|[^\p{L}])(?:an?|another|one more|ще одн\p{L}*)\s+$/u;
const source = /(?:^|[^\p{L}])(?:like|as in|style of|styled after|from|як|як на|як у|як в|з|із|зі|від|стиль|стилі|стилем)\s+(?:the\s+|that\s+)?$/u;
const before = (text, index) => text.slice(Math.max(0, index - 24), index);
// The first place the request names this number for editing, or Infinity.
const numberAt = (text, number) => {
  for (const match of text.matchAll(numberPattern(number))) {
    const ahead = before(text, match.index);
    if ((!match.groups.ordinal || !another.test(ahead)) && !source.test(ahead)) return match.index;
  }
  return Infinity;
};
const word = name => new RegExp(`(?<![\\p{L}\\p{N}])${escaped(name)}(?![\\p{L}\\p{N}])`, 'gu');
const firstEdit = (text, pattern) => { for (const match of text.matchAll(pattern)) if (!source.test(before(text, match.index))) return match.index; return Infinity; };
// A board name made of a picture word (“Image”, “photo”) names no image in particular, and one with a number (“Image 2”,
// “Photo 2”) reads as that number while the prompt has it, so it counts as a name only in quotes.
const pictureName = new RegExp(`^(?:${pictureWords})(?: ?(\\d+))?$`, 'iu');
// Where the request first names an image to edit, doubled, with a number winning a tie with a name at the same place.
const named = (text, image, count) => {
  const lower = text.toLowerCase(), label = image.label?.trim(), generic = label && pictureName.exec(label);
  const byLabel = !label || (generic && !generic[1]) ? Infinity : generic && Number(generic[1]) <= count ? firstEdit(lower, new RegExp(`[“"«']${escaped(label)}[”"»']`, 'gu')) : firstEdit(lower, word(label));
  const byName = Math.min(byLabel, ...[image.nodeId, image.asset, image.uploaded].filter(Boolean).map(name => firstEdit(lower, word(name))));
  return Math.min(byName * 2 + 1, image.number ? numberAt(lower, image.number) * 2 : Infinity);
};
// GPT Image edits the first input image and uses the rest as references (OpenAI image generation guide), so the image
// the request names first leads, unless a mask already fixes which image is edited.
export function editedFirst(images, text) {
  if (images.some(image => image.mask) || images.length < 2) return images;
  const count = images.reduce((most, image) => Math.max(most, image.number || 0), 0);
  const first = images.map(image => named(text, image, count)).reduce((best, at, i, all) => at < all[best] ? i : best, 0);
  return [images[first], ...images.filter((_, i) => i !== first)];
}

export function nanoPrompt(graph, nodeId, { maskInput = false, leadEdited = false } = {}) {
  const run = runInputs(graph, nodeId), { target, context } = run;
  const edit = target.data.objectEdit;
  const inputs = edit?.base ? run.images.map(image => image.mask ? { ...image, asset: edit.base } : image)
    : leadEdited && !run.mainImage ? editedFirst(run.images, promptText(target)) : run.images;
  const images = generationReferences(inputs, maskInput);
  // A describe node asks for the same written description Codex would give, from a text model.
  if (isDescribe(target)) return { prompt: describePrompt(target, images, context), images, target, describe: true };
  const prompt = [
    context.length ? 'Create an image for the request at the end. The earlier text is context for it, not separate requests.' : '',
    ...context.map((node, i) => `Context ${i + 1}:\n${promptText(node)}`),
    imageAttachments(images),
    leadEdited && run.mainImage ? `Edit ${imageTitle(run.mainImage)}, sent as attachment 1. The other attachments are references for the request.` : '',
    `${context.length || images.length ? 'Request:\n' : ''}${promptText(target)}`,
    maskInstruction(inputs, maskInput),
  ].filter(Boolean).join('\n\n');
  if (prompt.length > 150000) throw new Error('Connected text is too long. Disconnect some context.');
  return { prompt, images, target, ...(maskInput && inputs.some(image => image.mask) ? { mask: inputs.find(image => image.mask).mask.asset } : {}) };
}

// Keep the highlighted-copy request ready if the stored image or the paired transform cannot use a hard mask.
export function nanoEditPrompt(graph, nodeId) {
  const request = nanoPrompt(graph, nodeId);
  if (!request.images.some(image => image.mask) || (!request.target.data.objectEdit && request.target.data.nanoOutput === 'svg')) return request;
  const hard = nanoPrompt(graph, nodeId, { maskInput: true });
  const image = request.images.find(image => image.mask);
  if (request.target.data.objectEdit) hard.binary = true;
  else hard.images[0].asset = image.asset;
  return { ...request, hard };
}

export const hardMaskSize = size => !!size && Math.min(size.width, size.height) >= 512
  && Math.max(size.width, size.height) <= 8 * Math.min(size.width, size.height);
export const hardMaskPixels = 2048 ** 2;
export async function nanoBinaryMask(base, mask, binary = false) {
  if (!hardMaskSize(base.size) || base.size.width * base.size.height > hardMaskPixels || !mask?.bytes) return null;
  const bytes = await binaryEditMask(mask.bytes, base.size, binary);
  return bytes ? { mimeType: 'image/png', data: base64(bytes) } : null;
}

export const cents = usd => Math.round(usd * 100) / 100;
// Usage figures are shown only to people who may use the site's API keys.
export async function nanoStatus(user, env, directory, settings = nanoSettings(env)) {
  const allowed = await directory.nanoAllowed(user.email);
  if (!settings.configured || !allowed) return { configured: settings.configured, allowed };
  const { spentTodayUsd, teamSpentUsd, paused } = await directory.nanoUsage(user.email), pause = paused?.[settings.provider];
  return { configured: true, allowed: true, dailyUsd: settings.dailyUsd, spentTodayUsd: cents(spentTodayUsd), monthlyUsd: settings.monthlyUsd, teamSpentUsd: cents(teamSpentUsd), ...(pause ? { paused: pause } : {}) };
}

// The team's monthly budget and spend are for site admins. Everyone else sees only their own day's money, and that the
// month's budget is used up when it is, so a disabled Generate still says why.
export function personalStatus(status, siteRole) {
  if (siteRole || !status || typeof status !== 'object' || !('monthlyUsd' in status)) return status;
  const { monthlyUsd, teamSpentUsd, ...own } = status;
  return teamSpentUsd >= monthlyUsd ? { ...own, budgetUsedUp: true } : own;
}

export function base64(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
  return btoa(binary);
}

// Gemini field names and task-specific ordering live here (Google image generation guide, 2026-12-09).
const imageItem = ({ mimeType, data }, role) => ({ type: 'image', mime_type: mimeType, data,
  ...(role ? { annotations: [{ type: 'image_metadata', reference_type: role }] } : {}) });
const textItem = text => ({ type: 'text', text });
export function nanoRequest(prompt, references, { key, endpoint }, model = nanoModel, { aspectRatio, imageSize, nanoThinking, background, nanoOutput, task, mask } = {}) {
  const svg = nanoOutput === 'svg', mode = svg ? 'svg_layering' : task === 'upscale' ? task : undefined;
  const format = { ...(imageSize ? { image_size: imageSize } : {}), ...(aspectRatio && task !== 'upscale' ? { aspect_ratio: aspectRatio } : {}),
    ...(!svg && (imageSize === '8K' ? { mime_type: 'image/jpeg' }
      : background === 'transparent' || task === 'layers' ? { mime_type: 'image/png' } : {})),
    ...(!svg && background === 'transparent' ? { background } : {}) };
  const config = { ...(mode ? { image_config: { task: mode } } : {}), ...(nanoThinking && task !== 'upscale' ? { thinking_level: nanoThinking } : {}) };
  const input = task === 'upscale' ? references.map(image => imageItem(image))
    : task === 'layers' ? [imageItem(references[0]), textItem(prompt)]
    : mask ? [imageItem(references[0], 'base_image'), imageItem(mask, 'mask'), textItem(prompt), ...references.slice(1).map(image => imageItem(image))]
    : [textItem(prompt), ...references.flatMap((image, index) => [...(image.label ? [textItem(imageAttachment(image, index))] : []), imageItem(image)])];
  return { url: `${endpoint}/v1beta/interactions`, init: {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key, 'Api-Revision': apiRevision },
    body: JSON.stringify({ model, input, ...(svg ? { response_modalities: ['text', 'image'] } : {}),
      ...(mode || Object.keys(format).length ? { response_format: { type: 'image', ...format } } : {}),
      ...(Object.keys(config).length ? { generation_config: config } : {}), store: false }),
  } };
}

// The same request, asked to run in the background (https://aistudio.google.com/docs/background-execution): Google
// answers at once with an id and keeps the result until it is asked for, which it does only for a stored interaction
// ("Passing `background=True` with `store=False` returns a `400` error"). Only the body's last field changes, so a
// body of up to 20 MB is not parsed and written a second time. Undefined for a request this cannot be done to.
const stateless = '"store":false}';
// Asked of every call, so it only looks: the second copy is made when a call does go that way.
export const nanoCanBackground = init => typeof init?.body === 'string' && init.body.endsWith(stateless);
export const nanoBackground = init => nanoCanBackground(init)
  ? { ...init, body: `${init.body.slice(0, -stateless.length)}"store":true,"background":true}` } : undefined;
// How long to wait before each look at a background call; the last wait repeats. Google's examples wait 5 s.
export const backgroundPollDelays = Object.freeze([2000, 3000, 5000]);

export const nanoNeeds2K = size => !size || (Math.max(size.width, size.height) < 4096
  && Math.ceil(size.width / 32) * Math.ceil(size.height / 32) <= 2048);
export const nanoUpscaleTiers = (scale, size) => scale === 8 && nanoNeeds2K(size) ? ['2K', '8K'] : [`${scale}K`];
export const nanoUpscaleEstimate = imageSize => nanoEstimate({ references: 1, imageSize, thinking: false });

export function nanoLayersRequest(graph, nodeId) {
  const { target, images } = runInputs(graph, nodeId), text = target.data.text.trim();
  return { layers: true, target, images, prompt: 'Decompose the layers in this image into a background and separate foreground elements.'
    + (text ? ` Separate: ${text.replace(/[.!?]+$/, '')}.` : '') };
}

const blocked = new Set(['safety', 'recitation', 'language', 'prohibited_content', 'spii', 'blocklist', 'content_blocked', 'jailbreak', 'image_safety', 'image_prohibited_content', 'image_recitation', 'image_other']);
// Codes are snake_case, URIs in Interaction.errors, or gRPC names in older error bodies.
const errorCode = value => typeof value === 'string' ? value.split(/[/#]/).pop().toLowerCase() : '';
const clean = (value, length = 200) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, length) : '';

export function nanoError(status, code, message) {
  const busy = 'Nano Banana is busy right now. Try again in a minute.';
  if (blocked.has(code)) return new NanoError('refused', 'Nano Banana declined this prompt or its references (Google’s safety filters). Change them and try again.');
  if (code === 'quota_exceeded') return new NanoError('config', 'The site’s Gemini quota is used up for today. Wait for the reset or request an increase from Google.');
  if (status === 429 || [503, 504].includes(status) || ['rate_limit_exceeded', 'too_many_requests', 'resource_exhausted', 'service_unavailable', 'unavailable', 'deadline_exceeded'].includes(code)) return new NanoError('busy', busy);
  if ([401, 403].includes(status) || ['authentication', 'unauthenticated', 'permission_denied'].includes(code)) return new NanoError('key', 'Google rejected the site’s Gemini API key. Check GEMINI_API_KEY.');
  // "Your Prepay credit balance is depleted" (https://aistudio.google.com/docs/api-errors, read 2026-12-22).
  if (status === 402 || code === 'payment_required') return new NanoError('billing', 'The site’s Gemini account is out of credit.');
  if (status === 404 || code === 'model_not_found') return new NanoError('config', 'Nano Banana 3 is not available to the site’s Gemini key.');
  if (status === 400 || ['invalid_request', 'invalid_argument', 'parameter_unknown', 'failed_precondition', 'out_of_range'].includes(code)) {
    const detail = clean(message);
    return new NanoError('bad_request', `Nano Banana could not use this request${detail ? `: ${detail}` : '.'}`);
  }
  return new NanoError('upstream', `Nano Banana failed${status ? ` (${status})` : ''}. Try again.`);
}

const decodedImages = new WeakMap();
export const imageResponseTooLarge = (name = 'Nano Banana', bytes) => new NanoError('upstream', `${name} returned more than the board can hold${bytes >= 1048576 ? ` (over ${Math.floor(bytes / 1048576)} MB)` : ''}. Try a smaller size.`);

// A single image may use the whole cap only on calls that run alone in their room (8K); otherwise the board's image limit.
// Long strings the board never reads that were left out of an answer (image-response.mjs), by the answer's body.
const droppedStrings = new WeakMap();
export const answerDropped = body => (body && typeof body === 'object' && droppedStrings.get(body)) || [];
const fieldName = value => typeof value === 'string' && /^[\w.:-]{1,100}$/.test(value) ? value : undefined;
// The room's log does not outlive the call, so which limit an answer hit travels on the error to the run's record.
function answerTooLarge(name, info = {}) {
  const error = info.where === 'memory' ? new NanoError('busy', roomBusy) : imageResponseTooLarge(name, info.held);
  const facts = { answer: fieldName(info.where), key: fieldName(info.key), held: info.held, limit: info.limit, envelope: info.length, images: info.images };
  error.failure = Object.fromEntries(Object.entries(facts).filter(([, value]) => value !== undefined));
  return error;
}

// `reserved` and `take` let an answer heavier than the call reserved use what the room can still give (room-memory.mjs).
export async function readImageResponse(response, { maxBytes = maxImageResponseBytes, name = 'Nano Banana', imageLimit = Math.min(MAX_IMAGE_BYTES, maxBytes), stringLimit, reserved, take } = {}) {
  const { body, images, dropped } = await scanImageResponse(response.body, maxBytes, Math.min(imageLimit, maxBytes),
    info => { console.error('Image response too large:', JSON.stringify(info)); return answerTooLarge(name, info); }, { stringLimit, reserved, take });
  if (body && typeof body === 'object' && images?.length) decodedImages.set(body, images);
  if (body && typeof body === 'object' && dropped?.length) droppedStrings.set(body, dropped.slice(0, 4).map(({ key, bytes }) => ({ ...(fieldName(key) ? { key } : {}), bytes })));
  return body;
}

function decodeOutput(data, name, body, consume = false) {
  let bytes;
  try {
    const index = typeof data === 'string' && /^#\d+$/.test(data) ? Number(data.slice(1)) : -1;
    const images = decodedImages.get(body), decoded = images?.[index];
    if (decoded) { bytes = decoded; if (consume) images[index] = undefined; }
    else if (Uint8Array.fromBase64) bytes = Uint8Array.fromBase64(data);
    else { const binary = atob(data); bytes = new Uint8Array(binary.length); for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i); }
  }
  catch { throw new NanoError('upstream', `${name} returned an unreadable image. Try again.`); }
  return bytes;
}

export function decodeImage(data, name = 'Nano Banana', body, consume = false) {
  const bytes = decodeOutput(data, name, body, consume);
  let format;
  try { format = imageFormat(bytes); }
  catch { throw new NanoError('upstream', `${name} returned an image format the board cannot show.`); }
  return { bytes, format, contentType: imageTypes[format] };
}

// Every final image in the response, in order; thought steps can carry draft images, so only model output counts.
export function nanoResult(status, body, { output, limit = Infinity, deferDecode = false } = {}) {
  if (status < 200 || status > 299) {
    const error = body?.error;
    throw nanoError(status, errorCode(typeof error?.code === 'string' ? error.code : error?.status), error?.message);
  }
  if (!body || typeof body !== 'object') throw new NanoError('upstream', 'Nano Banana returned an unreadable response. Try again.');
  const blocks = [...(Array.isArray(body.steps) ? body.steps : []).filter(step => step?.type === 'model_output').flatMap(step => Array.isArray(step.content) ? step.content : []),
    ...(Array.isArray(body.outputs) ? body.outputs : [])];
  const imageBlocks = blocks.filter(block => block?.type === 'image' && typeof block.data === 'string' && block.data);
  const isSvg = block => typeof block.mime_type === 'string' && block.mime_type.toLowerCase().includes('svg');
  const svg = output === 'svg' && imageBlocks.find(isSvg);
  const decode = block => decodeImage(block.data, 'Nano Banana', body, deferDecode);
  const images = imageBlocks.filter(block => !isSvg(block)).slice(0, limit).map(block => deferDecode ? () => decode(block) : decode(block));
  if (!images.length) {
    const failure = Array.isArray(body.errors) ? body.errors[0] : undefined;
    if (failure || ['failed', 'cancelled'].includes(body.status)) throw nanoError(0, errorCode(failure?.code), failure?.message);
    const text = clean(blocks.filter(block => block?.type === 'text').map(block => block.text).join(' '));
    throw new NanoError('no_image', text ? `Nano Banana returned no image: “${text}”` : 'Nano Banana returned no image. Try rephrasing the prompt.');
  }
  if (output === 'svg' && !svg) throw new NanoError('no_image', 'Nano Banana returned no layered SVG. Try again.');
  return { images, usage: body.usage, ...(svg ? { svg: decodeOutput(svg.data, 'Nano Banana', body) } : {}) };
}

const tokens = value => Number.isFinite(value) && value > 0 ? value : 0;
// A deliberately high guess, used to reserve budget before the call and when Google reports no usage: the prompt at about
// 3 characters per token, each reference at full resolution, the chosen size's image and a generous thinking allowance.
const outputTokens = imageSize => nanoImageTokens[imageSize] || nanoPrices.imageTokens;
export function nanoEstimate({ promptLength = 0, references = 0, images = 1, imageSize, thinking } = {}) {
  const input = Math.ceil(promptLength / 3) + references * nanoPrices.imageTokens;
  return (input * nanoPrices.input + images * outputTokens(imageSize) * nanoPrices.imageOutput + (thinking === false ? 0 : nanoThinkingTokens[thinking] || nanoThinkingTokens.medium) * nanoPrices.textOutput) / 1e6;
}

// A description's reserve: the prompt, each reference as a full tile set, and a generous answer with thinking.
export function describeEstimate({ promptLength = 0, references = 0 } = {}) {
  return ((Math.ceil(promptLength / 3) + references * 1500) * describePrices.input + 6000 * describePrices.output) / 1e6;
}
export function describeCost(usage, fallback) {
  if (!usage || typeof usage !== 'object' || !(Number.isFinite(usage.total_input_tokens) || Number.isFinite(usage.total_output_tokens))) return describeEstimate(fallback);
  return (tokens(usage.total_input_tokens) * describePrices.input + (tokens(usage.total_output_tokens) + tokens(usage.total_thought_tokens)) * describePrices.output) / 1e6;
}

// The written answer of a describe call; errors read like those of image calls.
export function describeResult(status, body) {
  if (status < 200 || status > 299) {
    const error = body?.error;
    throw nanoError(status, errorCode(typeof error?.code === 'string' ? error.code : error?.status), error?.message);
  }
  if (!body || typeof body !== 'object') throw new NanoError('upstream', 'Gemini returned an unreadable response. Try again.');
  const blocks = [...(Array.isArray(body.steps) ? body.steps : []).filter(step => step?.type === 'model_output').flatMap(step => Array.isArray(step.content) ? step.content : []),
    ...(Array.isArray(body.outputs) ? body.outputs : [])];
  const text = blocks.filter(block => block?.type === 'text' && typeof block.text === 'string').map(block => block.text).join('\n\n').trim();
  if (!text) {
    const failure = Array.isArray(body.errors) ? body.errors[0] : undefined;
    if (failure || ['failed', 'cancelled'].includes(body.status)) throw nanoError(0, errorCode(failure?.code), failure?.message);
    throw new NanoError('no_text', 'Gemini returned no description. Try again.');
  }
  return { text, usage: body.usage };
}

// What the call cost, from the usage Google returned with it.
export function nanoCost(usage, fallback) {
  if (!usage || typeof usage !== 'object' || !(Number.isFinite(usage.total_input_tokens) || Number.isFinite(usage.total_output_tokens))) return nanoEstimate(fallback);
  const image = (Array.isArray(usage.output_tokens_by_modality) ? usage.output_tokens_by_modality : []).find(entry => String(entry?.modality).toLowerCase() === 'image');
  const imageTokens = image ? tokens(image.tokens) : Math.min(tokens(usage.total_output_tokens) || Infinity, (fallback?.images ?? 1) * outputTokens(fallback?.imageSize)), text = Math.max(0, tokens(usage.total_output_tokens) - imageTokens);
  return (tokens(usage.total_input_tokens) * nanoPrices.input + imageTokens * nanoPrices.imageOutput + (text + tokens(usage.total_thought_tokens)) * nanoPrices.textOutput) / 1e6;
}

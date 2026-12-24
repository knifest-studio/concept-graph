import { objectEditNanoOnly } from '../src/object-edits.mjs';
import { gptImageModel, isDescribe, isUpscale } from '../graph.mjs';
import { decodeImage, localEndpoint, NanoError, nanoPrompt, nanoSettings, nanoStatus } from './nano-banana.mjs';

// Images API contract and prices supplied from the official docs, read 2026-11-13:
// https://developers.openai.com/api/reference/resources/images and https://developers.openai.com/api/docs/pricing
export { gptImageModel };
export const gptImagePrices = Object.freeze({ readOn: '2026-11-13', textInput: 5, imageInput: 8, imageOutput: 30 });
const endpoint = 'https://api.openai.com', maxDataUrl = 20971520;
// Besides the image, an Images API answer holds only short strings the board reads; a longer one is left out.
export const gptAnswerStringLimit = 64 * 1024;

export function gptImageSettings(env) {
  return { ...nanoSettings(env), provider: 'openai', configured: typeof env.OPENAI_API_KEY === 'string' && !!env.OPENAI_API_KEY.trim(),
    endpoint: localEndpoint(env.GPT_IMAGE_ENDPOINT) || endpoint };
}
export const gptImageStatus = (user, env, directory) => nanoStatus(user, env, directory, gptImageSettings(env));

export function gptImagePrompt(graph, nodeId) {
  if (graph.nodes.find(node => node.id === nodeId)?.data.objectEdit) throw new NanoError('bad_request', objectEditNanoOnly);
  const request = nanoPrompt(graph, nodeId, { maskInput: true, leadEdited: true });
  if (isDescribe(request.target) || isUpscale(request.target)) throw new NanoError('bad_request', 'GPT Image only generates images.');
  if (request.prompt.length > 32000) throw new NanoError('bad_request', 'Connected text is too long for GPT Image (32,000 characters). Disconnect some context.');
  return request;
}

// A prompt without a chosen shape or size gets the preset nearest the edited image's shape (as on image nodes, aspect is
// height / width); a chosen one gets the size graph.mjs works out (resolveGeneration), passed in as `size`.
export function gptImageSize(aspect = 1) {
  const ratio = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  return [[1, '1024x1024'], [2 / 3, '1536x1024'], [1.5, '1024x1536']]
    .sort((a, b) => Math.abs(Math.log(ratio / a[0])) - Math.abs(Math.log(ratio / b[0])))[0][1];
}

export function gptImageRequest(prompt, references, { key, endpoint: base = endpoint, aspect, mask, size, quality = 'medium', background } = {}) {
  // Without a chosen size the output keeps the shape of the image being edited, as Nano Banana does.
  const edited = references[0]?.size;
  if (!(aspect > 0) && edited?.width > 0 && edited?.height > 0) aspect = edited.height / edited.width;
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 32000) throw new NanoError('bad_request', 'GPT Image needs a prompt of at most 32,000 characters.');
  if (references.length > 16) throw new NanoError('bad_request', 'GPT Image accepts at most 16 reference images.');
  const imageUrl = image => {
    const image_url = `data:${image.mimeType};base64,${image.data}`;
    // An image left out of the text (request-body.mjs) counts at the length it will have.
    if (image_url.length - image.data.length + (image.dataLength ?? image.data.length) > maxDataUrl) throw new NanoError('bad_request', 'A reference image is too large for GPT Image. Use a smaller image.');
    return { image_url };
  };
  const images = references.map(imageUrl);
  if (mask && (!images.length || mask.mimeType !== 'image/png' || references[0].mimeType !== 'image/png'
    || !mask.size?.width || mask.size.width !== references[0].size?.width || mask.size.height !== references[0].size?.height)) throw new NanoError('bad_request', 'The mask and its image must be PNGs with the same dimensions. Paint the mask again.');
  return { url: `${base}/v1/images/${images.length ? 'edits' : 'generations'}`, init: {
    method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: gptImageModel, prompt, n: 1, size: size || gptImageSize(aspect), quality, output_format: 'png', ...(background ? { background } : {}), moderation: 'auto', ...(images.length ? { images } : {}), ...(mask ? { mask: imageUrl(mask) } : {}) }),
  } };
}

// OpenAI refuses requests by where they come from: 403, code unsupported_country_region_territory, "Country, region, or
// territory not supported". On a shared board that has little to do with who started the run (relay.mjs), so the refusals
// come and go. Such a 403, or one without an OpenAI error (an edge block page), is not billed, so the call is sent again:
// by the site itself where `relayFor` allows it, and after these pauses. Other 403s (organization verification, say)
// fail at once.
export const forbiddenRetryDelays = Object.freeze([10000, 20000, 30000]);
export const retriesForbidden = (status, body) => status === 403 && !/verif/i.test(String(body?.error?.message || ''))
  && (!body?.error?.code || body.error.code === 'unsupported_country_region_territory');
// Whether OpenAI serves people where a request came from: true, false, or undefined when its address cannot tell. A call
// the site sends itself does not say where the person is, so the site keeps to the rule it signed: "Customer and End
// Users may not access or offer access to the Services outside of the Supported Countries and Territories" (Services
// Agreement, 16.12, https://openai.com/policies/services-agreement/). The list is
// https://developers.openai.com/api/docs/supported-countries. It has Ukraine "with certain exceptions" and does not name
// them; Ukraine's government said they are the occupied territories
// (https://forbes.ua/news/openai-rozblokuvala-chatgpt-dlya-ukraini-fedorov-18022023-11820). Crimea and Sevastopol are
// occupied whole. Donetsk, Luhansk, Kherson and Zaporizhzhia regions are in large part, and a region code does not tell
// that part from the rest. Small occupied parts of other regions are not told apart. All read 2026-12-22.
const supported = new Set(('AD AE AF AG AL AM AO AR AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BR BS BT BW BZ CA CD CF CG CH CI CL CM CO CR CV CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET '
  + 'FI FJ FM FO FR GA GB GD GE GF GH GL GM GN GP GQ GR GT GW GY HN HR HT HU ID IE IL IN IQ IS IT JM JO JP KE KG KH KI KM KN KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN '
  + 'MQ MR MT MU MV MW MX MY MZ NA NC NE NG NI NL NO NP NR NZ OM PA PE PF PG PH PK PL PM PS PT PW PY QA RE RO RS RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SZ TD TF TG TH TJ TL TM TN TO TR '
  + 'TT TV TW TZ UA UG US UY UZ VA VC VN VU WF WS YE YT ZA ZM ZW').split(' '));
// By ISO 3166-2:UA, in the order named above.
const occupied = new Set(['43', '40']), partlyOccupied = new Set(['14', '09', '65', '23']);
export function openaiServes(cf) {
  const country = cf?.country, region = cf?.regionCode;
  // XX is an address without a country, T1 is Tor.
  if (!country || country === 'XX' || country === 'T1') return undefined;
  if (country === 'UA' && (!region || partlyOccupied.has(region))) return undefined;
  return supported.has(country) && !(country === 'UA' && occupied.has(region));
}
// Which GPT calls of a person the site sends itself (relay.mjs): 'refused' for those OpenAI refused for their place, 'first'
// for all of them, null for none. `OPENAI_RELAY`, `all` or board ids separated by commas or spaces, asks for 'first', and
// is the owner's word that everyone who uses GPT there works where OpenAI serves people. That settles an address that
// cannot tell; one that is surely elsewhere stays as it is.
export function relayFor(env, board, served) {
  const names = String(env.OPENAI_RELAY || '').split(/[\s,]+/).filter(Boolean);
  if (served === false) return null;
  if (names.includes('all') || (!!board && names.includes(board))) return 'first';
  return served ? 'refused' : null;
}
// What a failed answer says about itself, for the owner's alert and the run's record: no prompt, message or key, only
// fixed fields. The record leaves some out (boardFailure in board-room.mjs).
const fact = value => typeof value === 'string' && /^[\w.:-]{1,100}$/.test(value) ? value : undefined;
export function providerFailure(response, body, extra = {}) {
  const error = body?.error && typeof body.error === 'object' ? body.error : {};
  const fields = { status: response.status, code: fact(error.code), type: fact(error.type), json: !!body, requestId: fact(response.headers?.get('x-request-id')), ray: fact(response.headers?.get('cf-ray')), ...extra };
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
}
// The Cloudflare data centre this code runs in and the country its traffic is placed in, from Cloudflare's own trace page.
export async function serverPlace(fetcher = fetch) {
  try {
    const text = await (await fetcher('https://www.cloudflare.com/cdn-cgi/trace', { signal: AbortSignal.timeout(3000) })).text();
    const field = name => text.match(new RegExp(`^${name}=([A-Z]{2,3})$`, 'm'))?.[1];
    return Object.fromEntries([['colo', field('colo')], ['loc', field('loc')]].filter(([, value]) => value));
  } catch { return {}; }
}

export function gptImageError(status, code = '', message = '') {
  if (code === 'insufficient_quota' || status === 402 || /billing|credit balance|out of credit/i.test(`${code} ${message}`)) return new NanoError('billing', 'The site’s OpenAI account is out of credit or needs billing set up.');
  if (/moderation_blocked|content_policy|safety/i.test(code) || (status === 400 && /content policy|safety|moderation/i.test(message))) return new NanoError('refused', 'GPT Image declined this prompt or its references (OpenAI’s safety filters). Change them and try again.');
  if (status === 401) return new NanoError('key', 'OpenAI rejected the site’s API key. Check OPENAI_API_KEY.');
  if (status === 403 && /verif/i.test(message)) return new NanoError('config', 'The site’s OpenAI organization must be verified to use GPT Image.');
  if (status === 403 && code === 'unsupported_country_region_territory') return new NanoError('region', 'OpenAI turned the request away because of the region it was sent from. Use another model, or try again later.');
  if (status === 403) return new NanoError('config', 'OpenAI denied access to GPT Image. Check the API key and organization.');
  if (status === 429 || [503, 504].includes(status) || code === 'rate_limit_exceeded') return new NanoError('busy', 'GPT Image is busy right now. Try again in a minute.');
  if (status === 404 || code === 'model_not_found') return new NanoError('config', 'GPT Image is not available to the site’s OpenAI key.');
  // Provider messages may echo request data; keep unexpected details out of the shared board.
  if (status === 400) return new NanoError('bad_request', 'GPT Image could not use this request. Check the prompt and reference images.');
  return new NanoError('upstream', `GPT Image failed${status ? ` (${status})` : ''}. Try again.`);
}

export function gptImageResult(status, body) {
  if (status < 200 || status > 299) throw gptImageError(status, body?.error?.code || body?.error?.type, body?.error?.message);
  if (!body || typeof body !== 'object') throw new NanoError('upstream', 'GPT Image returned an unreadable response. Try again.');
  const images = (Array.isArray(body.data) ? body.data : []).filter(item => typeof item?.b64_json === 'string' && item.b64_json).map(item => decodeImage(item.b64_json, 'GPT Image', body));
  if (!images.length) throw new NanoError('no_image', 'GPT Image returned no image. Try rephrasing the prompt.');
  return { images, usage: body.usage };
}

const tokens = value => Number.isFinite(value) && value >= 0 ? value : 0;
// OpenAI publishes no per-image figures for 2.5 Flare. These follow gpt-image-2's at 1024² (low $0.006, medium $0.053,
// high $0.211: about a ninth and four times medium) times two: a month of logged usage (December 2026)
// came to $0.06 an image on average and rarely over $0.15. A larger chosen size holds more
// in proportion to its pixels beyond the 1536×1024 preset that the flat medium figure already covers.
export const gptQualityFactors = Object.freeze({ low: .25, medium: 1, high: 4 });
const presetMegapixels = 1536 * 1024 / 1e6;
export function gptImageEstimate({ promptLength = 0, references = 0, images = 1, quality = 'medium', megapixels } = {}) {
  // Hold more than a typical image of that quality and size costs, including generously sized reference inputs.
  const scale = (gptQualityFactors[quality] ?? 1) * Math.max(1, (Number(megapixels) || 0) / presetMegapixels);
  return images * .1 * scale + (Math.ceil(promptLength / 3) * gptImagePrices.textInput + references * 16000 * gptImagePrices.imageInput) / 1e6;
}
export function gptImageCost(usage, fallback) {
  if (!Number.isFinite(usage?.input_tokens) || !Number.isFinite(usage?.output_tokens)) return gptImageEstimate(fallback);
  const input = tokens(usage.input_tokens), detail = usage.input_tokens_details;
  const image = Math.min(input, Number.isFinite(detail?.image_tokens) ? tokens(detail.image_tokens) : fallback?.references ? input : 0);
  const text = Number.isFinite(detail?.text_tokens) ? tokens(detail.text_tokens) : input - image;
  const output = Number.isFinite(usage.output_tokens_details?.image_tokens) ? tokens(usage.output_tokens_details.image_tokens) : tokens(usage.output_tokens);
  return (text * gptImagePrices.textInput + image * gptImagePrices.imageInput + output * gptImagePrices.imageOutput) / 1e6;
}

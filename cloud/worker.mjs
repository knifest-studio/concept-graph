import { segmentRoute } from './segment.mjs';
import { hasAlpha, headerBytes } from './reference-prep.mjs';
import { videoStatus, storeVideoMp4 } from './video.mjs';
import { mcpUploadAge, verifyMcpFile, verifyMcpUpload, verifyModelInput, verifyVectorizeInput, verifyVideoInput } from './auth.mjs';
import { modelAssetPattern } from '../src/model-assets.mjs';
import { getServerByName, routePartykitRequest } from 'partyserver';
import { OAuthProvider } from '@cloudflare/workers-oauth-provider';
import { devLoginEnabled, googleCallback, googleSignIn, recordLogin, sessionCookie, sessionIdentity, sessionUser, signSession, validateName } from './auth.mjs';
import { assetPattern, imageFormat, imageTypes, assetTypes, readBody, MAX_IMAGE_BYTES } from './assets.mjs';
import { svgDownloadHeaders } from '../src/image-edits.mjs';
import { privacyHtml } from './privacy.mjs';
import { NanoError, nanoSettings, nanoStatus, ownersProblem, personalStatus, unavailable } from './nano-banana.mjs';
import { gptImageStatus, openaiServes } from './gpt-image.mjs';
import { model3dStatus, storeModelGlb } from './model3d.mjs';
import { meshyAnimations, meshyConvert } from './meshy-tools.mjs';
import { mocapStatus } from './mocap.mjs';
import { upscaleSettings } from './upscale.mjs';
import { canEdit } from './access.mjs';
import { imageSize, isSiteGenerator } from '../graph.mjs';
import { helperDownloadType } from '../src/helper-download.mjs';
import { clipPattern } from '../src/waiting-videos.mjs';
import { mcpApi } from './mcp.mjs';
import { agentsRoute } from './agents.mjs';
import { agentScopes, authorize } from './oauth.mjs';
import { purgeTrash } from './trash.mjs';
import { voiceIce } from './voice.mjs';
import { archiveKey } from './run-archive.mjs';
import { analyticsRoute, purgeAnalytics } from './analytics.mjs';
import { templateCopy } from './template-copy.mjs';
import { alertQuiet, telegramSender } from './alerts.mjs';
import { WorkerEntrypoint } from 'cloudflare:workers';

export { BoardRoom } from './board-room.mjs';
export { Directory } from './directory.mjs';
export { Relay } from './relay.mjs';

// The site's watcher (cloud/watch) writes to the owner through this. It has no fetch, so nothing on the internet
// reaches it: only a Worker of the same account that binds to it, and the bot token stays with the site.
export class Alerts extends WorkerEntrypoint {
  async send(text) { return await telegramSender(this.env)?.(String(text).slice(0, 4096)) ?? false; }
}

const boardPattern = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/;
const json = (value, status = 200, headers = {}) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
const error = (message, status) => json({ error: message }, status);
const directory = env => env.Directory.get(env.Directory.idFromName('boards'));
// Only this site may frame its pages (the app frames its own pose page), so another site cannot overlay them to steal
// clicks. public/_headers says the same for the files Cloudflare serves without running this Worker.
const pageHeaders = { 'Content-Security-Policy': "frame-ancestors 'self'", 'X-Frame-Options': 'SAMEORIGIN', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' };
async function page(pending) {
  const response = await pending, next = new Response(response.body, response);
  for (const [key, value] of Object.entries(pageHeaders)) next.headers.set(key, value);
  return next;
}

async function body(request, limit = 64 * 1024) {
  try {
    const value = JSON.parse(new TextDecoder().decode(await readBody(request, limit)));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch (cause) {
    throw Object.assign(new Error(cause.status === 413 ? cause.message : 'Invalid JSON body.'), { status: cause.status || 400 });
  }
}

function name(value, max = 40) {
  try { return validateName(value, max); }
  catch (cause) { throw Object.assign(cause, { status: 400 }); }
}

// The room trusts these headers to say who connected and what they may do, so no copy a client sent reaches it.
function admitted(request, role, user) {
  const next = new Request(request);
  for (const key of [...next.headers.keys()]) if (key.startsWith('x-concept-graph-') || key === 'x-partykit-props') next.headers.delete(key);
  next.headers.set('x-concept-graph-role', role); next.headers.set('x-concept-graph-email', user.email);
  // The display name, for the board's version history; headers carry ASCII only.
  next.headers.set('x-concept-graph-name', encodeURIComponent(user.name || ''));
  next.headers.set('x-concept-graph-color', user.color || '#6b6e89');
  return next;
}

// Everyone connected to the board gets their new role at once; if this fails, they get it when they next connect.
// The owner, if they are on the board, hears at once that someone asked for access.
async function announceRequest(env, id, request) {
  try { await (await getServerByName(env.BoardRoom, id)).accessRequested(request); }
  catch (cause) { console.error('Could not tell the board about an access request:', cause); }
}

async function refreshRoom(env, id) {
  try { await (await getServerByName(env.BoardRoom, id)).refreshAccess(); }
  catch (cause) { console.error('Could not update access on the open board:', cause); }
}

// Everyone who has signed in, most recent first, so admins can grant access without typing addresses. Null when the
// list cannot be read (D1 refuses queries once the day's allowance is used up), so nobody is shown as never signed in.
async function signedIn(env) {
  try { return ((await env.DB.prepare('SELECT email, name, last_login_at AS lastLoginAt FROM users ORDER BY last_login_at DESC LIMIT 1000').all()).results || []).map(({ email, name, lastLoginAt }) => ({ email, name, lastLoginAt })); }
  catch (cause) { console.error('Could not read who has signed in:', cause); return null; }
}

// Site admins choose image and per-person 3D access; the site owner also chooses the admins.
async function teamRoute(request, env, user, url) {
  const store = directory(env), shown = async access => json({ access: { ...access, people: await signedIn(env) } });
  if (request.method === 'GET') {
    const access = await store.teamAccess(user.email);
    return access ? shown(access) : error('Only site admins can see generation access.', 403);
  }
  if (request.method !== 'PATCH') return error('Method not allowed.', 405);
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return error('Invalid origin.', 403);
  const input = await body(request), result = await store.changeTeamAccess(user.email, { nano: input.nano, model3d: input.model3d, video: input.video, admin: input.admin, request: input.request });
  return result.error ? error(result.error, result.status) : shown(result.access);
}

// Presence for the admin panel never fails the request that carries it.
const noteSeen = (store, person, board) => Promise.resolve().then(() => store.seen(person, board)).catch(cause => console.error('Could not record who is online:', cause));

// The site owner's admin panel: who signed in, who is online now and on which board, their boards, team-key generations,
// spending this month and AI agent. The names and sign-in dates come from D1, which may be
// over its daily allowance: then the panel still shows everyone the site's own records know.
async function adminRoute(request, env, user) {
  if (request.method !== 'GET') return error('Method not allowed.', 405);
  const store = directory(env);
  if (await store.siteRole(user.email) !== 'owner') return error('Only the site owner can open the admin panel.', 403);
  let accounts = [], signIns = true;
  try { accounts = ((await env.DB.prepare('SELECT email, name, created_at AS joinedAt, last_login_at AS lastLoginAt FROM users ORDER BY last_login_at DESC LIMIT 1000').all()).results || []).map(({ email, name, joinedAt, lastLoginAt }) => ({ email, name, joinedAt, lastLoginAt })); }
  catch (cause) { signIns = false; console.error('Could not read who has signed in:', cause); }
  const panel = await store.adminPeople(user.email, accounts);
  return panel ? json({ admin: { ...panel, signIns } }) : error('Only the site owner can open the admin panel.', 403);
}

// Tabs opened before the daily limit was money read it from these names and would refuse to generate without them; they
// show whole dollars as if they were images. Safe to delete once no such tab is left (January 2027).
const withOldLimits = status => ({ ...Object.fromEntries(Object.entries(status).map(([key, value]) => [key, typeof value?.dailyUsd === 'number' ? withOldLimits(value) : value])),
  ...(typeof status.dailyUsd === 'number' ? { dailyImages: status.dailyUsd, usedToday: Math.floor(status.spentTodayUsd) } : {}) });

// Only the site owner sees who spent what on the team's keys, by month, with the names people signed in with.
async function spendingRoute(request, env, user, url) {
  if (request.method !== 'GET') return error('Method not allowed.', 405);
  const spending = await directory(env).spending(user.email, url.searchParams.get('month'));
  if (!spending) return error('Only the site owner can see spending.', 403);
  const names = new Map((await signedIn(env) || []).map(person => [person.email, person.name])), { dailyUsd, monthlyUsd } = nanoSettings(env);
  return json({ spending: { ...spending, dailyUsd, monthlyUsd, people: spending.people.map(person => ({ ...person, name: names.get(person.email) || null })) } });
}

// Generation runs in the board's room, which holds the board; the Worker only checks who may spend the site's key.
async function nanoRoute(request, env, user, url, boardId, runId) {
  if (request.method !== 'POST') return error('Method not allowed.', 405);
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return error('Invalid origin.', 403);
  const board = boardPattern.test(boardId) && await directory(env).boardFor(boardId, user.email);
  if (!board) return error('Board not found.', 404);
  if (!canEdit(board.role)) return error(board.role ? 'You can only view this board.' : 'You don’t have access to this board.', 403);
  if (runId !== undefined) {
    if (!boardPattern.test(runId)) return error('Generation not found.', 404);
    const result = await (await getServerByName(env.BoardRoom, boardId)).cancelNano({ runId, email: user.email });
    return result.error ? error(result.error, result.status) : json({ ok: true });
  }
  // The room checks setup and the image or 3D allowed list for the saved node.
  const input = await body(request), counter = value => Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  if (typeof input.nodeId !== 'string' || !input.nodeId || input.nodeId.length > 120) return error('Choose a prompt to generate.', 400);
  if (input.generator !== undefined && !isSiteGenerator(input.generator)) return error('Choose a site generator.', 400);
  // `settings: 1` comes from pages that show generation settings, `2` from those that show each generator's own; the room
  // refuses older pages a run that uses what they cannot show, in the browser's language, since they cannot translate it.
  const result = await (await getServerByName(env.BoardRoom, boardId)).startNano({ nodeId: input.nodeId, generator: input.generator, view: input.view, client: counter(input.client), clock: counter(input.clock), requester: { ...user, served: openaiServes(request.cf) }, settings: [1, 2].includes(input.settings) ? input.settings : 0, siteOrigin: url.origin, languages: request.headers.get('Accept-Language')?.slice(0, 200) });
  return result.error ? json({ error: result.error, ...(result.resizeAssets ? { resizeAssets: result.resizeAssets } : {}) }, result.status) : json({ run: result.run }, 202);
}

// Anyone who may open a board sees its versions; restoring one changes the board, so it takes edit access.
async function versionRoute(request, env, user, url, boardId, versionId) {
  const board = boardPattern.test(boardId) && await directory(env).boardFor(boardId, user.email);
  if (!board) return error('Board not found.', 404);
  if (!board.role) return error('You don’t have access to this board.', 403);
  const room = await getServerByName(env.BoardRoom, boardId);
  if (versionId === undefined) return request.method === 'GET' ? json({ versions: await room.listVersions() }) : error('Method not allowed.', 405);
  if (request.method !== 'POST') return error('Method not allowed.', 405);
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return error('Invalid origin.', 403);
  if (!canEdit(board.role)) return error('You can only view this board.', 403);
  const result = await room.restoreVersion({ id: versionId, user: { name: user.name, email: user.email } });
  return result.error ? error(result.error, result.status) : json(result);
}

// One file of a board's old generations, which its document lists (run-archive.mjs). Files never change once written, so
// a browser keeps them.
async function historyRoute(request, env, user, boardId, file) {
  if (request.method !== 'GET') return error('Method not allowed.', 405);
  const board = boardPattern.test(boardId) && await directory(env).boardFor(boardId, user.email);
  if (!board) return error('Board not found.', 404);
  if (!board.role) return error('You don’t have access to this board.', 403);
  const key = archiveKey(boardId, file), object = key && await env.FILES.get(key);
  if (!object) return error('History not found.', 404);
  return new Response(object.body, { encodeBody: 'manual', headers: { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' } });
}

// A file a signed link names, whole or by byte range (MP4 only): only a request that asks for a range gets one (206);
// a plain fetch, as fal or curl makes, gets the whole file (200).
async function signedAsset(request, env, asset, key = `assets/${asset}`) {
  const method = request.method;
  if (!['GET', 'HEAD'].includes(method)) return error('Method not allowed.', 405);
  const ranged = asset.endsWith('.mp4') && request.headers.has('Range');
  const object = method === 'HEAD' && (modelAssetPattern.test(asset) || key.startsWith('exports/')) ? await env.FILES.head(key) : await env.FILES.get(key, ranged ? { range: request.headers } : undefined);
  if (!object) return error('Asset not found.', 404);
  const headers = { 'Content-Type': assetTypes[asset.split('.').pop()], 'Content-Length': String(object.size), 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...(asset.endsWith('.svg') ? svgDownloadHeaders(asset) : {}) };
  if (asset.endsWith('.fbx')) headers['Content-Disposition'] = `attachment; filename="${asset}"`;
  if (asset.endsWith('.mp4')) {
    headers['Accept-Ranges'] = 'bytes';
    if (ranged && object.range) { const range = object.range, offset = Number.isFinite(range.suffix) ? object.size - range.suffix : Number.isFinite(range.offset) ? range.offset : 0, length = Number.isFinite(range.length) ? range.length : object.size - offset; headers['Content-Range'] = `bytes ${offset}-${offset + length - 1}/${object.size}`; headers['Content-Length'] = String(length); }
  }
  return new Response(method === 'HEAD' ? null : object.body, { status: ranged && object.range ? 206 : 200, headers });
}

// An agent's shell sends a file to the link upload_image, upload_model or upload_video gave (cloud/mcp.mjs). The link
// names the new asset's ID, so it stores one file; board uploads check the person can still edit that board.
const uploadKinds = { image: Object.keys(imageTypes), model: ['glb'], video: ['mp4'] };
async function mcpUpload(request, env, id, token) {
  const grant = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/.test(id) && await verifyMcpUpload(token, id, env.SESSION_SECRET);
  if (!grant || !uploadKinds[grant.kind]) return error(`Upload link expired or invalid. Links last ${mcpUploadAge / 60} minutes; ask for a new one.`, 403);
  if (!['PUT', 'POST'].includes(request.method)) return error('Send the file with PUT, e.g. curl -T file.', 405);
  for (const extension of uploadKinds[grant.kind]) if (await env.FILES.head(`assets/${id}.${extension}`)) return error('This upload link was already used. Ask for a new one.', 409);
  if (grant.kind !== 'image') {
    const board = boardPattern.test(grant.boardId || '') && await directory(env).boardFor(grant.boardId, grant.who);
    if (!board?.role) return error('Board not found.', 404);
    if (!canEdit(board.role)) return error('You can only view this board.', 403);
  }
  try {
    if (grant.kind === 'model') return json({ asset: `${id}.glb`, bytes: await storeModelGlb(request, env.FILES, `${id}.glb`, request.signal) });
    if (grant.kind === 'video') return json({ asset: `${id}.mp4`, bytes: await storeVideoMp4(request, env.FILES, `${id}.mp4`, request.signal) });
    const bytes = await readBody(request, MAX_IMAGE_BYTES), format = imageFormat(bytes), asset = `${id}.${format}`;
    await env.FILES.put(`assets/${asset}`, bytes, { httpMetadata: { contentType: imageTypes[format] } });
    return json({ asset, bytes: bytes.length });
  } catch (cause) { return error(cause.status === 413 ? 'Images can be at most 30 MB.' : cause.message, cause.status === 413 ? 413 : 400); }
}

async function route(request, env) {
  const url = new URL(request.url), path = url.pathname, method = request.method;
  if (path === '/api/alerts/test' && method === 'POST') return alertTest(request, env);
  if (path === '/api/health' && method === 'GET') return health(env);
  if (path === '/concept-graph-helper-downloads.json') {
    if (!['GET', 'HEAD'].includes(method)) return error('Method not allowed.', 405);
    const object = await env.FILES[method === 'HEAD' ? 'head' : 'get']('downloads/concept-graph-helper-downloads.json');
    if (!object) {
      const response = error('Helper downloads not found.', 404);
      return method === 'HEAD' ? new Response(null, response) : response;
    }
    return new Response(method === 'HEAD' ? null : object.body, { headers: {
      'Content-Type': 'application/json', 'Cache-Control': 'no-store',
      'Content-Length': String(object.size), 'X-Content-Type-Options': 'nosniff'
    } });
  }
  if (path === '/privacy') {
    if (!['GET', 'HEAD'].includes(method)) return error('Method not allowed.', 405);
    return new Response(method === 'HEAD' ? null : privacyHtml, { headers: { ...pageHeaders, 'Content-Type': 'text/html; charset=utf-8' } });
  }
  // Waiting clips we may not redistribute are hosted rather than bundled: scripts/upload-waiting-clips.mjs puts them
  // in storage under clips/, so they stay out of the repository and the release packages. An empty index is the
  // normal answer before anything is uploaded, and the app falls back to the clips it ships with.
  if (path.startsWith('/clips/')) {
    if (!['GET', 'HEAD'].includes(method)) return error('Method not allowed.', 405);
    const file = path.slice('/clips/'.length), index = file === 'index.json';
    if (!index && !clipPattern.test(file)) return error('Clip not found.', 404);
    const object = await env.FILES[method === 'HEAD' ? 'head' : 'get'](`clips/${file}`);
    if (!object) return index ? json([], 200, { 'Cache-Control': 'public, max-age=300' }) : error('Clip not found.', 404);
    const headers = {
      'Content-Type': index ? 'application/json' : 'video/mp4',
      'Cache-Control': index ? 'public, max-age=300' : 'public, max-age=31536000, immutable',
      'ETag': object.httpEtag,
      'X-Content-Type-Options': 'nosniff'
    };
    if (request.headers.get('If-None-Match')?.split(',').some(tag => ['*', object.httpEtag, `W/${object.httpEtag}`].includes(tag.trim()))) return new Response(null, { status: 304, headers });
    return new Response(method === 'HEAD' ? null : object.body, { headers: { ...headers, 'Content-Length': String(object.size) } });
  }
  // Board links load the app, which signs the person in and then opens the board.
  // The analytics page is the app: it signs the person in and shows data only to site admins; /api/analytics checks again.
  if (/^\/b\/[^/]+\/?$/.test(path) || path === '/admin/analytics' || path === '/admin') return ['GET', 'HEAD'].includes(method) ? page(env.ASSETS.fetch(new Request(new URL('/', url), { method, headers: request.headers }))) : error('Method not allowed.', 405);
  if (path === '/oauth/authorize') return authorize(request, env);
  if (path === '/api/auth/google') return method === 'GET' ? googleSignIn(request, env) : error('Method not allowed.', 405);
  if (path === '/api/auth/google/callback') return method === 'GET' ? googleCallback(request, env) : error('Method not allowed.', 405);
  if (path === '/api/auth/config') return method === 'GET' ? json({ devLogin: devLoginEnabled(request, env) }) : error('Method not allowed.', 405);
  if (path === '/api/auth/dev') {
    if (!devLoginEnabled(request, env)) return error('Not found.', 404);
    if (method !== 'POST') return error('Method not allowed.', 405);
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin) return error('Invalid origin.', 403);
    if (!env.SESSION_SECRET) return error('Cloud sign-in is not configured.', 503);
    const input = await body(request);
    let user;
    try { user = sessionIdentity(input); }
    catch (cause) { return error(cause.message, 400); }
    const cookie = sessionCookie(await signSession(user, env.SESSION_SECRET), url);
    await recordLogin(user, env);
    return json({ user, siteRole: await directory(env).siteRole(user.email) }, 200, { 'Set-Cookie': cookie });
  }
  if (path.startsWith('/api/video-inputs/')) {
    const asset = path.slice('/api/video-inputs/'.length);
    if (!/^[\da-f-]{36}\.(png|jpg|webp|mp4)$/.test(asset) || !await verifyVideoInput(url.searchParams.get('token'), asset, env.SESSION_SECRET)) return error('Image link expired or invalid.', 403);
    return signedAsset(request, env, asset);
  }
  if (path.startsWith('/api/vectorize-inputs/')) {
    const key = path.slice('/api/vectorize-inputs/'.length);
    const imageKey = /^(?:assets\/[\da-f-]{36}\.(?:png|jpg|webp)|derived\/[\da-f-]{36}\.(?:png|jpg|gif|webp)\/vector-[a-z\d]+\.(?:png|webp))$/;
    if (!imageKey.test(key) || !await verifyVectorizeInput(url.searchParams.get('token'), key, env.SESSION_SECRET)) return error('Image link expired or invalid.', 403);
    return signedAsset(request, env, key.split('/').at(-1), key);
  }
  if (path.startsWith('/api/model-inputs/')) {
    const asset = path.slice('/api/model-inputs/'.length);
    if (!modelAssetPattern.test(asset) || !await verifyModelInput(url.searchParams.get('token'), asset, env.SESSION_SECRET)) return error('Model link expired or invalid.', 403);
    return signedAsset(request, env, asset);
  }
  if (path.startsWith('/api/mcp-files/')) {
    const file = path.slice('/api/mcp-files/'.length), derived = /^exports\/([\da-f-]{36}\.fbx)$/.exec(file);
    if ((!derived && !assetPattern.test(file)) || !await verifyMcpFile(url.searchParams.get('token'), file, env.SESSION_SECRET)) return error('Download link expired or invalid. Ask get_file_links for a new one.', 403);
    return derived ? signedAsset(request, env, derived[1], file) : signedAsset(request, env, file);
  }
  if (path.startsWith('/api/mcp-uploads/')) return mcpUpload(request, env, path.slice('/api/mcp-uploads/'.length), url.searchParams.get('token'));
  const protectedPath = path.startsWith('/api/') || path.startsWith('/assets/') || path.startsWith('/downloads/') || path.startsWith('/parties/');
  const user = protectedPath ? await sessionUser(request, env.SESSION_SECRET) : null;
  if (protectedPath && !user) return error('Sign in required.', 401);
  if (path === '/api/cloud/logout' && method === 'POST') return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie('', url) });
  if (path === '/api/cloud/me' && method === 'GET') {
    const store = directory(env), siteRole = await store.siteRole(user.email);
    // Admins see how many people are waiting for access beside Team access.
    return json({ user, siteRole, ...(siteRole ? { accessRequests: await store.accessRequestCount(user.email) } : {}) });
  }
  if (path.startsWith('/api/analytics/')) return analyticsRoute(request, env, user, url, directory(env));
  if (path === '/api/agents' || path.startsWith('/api/agents/')) return agentsRoute(request, env, user, url);
  if (path === '/api/cloud/team') return teamRoute(request, env, user, url);
  if (path === '/api/cloud/spending') return spendingRoute(request, env, user, url);
  if (path === '/api/cloud/admin') return adminRoute(request, env, user);
  if (path === '/api/nano') {
    if (method !== 'GET') return error('Method not allowed.', 405);
    // A board's tab polls this every minute while visible, which tells the admin panel who is on which board.
    const store = directory(env), here = noteSeen(store, user.email, url.searchParams.get('board')), role = await store.siteRole(user.email), own = value => personalStatus(value, role);
    const fal = upscaleSettings(env).fal;
    const status = { ...own(await nanoStatus(user, env, store)), gptImage: own(await gptImageStatus(user, env, store)), fal, model3d: own(await model3dStatus(user, env, store)), video: own(await videoStatus(user, env, store)), mocap: own(await mocapStatus(user, env, store)) };
    if (fal) status.falImages = own(await nanoStatus(user, env, store, { ...nanoSettings(env), configured: true, provider: 'fal' }));
    // Someone without access learns whom to ask, and whether they already asked.
    if (((status.configured || fal) && !status.allowed) || (status.model3d.configured && !status.model3d.allowed) || (status.video.configured && !status.video.allowed) || (status.mocap.configured && !status.mocap.allowed)) Object.assign(status, await store.accessHelp(user.email));
    await here;
    return json(withOldLimits(status));
  }
  // The Meshy tools card's move picker: Meshy's free animation library, for people with 3D access (cloud/meshy-tools.mjs).
  if (path === '/api/meshy/animations') {
    if (method !== 'GET') return error('Method not allowed.', 405);
    if (!env.MESHY_API_KEY) return error('Meshy tools run on Meshy’s own API, and this site has no Meshy API key yet.', 503);
    if (!await directory(env).model3dAllowed(user.email)) return error('3D generation isn’t available for your account. Ask a site admin for access.', 403);
    try {
      const rig = url.searchParams.get('rig'), found = await meshyAnimations(env, { search: url.searchParams.get('search') || '', rig: ['biped', 'quadruped'].includes(rig) ? rig : undefined });
      return json({ count: found.length, animations: found.slice(0, 200) });
    } catch (cause) { return error(await meshyFailure(env, 'animation library', cause) || 'Could not load Meshy’s animation library. Try again.', 502); }
  }
  if (path === '/api/nano/request') {
    if (method !== 'POST') return error('Method not allowed.', 405);
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin) return error('Invalid origin.', 403);
    const result = await directory(env).requestAccess(user);
    return result.error ? error(result.error, result.status) : json(result);
  }
  const voiceMatch = path.match(/^\/api\/boards\/([^/]+)\/voice\/ice$/);
  if (voiceMatch) {
    if (method !== 'POST') return error('Method not allowed.', 405);
    if (request.headers.get('Origin') && request.headers.get('Origin') !== url.origin) return error('Invalid origin.', 403);
    const board = boardPattern.test(voiceMatch[1]) && await directory(env).boardFor(voiceMatch[1], user.email);
    if (!board) return error('Board not found.', 404);
    if (!board.role) return error('You don’t have access to this board.', 403);
    try { return json(await voiceIce(env)); }
    catch { return error('Voice credentials are unavailable. Try again.', 503); }
  }
  // A model card's OBJ/STL/USDZ/3MF/Blend download, converted by Meshy (cloud/meshy-tools.mjs meshyConvert).
  const convertMatch = path.match(/^\/api\/boards\/([\da-f-]{36})\/meshy-convert$/);
  if (convertMatch) {
    if (method !== 'POST') return error('Method not allowed.', 405);
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin) return error('Invalid origin.', 403);
    const store = directory(env), board = await store.boardFor(convertMatch[1], user.email);
    if (!board?.role) return error(board ? 'You don’t have access to this board.' : 'Board not found.', board ? 403 : 404);
    if (!await store.model3dAllowed(user.email)) return error('3D generation isn’t available for your account. Ask a site admin for access.', 403);
    const input = await body(request), model = typeof input.nodeId === 'string' && await (await getServerByName(env.BoardRoom, board.id)).modelCard(input.nodeId);
    if (!model) return error('Model not found.', 404);
    try { const { dailyUsd, monthlyUsd } = nanoSettings(env); return await meshyConvert({ env, user, model, format: input.format, siteOrigin: url.origin, directory: store, limits: { dailyUsd, monthlyUsd } }); }
    catch (cause) {
      return error(await meshyFailure(env, 'convert', cause) || 'Meshy could not convert this model. Try again.', cause instanceof NanoError && ['bad_request', 'quota'].includes(cause.kind) ? 400 : 502);
    }
  }
  const segmentMatch = path.match(/^\/api\/boards\/([^/]+)\/segment$/);
  if (segmentMatch) {
    const boardId = segmentMatch[1];
    if (!boardPattern.test(boardId)) return error('Board not found.', 404);
    return segmentRoute(request, env, user, { boardId, store: directory(env), room: () => getServerByName(env.BoardRoom, boardId), input: () => body(request, 1024) });
  }
  const nanoMatch = path.match(/^\/api\/boards\/([^/]+)\/nano(?:\/([^/]+)\/cancel)?$/);
  if (nanoMatch) return nanoRoute(request, env, user, url, nanoMatch[1], nanoMatch[2]);
  const copyMatch = path.match(/^\/api\/boards\/([\da-f-]{36})\/template-copy$/);
  if (copyMatch) {
    const result = await templateCopy(request, { boardId: copyMatch[1], user, store: directory(env), room: id => getServerByName(env.BoardRoom, id), input: () => body(request) });
    return result.error ? error(result.error, result.status) : json(result);
  }
  // Custom nodes belong to boards (src/board-templates.mjs). The old site-wide library has no routes any more: anyone
  // signed in could change it. A board made before that still copies it once, when it first opens (cloud/board-room.mjs).
  if (path === '/api/cloud/boards') {
    // The boards list polls this every 30 seconds while visible: that person is online, not on a board.
    if (method === 'GET') { const store = directory(env), [boards] = await Promise.all([store.boardsFor(user.email), noteSeen(store, user.email, null)]); return json({ boards }); }
    if (method === 'POST') {
      const board = await directory(env).createBoard(name((await body(request)).name, 80), user);
      return json({ board: await directory(env).boardFor(board.id, user.email) }, 201);
    }
    return error('Method not allowed.', 405);
  }
  if (path === '/api/cloud/trash') return method === 'GET' ? json({ boards: await directory(env).trashFor(user.email) }) : error('Method not allowed.', 405);
  const trashMatch = path.match(/^\/api\/cloud\/trash\/([^/]+)\/restore$/);
  if (trashMatch) {
    if (method !== 'POST') return error('Method not allowed.', 405);
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin) return error('Invalid origin.', 403);
    if (!boardPattern.test(trashMatch[1])) return error('Board not found.', 404);
    const result = await directory(env).restoreBoard(trashMatch[1], user.email);
    return result.error ? error(result.error, result.status) : json(result);
  }
  const versionMatch = path.match(/^\/api\/cloud\/boards\/([^/]+)\/versions(?:\/([^/]+)\/restore)?$/);
  if (versionMatch) return versionRoute(request, env, user, url, versionMatch[1], versionMatch[2]);
  const historyMatch = path.match(/^\/api\/cloud\/boards\/([^/]+)\/history\/([^/]+)$/);
  if (historyMatch) return historyRoute(request, env, user, historyMatch[1], historyMatch[2]);
  const boardMatch = path.match(/^\/api\/cloud\/boards\/([^/]+)(\/sharing|\/access-request)?$/);
  if (boardMatch) {
    const id = boardMatch[1], store = directory(env);
    if (!boardPattern.test(id)) return error('Board not found.', 404);
    if (boardMatch[2] === '/access-request') {
      if (method !== 'POST') return error('Method not allowed.', 405);
      const origin = request.headers.get('Origin');
      if (origin && origin !== url.origin) return error('Invalid origin.', 403);
      const result = await store.requestBoardAccess(id, user);
      if (result.error) return error(result.error, result.status);
      if (result.created) await announceRequest(env, id, { name: result.name, email: result.email, ...(result.role ? { role: result.role } : {}) });
      return json(result.allowed ? { allowed: true } : { requested: true });
    }
    if (boardMatch[2]) {
      if (method === 'GET') {
        const sharing = await store.sharing(id, user.email);
        return !sharing ? error('Board not found.', 404) : sharing.role ? json({ sharing }) : error('You don’t have access to this board.', 403);
      }
      if (method !== 'PATCH') return error('Method not allowed.', 405);
      const origin = request.headers.get('Origin');
      if (origin && origin !== url.origin) return error('Invalid origin.', 403);
      const input = await body(request), result = await store.changeSharing(id, user.email, { access: input.access, linkRole: input.linkRole, member: input.member, dismiss: input.dismiss });
      if (result.error) return error(result.error, result.status);
      await refreshRoom(env, id);
      return json(result);
    }
    if (method === 'GET') {
      const result = await store.openBoard(id, user);
      return result.error ? json({ error: result.error, ...(result.owner ? { owner: result.owner, requested: !!result.requested } : {}) }, result.status) : json(result);
    }
    if (!['PATCH', 'DELETE'].includes(method)) return error('Method not allowed.', 405);
    const board = await store.boardFor(id, user.email);
    if (!board) return error('Board not found.', 404);
    if (board.role !== 'owner') return error(board.role ? `Only the board’s owner can ${method === 'DELETE' ? 'delete' : 'rename'} it.` : 'You don’t have access to this board.', 403);
    if (method === 'DELETE') {
      const origin = request.headers.get('Origin');
      if (origin && origin !== url.origin) return error('Invalid origin.', 403);
      // The exact name, typed by the owner, guards against a stray or replayed request.
      if ((await body(request)).confirmName !== board.name) return error('Type the board’s name to delete it.', 400);
      await store.trashBoard(id, user.email);
      try { await (await getServerByName(env.BoardRoom, id)).trash(); }
      catch (cause) { console.error('Could not close the deleted board:', cause); }
      return json({ deleted: id });
    }
    await store.renameBoard(id, name((await body(request)).name, 80));
    return json({ board: await store.boardFor(id, user.email) });
  }
  if (path === '/api/assets') {
    if (method !== 'POST') return error('Method not allowed.', 405);
    if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() === 'video/mp4') {
      const origin = request.headers.get('Origin');
      if (origin && origin !== url.origin) return error('Invalid origin.', 403);
      const boardId = url.searchParams.get('boardId');
      if (!boardPattern.test(boardId || '')) return error('Choose a cloud board to upload a video.', 400);
      const board = await directory(env).boardFor(boardId, user.email);
      if (!board) return error('Board not found.', 404);
      if (!canEdit(board.role)) return error('You can only view this board.', 403);
      const asset = `${crypto.randomUUID()}.mp4`;
      try { return json({ asset, bytes: await storeVideoMp4(request, env.FILES, asset, request.signal) }); }
      catch (cause) { return error(cause.message, 400); }
    }
    if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() === 'model/gltf-binary') {
      const boardId = url.searchParams.get('boardId');
      if (!boardPattern.test(boardId || '')) return error('Choose a cloud board to upload a 3D model.', 400);
      const board = await directory(env).boardFor(boardId, user.email);
      if (!board) return error('Board not found.', 404);
      if (!canEdit(board.role)) return error('You can only view this board.', 403);
      const asset = `${crypto.randomUUID()}.glb`;
      try { return json({ asset, bytes: await storeModelGlb(request, env.FILES, asset, request.signal) }); }
      catch (cause) { return error(cause.message, 400); }
    }
    const bytes = await readBody(request);
    let format;
    try { format = imageFormat(bytes); }
    catch (cause) { return error(cause.message, 400); }
    const asset = `${crypto.randomUUID()}.${format}`;
    await env.FILES.put(`assets/${asset}`, bytes, { httpMetadata: { contentType: imageTypes[format] } });
    return json({ asset });
  }
  // Shared previews: the first viewer of an image stores a small copy, so others never download the original just to see the canvas.
  const thumbMatch = path.match(/^\/assets\/([\da-f-]{36}\.(?:png|jpg|gif|webp))\/thumb$/);
  if (thumbMatch) {
    const key = `thumbs/${thumbMatch[1]}`;
    if (method === 'PUT') {
      const bytes = await readBody(request, 512 * 1024);
      let format;
      try { format = imageFormat(bytes); }
      catch (cause) { return error(cause.message, 400); }
      const size = imageSize(bytes);
      if (!['webp', 'jpg'].includes(format) || !size || Math.max(size.width, size.height) > 1024) return error('Thumbnails must be WebP or JPEG, at most 1024 px.', 400);
      if (!await env.FILES.head(`assets/${thumbMatch[1]}`)) return error('Asset not found.', 404);
      // The first stored preview wins and is cached as immutable.
      if (await env.FILES.head(key)) return json({ ok: true });
      await env.FILES.put(key, bytes, { httpMetadata: { contentType: imageTypes[format] } });
      return json({ ok: true }, 201);
    }
    if (!['GET', 'HEAD'].includes(method)) return error('Method not allowed.', 405);
    const object = await env.FILES.get(key);
    // "Not made yet" is the normal first answer, so it is not reported as a failed request.
    if (!object) return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
    const headers = { 'Content-Type': object.httpMetadata?.contentType || 'image/webp', 'Cache-Control': 'private, max-age=31536000, immutable', 'ETag': object.httpEtag, 'X-Content-Type-Options': 'nosniff' };
    if (request.headers.get('If-None-Match')?.split(',').some(tag => ['*', object.httpEtag, `W/${object.httpEtag}`].includes(tag.trim()))) return new Response(null, { status: 304, headers });
    return new Response(method === 'HEAD' ? null : object.body, { headers: { ...headers, 'Content-Length': String(object.size) } });
  }
  if (path.startsWith('/assets/')) {
    const asset = path.slice('/assets/'.length);
    if (!assetPattern.test(asset)) return error('Asset not found.', 404);
    if (!['GET', 'HEAD'].includes(method)) return error('Method not allowed.', 405);
    if (method === 'GET' && url.searchParams.get('inspect') === 'alpha' && imageTypes[asset.split('.').pop()]) {
      const header = await env.FILES.get(`assets/${asset}`, { range: { offset: 0, length: headerBytes } });
      if (!header) return error('Asset not found.', 404);
      return json({ alpha: hasAlpha(new Uint8Array(await header.arrayBuffer())) }, 200, { 'Cache-Control': 'private, max-age=31536000, immutable' });
    }
    // Only a request that asks for a byte range gets one (206); a plain fetch, as fal makes, gets the whole file (200).
    const ranged = asset.endsWith('.mp4') && request.headers.has('Range');
    const object = await env.FILES.get(`assets/${asset}`, ranged ? { range: request.headers } : undefined);
    if (!object) return error('Asset not found.', 404);
    const headers = {
      'Content-Type': assetTypes[asset.split('.').pop()],
      'Cache-Control': 'private, max-age=31536000, immutable',
      'ETag': object.httpEtag,
      'X-Content-Type-Options': 'nosniff',
      ...(asset.endsWith('.svg') ? svgDownloadHeaders(asset) : {})
    };
    if (request.headers.get('If-None-Match')?.split(',').some(tag => ['*', object.httpEtag, `W/${object.httpEtag}`].includes(tag.trim()))) return new Response(null, { status: 304, headers });
    // R2 range: Headers and R2Object.range, read 2026-11-18:
    // https://developers.cloudflare.com/r2/api/workers/workers-api-reference/#ranged-reads
    if (asset.endsWith('.fbx')) headers['Content-Disposition'] = `attachment; filename="${asset}"`;
    if (asset.endsWith('.mp4')) {
      headers['Accept-Ranges'] = 'bytes';
      if (ranged && object.range) { const range = object.range, offset = Number.isFinite(range.suffix) ? object.size - range.suffix : Number.isFinite(range.offset) ? range.offset : 0, length = Number.isFinite(range.length) ? range.length : object.size - offset; headers['Content-Range'] = `bytes ${offset}-${offset + length - 1}/${object.size}`; return new Response(method === 'HEAD' ? null : object.body, { status: 206, headers: { ...headers, 'Content-Length': String(length) } }); }
    }
    return new Response(method === 'HEAD' ? null : object.body, { headers: { ...headers, 'Content-Length': String(object.size) } });
  }
  if (path.startsWith('/downloads/')) {
    const file = path.slice('/downloads/'.length), contentType = helperDownloadType(file);
    if (!contentType) return error('Download not found.', 404);
    if (!['GET', 'HEAD'].includes(method)) return error('Method not allowed.', 405);
    const object = await env.FILES.get(`downloads/${file}`);
    if (!object) return error('Download not found.', 404);
    const headers = {
      'Content-Type': contentType,
      'Content-Disposition': `attachment; filename="${file}"`,
      'Cache-Control': 'private, no-cache',
      'ETag': object.httpEtag,
      'X-Content-Type-Options': 'nosniff'
    };
    if (request.headers.get('If-None-Match')?.split(',').some(tag => ['*', object.httpEtag, `W/${object.httpEtag}`].includes(tag.trim()))) return new Response(null, { status: 304, headers });
    return new Response(method === 'HEAD' ? null : object.body, { headers: { ...headers, 'Content-Length': String(object.size) } });
  }
  if (path.startsWith('/parties/')) {
    const match = path.match(/^\/parties\/board-room\/([^/]+)$/);
    if (!match || !boardPattern.test(match[1])) return error('Board not found.', 404);
    if (method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return error('WebSocket upgrade required.', 426);
    return await routePartykitRequest(request, env, {
      prefix: 'parties',
      onBeforeConnect: async (incoming, lobby) => {
        const origin = incoming.headers.get('Origin');
        if (origin && origin !== url.origin) return error('Invalid origin.', 403);
        const board = lobby.className === 'BoardRoom' && await directory(env).boardFor(lobby.name, user.email);
        if (!board) return error('Board not found.', 404);
        if (!board.role) return error('You don’t have access to this board.', 403);
        return admitted(incoming, board.role, user);
      }
    }) || error('Board not found.', 404);
  }
  if (path.startsWith('/api/')) return error('Not found.', 404);
  return page(env.ASSETS.fetch(request));
}

// What to tell the person whose Meshy request failed here rather than in a board's room; the owner hears of what only
// they can put right (nano-banana.mjs ownersProblem). Nothing for an error nobody expected.
async function meshyFailure(env, what, cause) {
  if (!(cause instanceof NanoError)) { console.error(`Meshy ${what} failed:`, cause); return ''; }
  if (!ownersProblem(cause.kind)) return cause.message;
  console.error('For the site owner:', `Meshy ${what}`, cause.message);
  await directory(env).reportProblem({ source: 'generation', kind: cause.kind, name: `meshy · ${what}`, error: cause.message }).catch(failed => console.error('Could not report a problem:', failed));
  return unavailable;
}

// An error nothing expected is the site's problem, whoever met it, so the owner hears of it (cloud/alerts.mjs). The
// Directory gathers such reports; when it is the Directory that fails, this instance writes to the owner itself.
let wroteDirectly = 0;
function reportSiteError(request, env, ctx, cause) {
  const path = new URL(request.url).pathname.replace(/[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}/gi, ':id').slice(0, 120);
  const problem = { source: 'site', kind: 'error', name: `${request.method} ${path}`, error: `${cause?.name || 'Error'}: ${cause?.message || cause}`.slice(0, 500) };
  const direct = async () => {
    if (Date.now() - wroteDirectly < alertQuiet) return;
    wroteDirectly = Date.now();
    await telegramSender(env)?.(`🔴 ${problem.name} · помилка сайту\n${problem.error}`);
  };
  ctx?.waitUntil(Promise.resolve().then(() => directory(env).reportProblem(problem)).catch(direct).catch(() => {}));
}
// The site's watcher asks this every minute (cloud/watch). The Worker answering is not enough: without the Directory
// nobody can sign in or open a board, so it is asked too. The answer names the part that failed, never the reason.
async function health(env) {
  try { await directory(env).health(); }
  catch (cause) {
    console.error('Health check failed:', cause);
    return json({ ok: false, part: 'directory' }, 503);
  }
  return json({ ok: true });
}
// The bot's own token proves the caller set the alerts up: the setup command checks the whole way a real alert travels.
async function alertTest(request, env) {
  const token = env.TELEGRAM_BOT_TOKEN, given = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
  const digest = async value => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  // Digests are compared, in full, so the time taken says nothing about the token.
  const same = (a, b) => !a.reduce((difference, byte, index) => difference | (byte ^ b[index]), 0);
  if (!token || !given || !same(await digest(token), await digest(given))) return error('Not found.', 404);
  return Response.json({ sent: await directory(env).testAlert() }, { headers: { 'Cache-Control': 'no-store' } });
}

const site = {
  async fetch(request, env, ctx) {
    try { return await route(request, env); }
    catch (cause) {
      if (cause.status >= 400 && cause.status < 500) return error(cause.message, cause.status);
      console.error('Cloud request failed:', cause);
      reportSiteError(request, env, ctx, cause);
      return error('Cloud request failed.', 500);
    }
  }
};

// Agents connect over MCP at /mcp with OAuth: the provider serves discovery, registration and tokens, and lets only
// requests with a valid token reach the MCP handler. A token names its site address, so each address gets its own
// provider; one it cannot serve (plain http off localhost) gets the site without agents.
const providers = new Map();
function providerFor(origin) {
  if (!providers.has(origin)) {
    let provider = null;
    try {
      provider = new OAuthProvider({
        apiRoute: '/mcp', apiHandler: mcpApi, defaultHandler: site,
        authorizeEndpoint: '/oauth/authorize', tokenEndpoint: '/oauth/token', clientRegistrationEndpoint: '/oauth/register',
        scopesSupported: [...agentScopes, 'offline_access'], requiredScopes: agentScopes, clientIdMetadataDocumentEnabled: true,
        resourceMetadata: { resource: `${origin}/mcp`, authorization_servers: [origin], resource_name: 'Concept Graph' }
      });
    } catch (cause) { console.error('Agents cannot connect at this address:', origin, cause.message); }
    if (providers.size > 16) providers.clear();
    providers.set(origin, provider);
  }
  return providers.get(origin);
}

export default {
  fetch(request, env, ctx) {
    return (providerFor(new URL(request.url).origin) || site).fetch(request, env, ctx);
  },
  scheduled(controller, env, ctx) { ctx.waitUntil(Promise.all([purgeTrash(env), purgeAnalytics(env)])); }
};

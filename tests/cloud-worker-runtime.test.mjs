import test from 'node:test';
import assert from 'node:assert/strict';
import * as nodeModule from 'node:module';
import { randomBytes } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import { encodeStateAsUpdate } from 'yjs';
import { SESSION_MAX_AGE, sessionIdentity, signSession } from '../cloud/auth.mjs';
import { writeArchive } from '../cloud/run-archive.mjs';

// Only the Cloudflare base class is replaced; routing, Yjs and SQL run for real.
let DatabaseSync, worker, BoardRoom, Directory;
if (nodeModule.registerHooks) {
  ({ DatabaseSync } = await import('node:sqlite'));
  const hooks = nodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier !== 'cloudflare:workers') return nextResolve(specifier, context);
      return { url: 'data:text/javascript,' + encodeURIComponent('export const env = {}; export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } } export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }'), shortCircuit: true };
    }
  });
  try { ({ default: worker, BoardRoom, Directory } = await import('../cloud/worker.mjs')); }
  finally { hooks.deregister(); }
}
const runtimeTest = nodeModule.registerHooks ? test : test.skip;

function setup(t) {
  const database = new DatabaseSync(':memory:');
  const usersDatabase = new DatabaseSync(':memory:');
  t.after(() => { database.close(); usersDatabase.close(); });
  const sql = { exec(query, ...bindings) { const rows = database.prepare(query).all(...bindings).map(row => ({ ...row })); return { toArray: () => rows }; } };
  const directory = new Directory({ storage: { sql } }, {}), files = new Map(), routed = [];
  const env = {
    GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'google-test-secret', SESSION_SECRET: 'session-test',
    DB: {
      prepare(query) {
        const statement = usersDatabase.prepare(query);
        let bindings = [];
        return {
          bind(...values) { bindings = values; return this; },
          async run() { return statement.run(...bindings); }
        };
      }
    },
    Directory: { idFromName: name => name, get: () => directory },
    BoardRoom: { idFromName: name => name, get: () => ({ fetch: async request => { routed.push(request); return new Response('routed'); } }) },
    FILES: {
      async put(key, bytes, metadata) { files.set(key, { body: bytes.slice(), size: bytes.length, httpEtag: '"test-etag"', ...metadata }); },
      async get(key) { return files.get(key) || null; },
      async head(key) { return files.get(key) || null; }
    },
    ASSETS: { fetch: async () => new Response('static') }
  };
  const request = (path, { method = 'GET', cookie, data, headers = {}, bytes, origin = 'http://localhost:8787' } = {}) => worker.fetch(new Request(`${origin}${path}`, {
    method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...headers },
    ...(data !== undefined ? { body: JSON.stringify(data) } : bytes ? { body: bytes } : {})
  }), env);
  return { env, request, directory, files, routed, usersDatabase };
}

test('cloud config binds the user database and routes privacy through the Worker', async () => {
  const config = JSON.parse(await readFile(new URL('../cloud/wrangler.jsonc', import.meta.url), 'utf8'));
  assert.deepEqual(config.d1_databases, [{ binding: 'DB', database_name: 'concept-graph-cloud', database_id: 'cb8f2e9c-34aa-4861-883e-498832370baf' }]);
  assert.ok(config.assets.run_worker_first.includes('/privacy'));
});

// A class without its binding or its migration deploys and then fails on first use, or does not deploy at all.
test('every Durable Object class of the Worker has a binding of its own name and one migration that makes it', async () => {
  const config = JSON.parse(await readFile(new URL('../cloud/wrangler.jsonc', import.meta.url), 'utf8')), source = await readFile(new URL('../cloud/worker.mjs', import.meta.url), 'utf8');
  const classes = [...source.matchAll(/^export \{ ([\w, ]+) \} from '\.\/[\w-]+\.mjs';$/gm)].flatMap(match => match[1].split(/, */)).sort();
  assert.ok(classes.includes('BoardRoom') && classes.includes('Relay'));
  assert.deepEqual(config.durable_objects.bindings.map(({ name, class_name }) => [name, class_name]).sort(), classes.map(name => [name, name]));
  assert.deepEqual(config.migrations.flatMap(migration => migration.new_sqlite_classes).sort(), classes);
  assert.equal(new Set(config.migrations.map(({ tag }) => tag)).size, config.migrations.length);
  // The live site has taken these steps and takes none of them twice: a new class needs a new step.
  assert.deepEqual(config.migrations.slice(0, 2), [{ tag: 'v1', new_sqlite_classes: ['BoardRoom', 'Directory'] }, { tag: 'v2', new_sqlite_classes: ['Relay'] }]);
});

runtimeTest('privacy is public without cookies, Google configuration, D1 or static assets', async t => {
  const { request, env } = setup(t);
  for (const key of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'SESSION_SECRET', 'DB', 'ASSETS']) delete env[key];
  const response = await request('/privacy', { origin: 'https://cloud.example' });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'text/html; charset=utf-8');
  assert.equal(response.headers.has('Set-Cookie'), false);
  const html = await response.text();
  for (const text of ['<html lang="en">', 'Privacy Policy', 'Google account ID', 'Cloudflare', 'OpenAI', 'Codex/ChatGPT', 'private to the person who created it', 'email addresses and roles of the people invited', 'sign-in count', "Google's Gemini API for Nano Banana", "OpenAI's Images API for GPT Image under the site owner's accounts", 'country and region Cloudflare reports for your connection', 'shared daily and monthly limits', 'mailto:knifest17@gmail.com']) assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /<script|<link|<iframe|<img/i);
  const head = await request('/privacy', { method: 'HEAD' });
  assert.equal(head.status, 200); assert.equal(await head.text(), '');
  assert.equal((await request('/privacy', { method: 'POST' })).status, 405);
});

runtimeTest('HTTP login, me, logout and protected routes enforce cookie sessions', async t => {
  const { request, env } = setup(t);
  for (const path of ['/api/cloud/me', '/api/cloud/boards', '/api/templates', '/api/assets', '/assets/no.png', '/downloads/Concept-Graph-Helper-macos-arm64.dmg', '/parties/board-room/missing', '/api/unknown']) {
    const response = await request(path);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'Sign in required.' });
  }
  assert.equal(await (await request('/')).text(), 'static');
  assert.deepEqual(await (await request('/api/auth/config')).json(), { devLogin: false });
  assert.equal((await request('/api/auth/dev', { method: 'POST', data: {} })).status, 404);
  env.DEV_LOGIN = '1';
  assert.deepEqual(await (await request('/api/auth/config')).json(), { devLogin: true });
  assert.equal((await request('/api/auth/dev', { method: 'POST', data: { email: 'artist@example.com', name: ' ' } })).status, 400);
  assert.equal((await request('/api/auth/dev', { method: 'POST', data: { email: 'bad', name: 'Artist' } })).status, 400);
  assert.equal((await request('/api/auth/dev', { method: 'POST', bytes: '{broken' })).status, 400);
  const login = await request('/api/auth/dev', { method: 'POST', data: { email: ' Artist@Example.COM ', name: ' Artist ' } });
  assert.equal(login.status, 200);
  assert.match(login.headers.get('Set-Cookie'), /HttpOnly; SameSite=Lax; Path=\//);
  const cookie = login.headers.get('Set-Cookie').split(';')[0];
  assert.deepEqual(await login.json(), { user: sessionIdentity({ name: 'Artist', email: 'artist@example.com' }), siteRole: null });
  assert.deepEqual(await (await request('/api/cloud/me', { cookie })).json(), { user: sessionIdentity({ name: 'Artist', email: 'artist@example.com' }), siteRole: null });
  assert.equal((await request('/api/cloud/login', { method: 'POST', cookie, data: { code: 'old', name: 'Artist' } })).status, 404);
  const logout = await request('/api/cloud/logout', { method: 'POST', cookie });
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get('Set-Cookie'), /cg_session=;.*Max-Age=0/);
  assert.equal((await request('/api/cloud/me', { cookie: logout.headers.get('Set-Cookie').split(';')[0] })).status, 401);
});

async function beginGoogle(request, origin = 'http://localhost:8787') {
  const response = await request('/api/auth/google', { origin });
  assert.equal(response.status, 302);
  const target = new URL(response.headers.get('Location'));
  const cookie = response.headers.get('Set-Cookie').split(';')[0];
  const state = JSON.parse(Buffer.from(cookie.slice('cg_google='.length).split('.')[0], 'base64url').toString());
  return { response, target, cookie, state };
}

function googleToken(state, changes = {}, header = { alg: 'RS256' }) {
  const claims = {
    iss: 'https://accounts.google.com', aud: 'test-client.apps.googleusercontent.com', sub: 'google-user-123',
    exp: Math.floor(Date.now() / 1000) + 3600, nonce: state.nonce,
    email: ' Artist@Example.COM ', email_verified: true, name: '  Художник 🎨  ', ...changes
  };
  return [header, claims, 'test-signature'].map(value => Buffer.from(JSON.stringify(value)).toString('base64url')).join('.');
}

const callbackPath = state => `/api/auth/google/callback?state=${state.state}&code=test-code`;

runtimeTest('Google sign-in lazily records users and repeat sign-in preserves creation time and increments count', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 10, 3) });
  const { request, usersDatabase } = setup(t);
  const rows = () => usersDatabase.prepare('SELECT * FROM users ORDER BY email').all().map(row => ({ ...row }));
  assert.equal(usersDatabase.prepare("SELECT name FROM sqlite_master WHERE name = 'users'").get(), undefined);
  let state, claims = {};
  t.mock.method(globalThis, 'fetch', async () => Response.json({ id_token: googleToken(state, claims) }));
  const login = async () => {
    const next = await beginGoogle(request); state = next.state;
    const response = await request(callbackPath(state), { cookie: next.cookie });
    assert.equal(response.headers.get('Location'), '/');
    assert.ok(response.headers.getSetCookie().some(cookie => cookie.startsWith('cg_session=')));
  };
  await login();
  const created = '2026-11-03T00:00:00.000Z';
  assert.deepEqual(rows(), [{ email: 'artist@example.com', google_sub: 'google-user-123', name: 'Художник 🎨', created_at: created, last_login_at: created, login_count: 1 }]);
  t.mock.timers.tick(60000);
  claims = { email: 'ARTIST@example.com', name: "Artist's new name" };
  await login();
  assert.deepEqual(rows(), [{ email: 'artist@example.com', google_sub: 'google-user-123', name: "Artist's new name", created_at: created, last_login_at: '2026-11-03T00:01:00.000Z', login_count: 2 }]);
  claims = { email: 'another@example.com', sub: 'google-user-456', name: 'Another person' };
  await login();
  assert.equal(rows().length, 2);
  assert.equal(rows()[0].google_sub, 'google-user-456');
  assert.equal(rows()[0].login_count, 1);
});

runtimeTest('local dev sign-in records normalized users, counts repeat logins and preserves an existing Google ID', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 10, 3) });
  const { request, env, usersDatabase } = setup(t);
  env.DEV_LOGIN = '1';
  const data = { name: ' Developer ', email: ' DEV@Example.COM ' };
  assert.equal((await request('/api/auth/dev', { method: 'POST', data })).status, 200);
  const created = '2026-11-03T00:00:00.000Z';
  assert.deepEqual({ ...usersDatabase.prepare('SELECT * FROM users').get() }, { email: 'dev@example.com', google_sub: null, name: 'Developer', created_at: created, last_login_at: created, login_count: 1 });
  usersDatabase.prepare('UPDATE users SET google_sub = ? WHERE email = ?').run('existing-google-id', 'dev@example.com');
  t.mock.timers.tick(60000);
  assert.equal((await request('/api/auth/dev', { method: 'POST', data: { ...data, name: 'Renamed developer' } })).status, 200);
  assert.deepEqual({ ...usersDatabase.prepare('SELECT * FROM users').get() }, { email: 'dev@example.com', google_sub: 'existing-google-id', name: 'Renamed developer', created_at: created, last_login_at: '2026-11-03T00:01:00.000Z', login_count: 2 });
});

runtimeTest('D1 create and upsert failures or a missing binding are logged without blocking Google or dev sessions', async t => {
  const { request, env } = setup(t), database = env.DB;
  env.DEV_LOGIN = '1';
  let state;
  t.mock.method(globalThis, 'fetch', async () => Response.json({ id_token: googleToken(state) }));
  const log = t.mock.method(console, 'error', () => {});
  for (const phase of ['CREATE', 'INSERT', 'missing']) {
    env.DB = phase === 'missing' ? undefined : {
      prepare(query) {
        if (!query.startsWith(phase)) return database.prepare(query);
        return { bind() { return this; }, async run() { throw new Error('D1 unavailable'); } };
      }
    };
    const next = await beginGoogle(request); state = next.state;
    const google = await request(callbackPath(state), { cookie: next.cookie });
    assert.equal(google.headers.get('Location'), '/');
    const local = await request('/api/auth/dev', { method: 'POST', data: { name: 'Developer', email: 'dev@example.com' } });
    assert.equal(local.status, 200);
    for (const response of [google, local]) {
      const cookie = response.headers.getSetCookie().find(cookie => cookie.startsWith('cg_session=')).split(';')[0];
      assert.equal((await request('/api/cloud/me', { cookie })).status, 200);
    }
  }
  assert.equal(log.mock.callCount(), 6);
  assert.ok(log.mock.calls.every(call => call.arguments[0] === 'Failed to record user sign-in:'));
});

runtimeTest('Google sign-in binds random state, nonce and S256 PKCE to a ten-minute cookie', async t => {
  const { request, env } = setup(t);
  const first = await beginGoogle(request, 'https://cloud.example');
  const { target, state, response, cookie } = first;
  assert.equal(target.origin + target.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  for (const [key, value] of Object.entries({ client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: 'https://cloud.example/api/auth/google/callback', response_type: 'code', scope: 'openid email profile',
    prompt: 'select_account', state: state.state, nonce: state.nonce, code_challenge_method: 'S256' })) {
    assert.equal(target.searchParams.get(key), value);
  }
  const challenge = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(state.verifier))).toString('base64url');
  assert.equal(target.searchParams.get('code_challenge'), challenge);
  assert.equal(target.searchParams.has('code_verifier'), false);
  assert.equal(target.searchParams.has('client_secret'), false);
  assert.match(response.headers.get('Set-Cookie'), /HttpOnly; SameSite=Lax; Path=\/api\/auth\/google; Max-Age=600; Secure$/);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
  assert.equal((await request('/api/cloud/me', { cookie, origin: 'https://cloud.example' })).status, 401);
  const second = await beginGoogle(request);
  for (const key of ['state', 'nonce', 'verifier']) {
    assert.match(state[key], /^[\w-]{43}$/);
    assert.notEqual(state[key], second.state[key]);
  }
  for (const path of ['/api/auth/google', '/api/auth/google/callback', '/api/auth/config']) {
    assert.equal((await request(path, { method: 'POST' })).status, 405);
  }
});

runtimeTest('Google callback exchanges the code and PKCE verifier, creates a session and clears the temporary cookie', async t => {
  const { request, env } = setup(t), origin = 'https://cloud.example';
  const { cookie, state } = await beginGoogle(request, origin);
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, 'https://oauth2.googleapis.com/token');
    assert.equal(options.method, 'POST'); assert.equal(options.redirect, 'manual');
    assert.equal(options.headers['Content-Type'], 'application/x-www-form-urlencoded');
    assert.ok(options.signal instanceof AbortSignal);
    assert.deepEqual(Object.fromEntries(options.body), { code: 'test-code', client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: `${origin}/api/auth/google/callback`,
      grant_type: 'authorization_code', code_verifier: state.verifier });
    return Response.json({ id_token: googleToken(state), access_token: 'discard-me' });
  });
  const response = await request(callbackPath(state), { cookie, origin });
  assert.equal(response.status, 302); assert.equal(response.headers.get('Location'), '/');
  const cookies = response.headers.getSetCookie();
  assert.equal(cookies.length, 2);
  assert.match(cookies[0], /^cg_google=;.*Max-Age=0; Secure$/);
  assert.match(cookies[1], new RegExp(`^cg_session=.+; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MAX_AGE}; Secure$`));
  const session = cookies[1].split(';')[0];
  assert.deepEqual(await (await request('/api/cloud/me', { cookie: session, origin })).json(), {
    user: sessionIdentity({ name: 'Художник 🎨', email: 'artist@example.com' }), siteRole: null
  });
  assert.equal((await request('/api/cloud/boards', { cookie: session, origin, method: 'POST', data: { name: 'Anyone can edit' } })).status, 201);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal((await request(callbackPath(state), { cookie: cookies[0].split(';')[0], origin })).headers.get('Location'), '/?auth_error=failed');
  assert.equal(fetch.mock.callCount(), 1);
});

runtimeTest('Google callback rejects missing, tampered, stale, future, cross-origin and mismatched state before exchange', async t => {
  const { request, env } = setup(t), { cookie, state } = await beginGoogle(request);
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw new Error('Must not exchange.'); });
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signedState = async changes => {
    const payload = Buffer.from(JSON.stringify({ ...state, ...changes })).toString('base64url');
    const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
    return `cg_google=${payload}.${Buffer.from(signature).toString('base64url')}`;
  };
  const time = Math.floor(Date.now() / 1000);
  const cases = [
    {}, { cookie: cookie + 'bad' }, { cookie: cookie.replace(/=./, '=!') },
    { cookie: await signedState({ iat: time - 600 }) }, { cookie: await signedState({ iat: time + 60 }) },
    { cookie: await signedState({ kind: 'session' }) }, { cookie: await signedState({ verifier: 'short' }) },
    { cookie, origin: 'http://127.0.0.1:8787' }
  ];
  for (const options of cases) {
    const response = await request(callbackPath(state), options);
    assert.equal(response.headers.get('Location'), '/?auth_error=failed');
    assert.equal(response.headers.getSetCookie().length, 1);
    assert.match(response.headers.get('Set-Cookie'), /^cg_google=;.*Max-Age=0/);
  }
  for (const suffix of ['?state=wrong&code=test', `?state=${state.state}`]) {
    assert.equal((await request('/api/auth/google/callback' + suffix, { cookie })).headers.get('Location'), '/?auth_error=failed');
  }
  const cancelled = await request(`/api/auth/google/callback?state=${state.state}&error=access_denied&error_description=private`, { cookie });
  assert.equal(cancelled.headers.get('Location'), '/?auth_error=cancelled');
  const providerError = await request(`/api/auth/google/callback?state=${state.state}&error=server_error`, { cookie });
  assert.equal(providerError.headers.get('Location'), '/?auth_error=failed');
  assert.equal(fetch.mock.callCount(), 0);
});

runtimeTest('Google callback fails closed for exchange errors, malformed tokens and invalid identity claims', async t => {
  const { request, usersDatabase } = setup(t), { cookie, state } = await beginGoogle(request);
  let result;
  t.mock.method(globalThis, 'fetch', async () => { if (result instanceof Error) throw result; return result; });
  const invalidClaims = [
    { iss: 'https://attacker.example' }, { aud: 'another-client' }, { aud: ['test-client.apps.googleusercontent.com'] },
    { azp: 'another-client' }, { exp: Math.floor(Date.now() / 1000) }, { exp: '9999999999' }, { exp: null },
    { nonce: 'wrong' }, { nonce: undefined }, { email_verified: false }, { email_verified: 'true' },
    { email: undefined }, { email: 'invalid' }, { sub: '' }, { sub: undefined }
  ];
  const responses = [new Error('network error'), new Response('private upstream error', { status: 400 }),
    new Response('not json'), Response.json({}), ...['bad', 'a.b.c', googleToken(state, {}, { alg: 'none' }),
      ...invalidClaims.map(claims => googleToken(state, claims))].map(id_token => Response.json({ id_token }))];
  for (const response of responses) {
    result = response;
    const failure = await request(callbackPath(state), { cookie });
    assert.equal(failure.status, 302); assert.equal(failure.headers.get('Location'), '/?auth_error=failed');
    assert.equal(failure.headers.getSetCookie().length, 1);
  }
  assert.equal(usersDatabase.prepare("SELECT name FROM sqlite_master WHERE name = 'users'").get(), undefined);
});

runtimeTest('Google profile names fall back to email and clamp to the existing limit', async t => {
  const { request } = setup(t), { cookie, state } = await beginGoogle(request);
  let claims;
  t.mock.method(globalThis, 'fetch', async () => Response.json({ id_token: googleToken(state, claims) }));
  for (const [name, expected] of [[undefined, 'artist'], ['', 'artist'], ['  ', 'artist'], [42, 'artist'], ['x'.repeat(60), 'x'.repeat(40)]]) {
    claims = { name, email: 'artist@example.com', iss: 'accounts.google.com' };
    const response = await request(callbackPath(state), { cookie });
    assert.equal(response.headers.get('Location'), '/');
    const session = response.headers.getSetCookie()[1].split(';')[0];
    assert.equal((await (await request('/api/cloud/me', { cookie: session })).json()).user.name, expected);
  }
});

runtimeTest('Google configuration failures redirect safely and dev sign-in requires an explicit flag and loopback host', async t => {
  const { request, env } = setup(t), input = { name: 'Developer', email: 'developer@example.com' };
  for (const key of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'SESSION_SECRET']) {
    const value = env[key]; delete env[key];
    for (const path of ['/api/auth/google', '/api/auth/google/callback']) {
      const response = await request(path);
      assert.equal(response.status, 302); assert.equal(response.headers.get('Location'), '/?auth_error=unavailable');
      assert.match(response.headers.get('Set-Cookie'), /cg_google=;.*Max-Age=0/);
    }
    env[key] = value;
  }
  for (const flag of [undefined, '', '0', 'true', 1]) {
    env.DEV_LOGIN = flag;
    assert.equal((await request('/api/auth/dev', { method: 'POST', data: input })).status, 404);
    assert.deepEqual(await (await request('/api/auth/config')).json(), { devLogin: false });
  }
  env.DEV_LOGIN = '1';
  for (const origin of ['https://cloud.example', 'http://localhost.attacker.example:8787', 'http://127.0.0.2:8787', 'http://[::1]:8787']) {
    assert.equal((await request('/api/auth/dev', { method: 'POST', data: input, origin })).status, 404);
    assert.deepEqual(await (await request('/api/auth/config', { origin })).json(), { devLogin: false });
  }
  assert.equal((await request('/api/auth/dev')).status, 405);
  assert.equal((await request('/api/auth/dev', { method: 'POST', data: input, headers: { Origin: 'https://attacker.example' } })).status, 403);
  for (const origin of ['http://localhost:8787', 'http://127.0.0.1:8787']) {
    assert.equal((await request('/api/auth/dev', { method: 'POST', data: input, origin })).status, 200);
  }
  delete env.SESSION_SECRET;
  assert.equal((await request('/api/auth/dev', { method: 'POST', data: input })).status, 503);
});

runtimeTest('boards use SQLite, UUID ids, trimmed limits, rename and newest-first order', async t => {
  const { request, directory, env } = setup(t), cookie = `cg_session=${await signSession({ name: 'Artist', email: 'artist@example.com' }, env.SESSION_SECRET)}`;
  assert.deepEqual(await (await request('/api/cloud/boards', { cookie })).json(), { boards: [] });
  const first = await request('/api/cloud/boards', { cookie, method: 'POST', data: { name: ' First ' } });
  assert.equal(first.status, 201);
  const { board } = await first.json();
  assert.equal(board.name, 'First');
  assert.match(board.id, /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
  assert.ok(Number.isFinite(Date.parse(board.createdAt)));
  const second = directory.createBoard('Second');
  assert.deepEqual((await (await request('/api/cloud/boards', { cookie })).json()).boards.map(item => item.id), [second.id, board.id]);
  const renamed = await request(`/api/cloud/boards/${board.id}`, { cookie, method: 'PATCH', data: { name: " Artist's board " } });
  assert.deepEqual((await renamed.json()).board, { ...board, name: "Artist's board" });
  assert.equal((await request('/api/cloud/boards', { cookie, method: 'POST', data: { name: 'a'.repeat(81) } })).status, 400);
  assert.equal((await request(`/api/cloud/boards/${crypto.randomUUID()}`, { cookie, method: 'PATCH', data: { name: 'Missing' } })).status, 404);
});

runtimeTest('Directory adds board stats to an existing database without losing boards or templates', t => {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  database.exec("CREATE TABLE boards (id TEXT PRIMARY KEY, name TEXT NOT NULL, createdAt TEXT NOT NULL); CREATE TABLE templates (id TEXT PRIMARY KEY, value TEXT NOT NULL)");
  database.prepare('INSERT INTO boards VALUES (?, ?, ?)').run('legacy', 'Old board', '2026-01-01T00:00:00.000Z');
  database.prepare('INSERT INTO templates VALUES (?, ?)').run('template', JSON.stringify({ id: 'template', name: 'Saved node' }));
  const ctx = { storage: { sql: { exec(query, ...bindings) { const rows = database.prepare(query).all(...bindings).map(row => ({ ...row })); return { toArray: () => rows }; } } } };
  const directory = new Directory(ctx, {});
  assert.deepEqual(directory.getBoard('legacy'), { id: 'legacy', name: 'Old board', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', imageCount: null, covers: [] });
  directory.createBoard('New board');
  directory.updateBoardStats('legacy', { updatedAt: '2099-01-01T00:00:00.000Z', imageCount: 2, covers: ['cover.png'] });
  assert.equal(directory.listBoards()[0].id, 'legacy');
  const reopened = new Directory(ctx, {});
  assert.deepEqual(reopened.getBoard('legacy').covers, ['cover.png']);
  assert.equal(reopened.getBoard('legacy').imageCount, 2);
  assert.equal(reopened.listBoards().length, 2);
  assert.deepEqual(reopened.listTemplates(), [{ id: 'template', name: 'Saved node' }]);
});

runtimeTest('board saves publish stats through the worker, deduplicate snapshots and retry metadata failures', async t => {
  const { env, directory, request } = setup(t), board = directory.createBoard('Images');
  const values = new Map(), calls = [];
  let fail = false;
  const storage = { kv: { get: key => values.get(key), put: (key, value) => values.set(key, structuredClone(value)), delete: key => values.delete(key) }, transactionSync: callback => callback(), getAlarm: async () => null, setAlarm: async () => {} };
  const roomEnv = { FILES: { objects: new Map(), async put(key, body, options = {}) { this.objects.set(key, { key, body, customMetadata: options.customMetadata }); }, async get(key) { return this.objects.get(key) || null; }, async list({ prefix }) { return { objects: [...this.objects.values()].filter(object => object.key.startsWith(prefix)), truncated: false }; }, async delete(keys) { for (const key of [keys].flat()) this.objects.delete(key); } }, Directory: { idFromName: name => name, get: () => ({ updateBoardStats(id, stats) { calls.push({ id, ...stats }); if (fail) throw new Error('Directory unavailable'); directory.updateBoardStats(id, stats); } }) } };
  const room = new BoardRoom({ storage, id: { name: board.id }, getWebSockets: () => [] }, roomEnv);
  t.after(() => room.document.destroy());
  const { applyLocalGraph } = await import('../src/cloud-sync.mjs');
  const asset = '00000000-0000-0000-0000-000000000000.png';
  applyLocalGraph(room.document, { nodes: [{ id: 'image', type: 'image', position: { x: 0, y: 0 }, data: { asset, createdAt: '2026-11-03T10:00:00Z' } }], edges: [], groups: [], runs: [] }, {}, 'test');
  await room.onSave();
  await Promise.all([room.onSave(), room.onSave()]);
  assert.equal(calls.length, 1);
  assert.deepEqual(directory.getBoard(board.id).covers, [asset]);
  assert.equal(directory.getBoard(board.id).imageCount, 1);
  room.document.getMap('nodes').get('image').set('x', 100);
  fail = true;
  await assert.rejects(room.onSave(), /Directory unavailable/);
  const recovered = new BoardRoom({ storage, id: { name: board.id }, getWebSockets: () => [] }, roomEnv);
  t.after(() => recovered.document.destroy());
  await recovered.onLoad();
  assert.equal(recovered.document.getMap('nodes').get('image').get('x'), 100);
  fail = false;
  await recovered.onSave();
  assert.equal(calls.length, 3);
  await recovered.onSave();
  assert.equal(calls.length, 3);
  const cookie = `cg_session=${await signSession({ name: 'Artist', email: 'artist@example.com' }, env.SESSION_SECRET)}`;
  const result = (await (await request('/api/cloud/boards', { cookie })).json()).boards[0];
  assert.deepEqual(result.covers, [asset]); assert.equal(result.imageCount, 1); assert.ok(Date.parse(result.updatedAt));
  recovered.document.getMap('nodes').clear();
  await recovered.onSave();
  assert.deepEqual(directory.getBoard(board.id).covers, []);
  assert.equal(directory.getBoard(board.id).imageCount, 0);
});

// A room on its own storage, which keeps a value as Durable Objects do: with all of the buffer behind it.
function storedRoom(t) {
  const values = new Map(), storage = { kv: { get: key => values.get(key), put: (key, value) => values.set(key, structuredClone(value)), delete: key => values.delete(key) }, transactionSync: callback => callback(), getAlarm: async () => null, setAlarm: async () => {} };
  const FILES = { put: async () => {}, get: async () => null, list: async () => ({ objects: [], truncated: false }), delete: async () => {} };
  const room = new BoardRoom({ storage, id: { name: 'board' }, getWebSockets: () => [] }, { FILES, Directory: { idFromName: name => name, get: () => ({ updateBoardStats() {} }) } });
  t.after(() => room.document.destroy());
  return { room, values };
}

runtimeTest('a board is stored as Yjs would write it, in one buffer that serves save after save', async t => {
  const { room, values } = storedRoom(t), notes = room.document.getMap('notes'), chunkSize = 512 * 1024;
  const save = async () => {
    await room.onSave();
    const chunks = Array.from({ length: values.get('doc:count') }, (_, index) => values.get(`doc:${index}`)), stored = Buffer.concat(chunks);
    assert.ok(stored.equals(encodeStateAsUpdate(room.document)), 'the same bytes');
    assert.ok(chunks.every(chunk => chunk.buffer.byteLength === chunk.length), 'and none that belong to another chunk');
    assert.deepEqual([...values.keys()].filter(key => /^doc:\d+$/.test(key)).length, chunks.length);
    assert.equal(room.storedBytes, stored.length);
    return { chunks: chunks.length, buffer: room.lastBuffer.deref() };
  };
  const add = (key, length) => notes.set(key, randomBytes(length / 2).toString('hex'));
  // An empty board, then one that outgrows the buffer made for it, and one that ends exactly with a chunk.
  await save(); add('a', 1200000);
  assert.equal((await save()).chunks, 3);
  const over = () => encodeStateAsUpdate(room.document).length % chunkSize;
  for (let tries = 0, length = chunkSize; over() && tries < 20; tries++, length += chunkSize - over()) notes.set('b', 'x'.repeat(length));
  await save(); assert.equal(room.storedBytes % chunkSize, 0);
  // A small edit fits in the buffer of the last save.
  const { buffer } = await save(); add('c', 100);
  assert.equal((await save()).buffer, buffer);
  add('d', 900000); await save();
  for (const key of ['a', 'b', 'd']) notes.delete(key);
  assert.equal((await save()).chunks, 1);
});

runtimeTest('all who ask for a save before it begins share it, and one that fails leaves the next to its own', async t => {
  const { room, values } = storedRoom(t), notes = room.document.getMap('notes'), saveSnapshot = room.saveSnapshot;
  let saves = 0, fail = false;
  room.saveSnapshot = async () => { saves++; await new Promise(resolve => setImmediate(resolve)); if (fail) throw new Error('Storage is away'); return saveSnapshot.call(room); };
  const first = room.onSave(); await null; await null;
  notes.set('n', 1);
  const asked = Array.from({ length: 5 }, () => room.onSave());
  await first; notes.set('n', 2);
  await Promise.all(asked);
  assert.equal(saves, 2);
  assert.ok(Buffer.from(values.get('doc:0')).equals(encodeStateAsUpdate(room.document)));
  fail = true;
  const failing = [room.onSave(), room.onSave()];
  for (const result of await Promise.allSettled(failing)) assert.match(result.reason?.message, /Storage is away/);
  fail = false; await room.onSave();
  assert.equal(saves, 4);
});

runtimeTest('asset upload uses magic bytes, authenticated download, private caching and ETags', async t => {
  const { request, env, files } = setup(t), cookie = `cg_session=${await signSession({ name: 'Artist', email: 'artist@example.com' }, env.SESSION_SECRET)}`;
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const upload = await request('/api/assets', { method: 'POST', cookie, bytes, headers: { 'Content-Type': 'text/plain' } });
  assert.equal(upload.status, 200);
  const { asset } = await upload.json();
  assert.match(asset, /^[\da-f-]{36}\.png$/);
  assert.equal(files.get(`assets/${asset}`).httpMetadata.contentType, 'image/png');
  const download = await request(`/assets/${asset}`, { cookie });
  assert.equal(download.status, 200);
  assert.equal(download.headers.get('Content-Type'), 'image/png');
  assert.equal(download.headers.get('Cache-Control'), 'private, max-age=31536000, immutable');
  assert.equal(download.headers.get('ETag'), '"test-etag"');
  assert.deepEqual(new Uint8Array(await download.arrayBuffer()), bytes);
  assert.equal((await request(`/assets/${asset}`)).status, 401);
  assert.equal((await request(`/assets/${asset}`, { cookie, headers: { 'If-None-Match': 'W/"test-etag"' } })).status, 304);
  assert.equal((await request('/api/assets', { method: 'POST', cookie, bytes: 'not an image' })).status, 400);
  assert.equal((await request('/api/assets', { method: 'POST', cookie, bytes, headers: { 'Content-Length': String(30 * 1024 * 1024 + 1) } })).status, 413);
  assert.equal((await request('/assets/00000000-0000-0000-0000-000000000000.png', { cookie })).status, 404);
  assert.equal((await request('/assets/invalid.svg', { cookie })).status, 404);
});

runtimeTest('a file of old generations is served, gzipped and kept by the browser, to whoever can open its board', async t => {
  const { request, env, files, directory } = setup(t), owner = { name: 'Owner', email: 'owner@example.com' }, viewer = { name: 'Viewer', email: 'viewer@example.com' }, stranger = { name: 'Stranger', email: 'stranger@example.com' };
  const board = directory.createBoard('Robots', owner), other = directory.createBoard('Other', owner), cookie = async user => `cg_session=${await signSession(user, env.SESSION_SECRET)}`;
  directory.changeSharing(board.id, owner.email, { member: { email: viewer.email, role: 'view' } });
  const [file] = await writeArchive(env.FILES, board.id, [{ id: 'r1', startedAt: '2026-11-05T10:00:00.000Z' }, { id: 'r2', startedAt: '2026-11-06T10:00:00.000Z' }]), get = async (user, path = `${board.id}/history/${file}`, options) => request(`/api/cloud/boards/${path}`, { ...(user ? { cookie: await cookie(user) } : {}), ...options });
  const answer = await get(viewer);
  assert.deepEqual([answer.status, answer.headers.get('Content-Type'), answer.headers.get('Content-Encoding'), answer.headers.get('Cache-Control')], [200, 'application/json', 'gzip', 'private, max-age=31536000, immutable']);
  assert.deepEqual(JSON.parse(gunzipSync(new Uint8Array(await answer.arrayBuffer()))).map(({ id }) => id), ['r1', 'r2']);
  const { access } = directory.boardFor(board.id, stranger.email) || {};
  assert.deepEqual([(await get(null)).status, (await get(stranger)).status, (await get(owner, undefined, { method: 'DELETE' })).status], [401, 403, 405], access);
  // Only this board's own files, by their own names.
  assert.deepEqual(await Promise.all([`${other.id}/history/${file}`, `${board.id}/history/1766400000000-00000000`, `${board.id}/history/..%2F${file}`, `nobody/history/${file}`].map(async path => (await get(owner, path)).status)), [404, 404, 404, 404]);
});

runtimeTest('upscale alpha inspection is authenticated and only reads the image header', async t => {
  const { request, env } = setup(t), cookie = `cg_session=${await signSession({ name: 'Artist', email: 'artist@example.com' }, env.SESSION_SECRET)}`;
  const asset = '00000000-0000-0000-0000-000000000001.png', path = `/assets/${asset}?inspect=alpha`, calls = [];
  const png = new Uint8Array(41);
  png.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  png.set([73, 68, 65, 84], 37); // IDAT marks the end of the transparency metadata.
  env.FILES.get = async (key, options) => { calls.push([key, options]); return { arrayBuffer: async () => png.buffer }; };
  assert.equal((await request(path)).status, 401);
  for (const [type, alpha] of [[6, true], [2, false]]) {
    png[25] = type;
    const response = await request(path, { cookie });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { alpha });
  }
  assert.deepEqual(calls, Array.from({ length: 2 }, () => [`assets/${asset}`, { range: { offset: 0, length: 256 * 1024 } }]));
});

runtimeTest('image previews are stored once per asset, validated, and served like assets', async t => {
  const { request, env, files } = setup(t), cookie = `cg_session=${await signSession({ name: 'Artist', email: 'artist@example.com' }, env.SESSION_SECRET)}`;
  const { asset } = await (await request('/api/assets', { method: 'POST', cookie, bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]) })).json();
  // A minimal JPEG header: SOF0 with 200 × 100.
  const jpeg = size => new Uint8Array([255, 216, 255, 192, 0, 17, 8, size >> 8, size & 255, 0, 200, 3, 1, 34, 0, 2, 17, 1, 3, 17, 1, 255, 217]);
  assert.equal((await request(`/assets/${asset}/thumb`, { cookie })).status, 204);
  assert.equal((await request(`/assets/${asset}/thumb`, { method: 'PUT', bytes: jpeg(100) })).status, 401);
  assert.equal((await request(`/assets/${asset}/thumb`, { method: 'PUT', cookie, bytes: new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]) })).status, 400);
  assert.equal((await request(`/assets/${asset}/thumb`, { method: 'PUT', cookie, bytes: jpeg(2000) })).status, 400);
  assert.equal((await request('/assets/00000000-0000-0000-0000-000000000000.png/thumb', { method: 'PUT', cookie, bytes: jpeg(100) })).status, 404);
  assert.equal((await request(`/assets/${asset}/thumb`, { method: 'PUT', cookie, bytes: jpeg(100) })).status, 201);
  assert.equal((await request(`/assets/${asset}/thumb`, { method: 'PUT', cookie, bytes: jpeg(120) })).status, 200);
  assert.deepEqual(files.get(`thumbs/${asset}`).body, jpeg(100));
  const preview = await request(`/assets/${asset}/thumb`, { cookie });
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get('Content-Type'), 'image/jpeg');
  assert.equal(preview.headers.get('Cache-Control'), 'private, max-age=31536000, immutable');
  assert.equal((await request(`/assets/${asset}/thumb`, { cookie, headers: { 'If-None-Match': '"test-etag"' } })).status, 304);
  assert.equal((await request(`/assets/${asset}/thumb`)).status, 401);
});

runtimeTest('helper manifest is public, streamed from R2 and never cached or served by static assets', async t => {
  const { request, env, files } = setup(t);
  for (const key of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'SESSION_SECRET', 'DB', 'ASSETS']) delete env[key];
  const manifest = { 'windows-x64': { file: 'Concept-Graph-Helper-windows-x64-setup.exe' } };
  const bytes = new TextEncoder().encode(JSON.stringify(manifest));
  const body = new ReadableStream({ start(controller) { controller.enqueue(bytes); controller.close(); } });
  const key = 'downloads/concept-graph-helper-downloads.json';
  files.set(key, { body, size: bytes.length, httpEtag: '"manifest-etag"', httpMetadata: { contentType: 'text/plain' } });
  const reads = [];
  for (const method of ['get', 'head']) {
    const original = env.FILES[method];
    env.FILES[method] = async key => { reads.push([method, key]); return original(key); };
  }
  const response = await request('/concept-graph-helper-downloads.json', { cookie: 'cg_session=forged', headers: { 'If-None-Match': '"manifest-etag"' } });
  assert.equal(response.status, 200);
  assert.equal(response.body, body);
  assert.equal(response.headers.get('Content-Type'), 'application/json');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(response.headers.get('Content-Length'), String(bytes.length));
  assert.equal(response.headers.has('Set-Cookie'), false);
  assert.deepEqual(await response.json(), manifest);
  const head = await request('/concept-graph-helper-downloads.json', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.body, null);
  assert.equal(head.headers.get('Content-Type'), 'application/json');
  assert.equal(head.headers.get('Cache-Control'), 'no-store');
  assert.equal(head.headers.get('Content-Length'), String(bytes.length));
  files.set(key, { body: '{"updated":true}', size: 16 });
  assert.deepEqual(await (await request('/concept-graph-helper-downloads.json')).json(), { updated: true });
  assert.deepEqual(reads, [['get', key], ['head', key], ['get', key]]);
});

runtimeTest('helper manifest returns uncached JSON errors when absent and rejects writes before reading R2', async t => {
  const { request, env } = setup(t), reads = [];
  for (const method of ['get', 'head']) env.FILES[method] = async key => { reads.push([method, key]); return null; };
  for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS']) {
    const response = await request('/concept-graph-helper-downloads.json', { method });
    assert.equal(response.status, 405);
    assert.deepEqual(await response.json(), { error: 'Method not allowed.' });
  }
  assert.deepEqual(reads, []);
  const response = await request('/concept-graph-helper-downloads.json');
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('Content-Type'), 'application/json');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await response.json(), { error: 'Helper downloads not found.' });
  const head = await request('/concept-graph-helper-downloads.json', { method: 'HEAD' });
  assert.equal(head.status, 404);
  assert.equal(head.body, null);
  assert.equal(head.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(reads, [['get', 'downloads/concept-graph-helper-downloads.json'], ['head', 'downloads/concept-graph-helper-downloads.json']]);
});

runtimeTest('helper downloads stream authenticated installers with attachment headers, lengths and ETags', async t => {
  const { request, env, files } = setup(t), cookie = `cg_session=${await signSession({ name: 'Artist', email: 'artist@example.com' }, env.SESSION_SECRET)}`;
  const names = ['Concept-Graph-Helper-macos-arm64.dmg', 'Concept-Graph-Helper-macos-x64.dmg', 'Concept-Graph-Helper-windows-x64-setup.exe'];
  for (const file of names) {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const body = new ReadableStream({ start(controller) { controller.enqueue(bytes); controller.close(); } });
    files.set(`downloads/${file}`, { body, size: bytes.length, httpEtag: '"download-etag"' });
    const response = await request(`/downloads/${file}`, { cookie });
    assert.equal(response.status, 200);
    assert.equal(response.body, body);
    assert.equal(response.headers.get('Content-Type'), file.endsWith('.dmg') ? 'application/x-apple-diskimage' : 'application/vnd.microsoft.portable-executable');
    assert.equal(response.headers.get('Content-Disposition'), `attachment; filename="${file}"`);
    assert.equal(response.headers.get('Content-Length'), String(bytes.length));
    assert.equal(response.headers.get('ETag'), '"download-etag"');
    assert.equal(response.headers.get('Cache-Control'), 'private, no-cache');
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), bytes);
    const head = await request(`/downloads/${file}`, { cookie, method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get('Content-Length'), String(bytes.length));
    assert.equal(head.body, null);
    const cached = await request(`/downloads/${file}`, { cookie, headers: { 'If-None-Match': 'W/"download-etag"' } });
    assert.equal(cached.status, 304);
    assert.equal(cached.body, null);
    assert.equal((await request(`/downloads/${file}`, { headers: { 'If-None-Match': '*' } })).status, 401);
  }
});

runtimeTest('helper downloads reject invalid filenames and methods before reading R2', async t => {
  const { request, env } = setup(t), cookie = `cg_session=${await signSession({ name: 'Artist', email: 'artist@example.com' }, env.SESSION_SECRET)}`;
  const reads = [];
  env.FILES.get = async key => { reads.push(key); return null; };
  const file = 'Concept-Graph-Helper-windows-x64-setup.exe';
  assert.equal((await request(`/downloads/${file}`)).status, 401);
  assert.equal((await request(`/downloads/${file}`, { cookie: 'cg_session=forged' })).status, 401);
  for (const name of ['private.txt', 'Concept-Graph-Helper-macos-arm64.zip', 'Concept-Graph-Helper-windows-x64.zip', file + '/extra', file + '%0a', file + '%2fsecret', '%2e%2e%2fsecret', '__proto__']) {
    assert.equal((await request(`/downloads/${name}`, { cookie })).status, 404, name);
  }
  for (const method of ['POST', 'PUT', 'DELETE']) assert.equal((await request(`/downloads/${file}`, { cookie, method })).status, 405);
  assert.deepEqual(reads, []);
  assert.equal((await request(`/downloads/${file}`, { cookie })).status, 404);
  assert.deepEqual(reads, [`downloads/${file}`]);
});

runtimeTest('the old site-wide custom node library has no routes: nobody signed in can read or change it', async t => {
  const { request, env, directory } = setup(t), cookie = `cg_session=${await signSession({ name: 'Artist', email: 'artist@example.com' }, env.SESSION_SECRET)}`;
  const template = { id: '00000000-0000-4000-8000-000000000001', name: 'Views', instructions: 'Front and side', assets: [] };
  directory.ctx.storage.sql.exec('INSERT INTO templates (id, value) VALUES (?, ?)', template.id, JSON.stringify(template));
  for (const [path, method, data] of [['/api/templates', 'GET'], ['/api/templates', 'POST', { name: 'Planted', instructions: '', assets: [] }],
    [`/api/templates/${template.id}`, 'PUT', { name: 'Changed', instructions: '', assets: [], expected: template }], [`/api/templates/${template.id}`, 'DELETE', { expected: template }]]) {
    assert.equal((await request(path, { cookie, method, ...(data ? { data } : {}) })).status, 404, `${method} ${path}`);
  }
  assert.deepEqual(directory.listTemplates(), [template]);
});

runtimeTest('adding template storage preserves a pre-existing Directory boards database', t => {
  const database = new DatabaseSync(':memory:'); t.after(() => database.close());
  const sql = { exec(query, ...bindings) { const rows = database.prepare(query).all(...bindings).map(row => ({ ...row })); return { toArray: () => rows }; } };
  sql.exec('CREATE TABLE boards (id TEXT PRIMARY KEY, name TEXT NOT NULL, createdAt TEXT NOT NULL)').toArray();
  sql.exec('INSERT INTO boards VALUES (?, ?, ?)', 'legacy', 'Keep this board', '2026-01-01T00:00:00.000Z').toArray();
  const directory = new Directory({ storage: { sql } }, {});
  assert.equal(directory.getBoard('legacy').name, 'Keep this board'); assert.deepEqual(directory.listTemplates(), []);
  sql.exec('INSERT INTO templates (id, value) VALUES (?, ?)', 'library', JSON.stringify({ id: 'library', name: 'Old library' }));
  assert.equal(new Directory(directory.ctx, {}).listTemplates().length, 1);
  assert.equal(directory.getBoard('legacy').name, 'Keep this board');
});

runtimeTest('real PartyServer router gates board upgrades and cannot expose Directory', async t => {
  const { request, env, directory, routed } = setup(t), board = directory.createBoard('Shared');
  const cookie = `cg_session=${await signSession({ name: 'Artist', email: 'artist@example.com' }, env.SESSION_SECRET)}`;
  const headers = { Upgrade: 'websocket', Origin: 'http://localhost:8787' };
  assert.equal((await request(`/parties/board-room/${board.id}`, { headers })).status, 401);
  assert.equal((await request(`/parties/board-room/${crypto.randomUUID()}`, { cookie, headers })).status, 404);
  assert.equal((await request(`/parties/board-room/${board.id}`, { cookie })).status, 426);
  assert.equal((await request('/parties/directory/boards', { cookie, headers })).status, 404);
  assert.equal((await request(`/parties/board-room/${board.id}`, { cookie, headers: { ...headers, Origin: 'https://other.example' } })).status, 403);
  assert.equal(routed.length, 0);
  assert.equal(await (await request(`/parties/board-room/${board.id}`, { cookie, headers })).text(), 'routed');
  assert.equal(routed.length, 1);
  assert.equal(routed[0].headers.get('x-partykit-namespace'), 'board-room');
});

runtimeTest('Yjs snapshots chunk, reload, roll back failed writes and remove stale chunks', async t => {
  const values = new Map();
  let failKey;
  const storage = {
    kv: { get: key => values.get(key), put(key, value) { if (key === failKey) throw new Error('disk full'); values.set(key, structuredClone(value)); }, delete: key => values.delete(key) },
    transactionSync(callback) {
      const previous = new Map(values);
      try { return callback(); }
      catch (error) { values.clear(); for (const [key, value] of previous) values.set(key, value); throw error; }
    },
    getAlarm: async () => null, setAlarm: async () => {}
  };
  const files = { objects: new Map(), async put(key, body, options = {}) { this.objects.set(key, { key, body, customMetadata: options.customMetadata }); }, async get(key) { return this.objects.get(key) || null; }, async list({ prefix }) { return { objects: [...this.objects.values()].filter(object => object.key.startsWith(prefix)), truncated: false }; }, async delete(keys) { for (const key of [keys].flat()) this.objects.delete(key); } };
  const makeRoom = () => { const room = new BoardRoom({ storage, id: { name: 'snapshot-test' }, getWebSockets: () => [] }, { FILES: files, Directory: { idFromName: name => name, get: () => ({ updateBoardStats() {} }) } }); t.after(() => room.document.destroy()); return room; };
  const room = makeRoom();
  await room.onLoad();
  room.document.getMap('nodes').set('large', 'x'.repeat(1200000));
  await room.onSave();
  assert.equal(values.get('doc:count'), 3);
  for (let i = 0; i < 3; i++) assert.ok(values.get(`doc:${i}`).byteLength <= 512 * 1024);
  const restored = makeRoom();
  await restored.onLoad();
  assert.equal(restored.document.getMap('nodes').get('large'), 'x'.repeat(1200000));
  const before = new Map(values);
  room.document.getMap('nodes').set('extra', 'y'.repeat(100000));
  failKey = 'doc:1';
  await assert.rejects(room.onSave(), /disk full/);
  assert.deepEqual(values, before);
  failKey = undefined;
  room.document.getMap('nodes').clear();
  room.getConnections = () => [];
  await room.onClose({ id: 'last', state: null }, 1000, '', true);
  assert.equal(values.get('doc:count'), 1);
  assert.equal(values.has('doc:1'), false);
  assert.equal(values.has('doc:2'), false);
  const empty = makeRoom();
  await empty.onLoad();
  assert.equal(empty.document.getMap('nodes').size, 0);
  values.delete('doc:0');
  await assert.rejects(makeRoom().onLoad(), /Incomplete board snapshot/);
});

runtimeTest('analytics ingestion requires a signed-in cookie, the admin page is the app, and admin reads require the Team access site role', async t => {
  const { request, directory } = setup(t), cookie = `cg_session=${await signSession({ email: 'person@example.com', name: 'Person' }, 'session-test')}`;
  assert.equal((await request('/api/analytics/events', { method: 'POST', data: {} })).status, 401);
  assert.equal((await request('/api/analytics/batch', { method: 'POST', data: {} })).status, 401);
  // Signed out or not an admin, the page is the app, which asks to sign in or says only admins can view it.
  assert.equal((await request('/admin/analytics')).status, 200);
  assert.equal((await request('/admin/analytics', { cookie })).status, 200);
  assert.equal((await request('/api/analytics/overview')).status, 401);
  assert.equal((await request('/api/analytics/overview', { cookie })).status, 403);
  directory.env.SITE_OWNER_EMAIL = 'person@example.com';
  assert.notEqual((await request('/api/analytics/overview', { cookie })).status, 403);
});

runtimeTest('GLB assets are authenticated and served as model/gltf-binary for GET and HEAD', async t => {
  const { cubeGlb } = await import('./fixtures/cube-glb.mjs'), app = setup(t), asset = '11111111-1111-1111-1111-111111111111.glb';
  app.files.set('assets/' + asset, { body: cubeGlb(), size: cubeGlb().length, httpEtag: '"cube"' });
  const cookie = `cg_session=${await signSession({ name: 'Artist', email: 'artist@example.com' }, app.env.SESSION_SECRET)}`;
  const response = await app.request('/assets/' + asset, { cookie }); assert.equal(response.status, 200); assert.equal(response.headers.get('Content-Type'), 'model/gltf-binary'); assert.deepEqual(new Uint8Array(await response.arrayBuffer()), cubeGlb());
  const head = await app.request('/assets/' + asset, { method: 'HEAD', cookie }); assert.equal(head.status, 200); assert.equal(head.headers.get('Content-Type'), 'model/gltf-binary'); assert.equal((await head.arrayBuffer()).byteLength, 0);
  assert.equal((await app.request('/assets/' + asset)).status, 401);
});

runtimeTest('FBX assets are available as authenticated and signed downloads', async t => {
  const { signMcpFile } = await import('../cloud/auth.mjs'), app = setup(t), asset = '11111111-1111-1111-1111-111111111111.fbx';
  const body = await readFile(new URL('./fixtures/quad-cube.fbx', import.meta.url));
  app.files.set('assets/' + asset, { body, size: body.length, httpEtag: '"quad"' });
  const cookie = `cg_session=${await signSession({ name: 'Artist', email: 'artist@example.com' }, app.env.SESSION_SECRET)}`;
  const token = await signMcpFile(asset, app.env.SESSION_SECRET);
  for (const response of [await app.request('/assets/' + asset, { cookie }), await app.request(`/api/mcp-files/${asset}?token=${token}`)]) {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Content-Type'), 'application/octet-stream');
    assert.equal(response.headers.get('Content-Disposition'), `attachment; filename="${asset}"`);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), body);
  }
  assert.equal((await app.request('/assets/' + asset)).status, 401);
});

runtimeTest('GLB asset upload streams valid models, rejects malformed/oversize inputs and enforces board edit access without fal', async t => {
  const { cubeGlb } = await import('./fixtures/cube-glb.mjs');
  const { maxModelBytes } = await import('../src/model-assets.mjs');
  const { env, directory, files } = setup(t), owner = { name: 'Owner', email: 'owner@example.com' }, editor = { name: 'Editor', email: 'editor@example.com' }, viewer = { name: 'Viewer', email: 'viewer@example.com' };
  const board = directory.createBoard('Models', owner), path = `http://localhost:8787/api/assets?boardId=${board.id}`;
  directory.changeSharing(board.id, owner.email, { member: { email: editor.email, role: 'edit' } });
  directory.changeSharing(board.id, owner.email, { member: { email: viewer.email, role: 'view' } });
  const upload = async (bytes, user = editor, headers = {}) => {
    const request = new Request(path, { method: 'POST', headers: { Cookie: `cg_session=${await signSession(user, env.SESSION_SECRET)}`, 'Content-Type': 'model/gltf-binary', ...headers }, body: bytes });
    request.arrayBuffer = () => { throw new Error('No whole-file buffering'); };
    return worker.fetch(request, env);
  };
  const good = cubeGlb(), response = await upload(good), result = await response.json();
  assert.equal(response.status, 200); assert.match(result.asset, /\.glb$/); assert.equal(result.bytes, good.length);
  assert.deepEqual(files.get('assets/' + result.asset).body, good); assert.equal(files.get('assets/' + result.asset).httpMetadata.contentType, 'model/gltf-binary');
  for (const bytes of [new Uint8Array(12), good.subarray(0, good.length - 1)]) {
    const bad = await upload(bytes); assert.equal(bad.status, 400); assert.match((await bad.json()).error, /GLB/);
  }
  const declared = good.slice(0, 12); new DataView(declared.buffer).setUint32(8, maxModelBytes + 1, true);
  assert.equal((await upload(declared)).status, 400);
  assert.equal((await upload(good, editor, { 'Content-Length': String(maxModelBytes + 1) })).status, 400);
  assert.equal((await upload(good, viewer)).status, 403);
  assert.equal((await upload(good, { name: 'Stranger', email: 'stranger@example.com' })).status, 403);
  assert.equal(files.size, 1);
  let sent = 0, completed = false;
  const length = 6 * 1024 * 1024, header = good.slice(0, 12), parts = [];
  new DataView(header.buffer).setUint32(8, length, true);
  env.FILES.createMultipartUpload = async () => ({
    async uploadPart(partNumber, bytes) {
      if (partNumber === 1) assert.ok(sent < length, 'The first R2 part must be uploaded before the request is fully read');
      parts.push(bytes.byteLength); return { partNumber, etag: 'test' };
    }, async complete() { completed = true; }, async abort() { assert.fail('valid upload aborted'); }
  });
  const stream = new ReadableStream({ pull(controller) {
    if (sent === length) return controller.close();
    const chunk = new Uint8Array(Math.min(64 * 1024, length - sent)); if (!sent) chunk.set(header);
    sent += chunk.length; controller.enqueue(chunk);
  } });
  const streamed = await worker.fetch(new Request(path, { method: 'POST', duplex: 'half', headers: { Cookie: `cg_session=${await signSession(editor, env.SESSION_SECRET)}`, 'Content-Type': 'model/gltf-binary' }, body: stream }), env);
  assert.equal(streamed.status, 200); assert.equal((await streamed.json()).bytes, length);
  assert.equal(completed, true); assert.deepEqual(parts, [5 * 1024 * 1024, 1024 * 1024]);
});


runtimeTest('video input capabilities require no session, only expose their named image, and MP4 supports streamed range reads', async t => {
  const { env, request, files } = setup(t), { signVideoInput } = await import('../cloud/auth.mjs');
  const asset = '11111111-1111-1111-1111-111111111111.png', video = '22222222-2222-2222-2222-222222222222.mp4', bytes = new Uint8Array([0,0,0,20,102,116,121,112,105,115,111,109,0,0,0,0,105,115,111,109]);
  await env.FILES.put('assets/'+asset,bytes,{httpMetadata:{contentType:'image/png'}});
  const token = await signVideoInput(asset,env.SESSION_SECRET), get = path => worker.fetch(new Request('http://localhost:8787'+path),env,{waitUntil(){}});
  const input = await get(`/api/video-inputs/${asset}?token=${token}`); assert.equal(input.status,200);assert.equal(input.headers.get('Cache-Control'),'no-store');assert.deepEqual(new Uint8Array(await input.arrayBuffer()),bytes);
  assert.equal((await get(`/api/video-inputs/${asset}`)).status,403);assert.equal((await get(`/api/video-inputs/${video}?token=${token}`)).status,403);
  const expired = await signVideoInput(asset,env.SESSION_SECRET,Date.now()-21*60000);assert.equal((await get(`/api/video-inputs/${asset}?token=${expired}`)).status,403);
  assert.equal((await get('/assets/'+video)).status,401);
  const original = env.FILES.get;env.FILES.get = async (key, options) => key === 'assets/'+video ? { body: bytes.subarray(4,12), size: bytes.length, range: {offset:4,length:8}, httpEtag:'"video"' } : original(key,options);
  const cookie = 'cg_session='+await signSession(sessionIdentity({name:'Viewer',email:'viewer@example.com'}),env.SESSION_SECRET);
  const response = await worker.fetch(new Request('http://localhost:8787/assets/'+video,{headers:{Cookie:cookie,Range:'bytes=4-11'}}),env,{waitUntil(){}});
  assert.equal(response.status,206);assert.equal(response.headers.get('Content-Type'),'video/mp4');assert.equal(response.headers.get('Content-Range'),'bytes 4-11/20');assert.equal(response.headers.get('Content-Length'),'8');assert.equal((await response.arrayBuffer()).byteLength,8);
});

runtimeTest('signed model inputs stream only the named GLB or FBX for one hour', async t => {
  const { env } = setup(t), { signMcpFile, signModelInput } = await import('../cloud/auth.mjs');
  const glb = '11111111-1111-1111-1111-111111111111.glb', fbx = '22222222-2222-2222-2222-222222222222.fbx';
  const objects = new Map([[glb, 'glTF test'], [fbx, '; FBX test']]);
  let reads = 0;
  env.FILES.get = async key => {
    reads++;
    const data = objects.get(key.slice('assets/'.length));
    return data ? { size: data.length, body: new Response(data).body, arrayBuffer: () => assert.fail('The Worker must stream the model') } : null;
  };
  env.FILES.head = async key => ({ size: objects.get(key.slice('assets/'.length)).length });
  const get = (asset, token, method) => worker.fetch(new Request(`http://localhost:8787/api/model-inputs/${asset}?token=${token}`, { method }), env, { waitUntil() {} });
  const glbToken = await signModelInput(glb, env.SESSION_SECRET);
  const expired = await signModelInput(glb, env.SESSION_SECRET, Date.now() - 60 * 60 * 1000);
  assert.equal((await get(glb, expired)).status, 403);
  assert.equal((await get(fbx, glbToken)).status, 403);
  assert.equal((await get(glb, glbToken + 'x')).status, 403);
  assert.equal((await get(glb, await signMcpFile(glb, env.SESSION_SECRET))).status, 403);
  const image = glb.replace('.glb', '.png');
  assert.equal((await get(image, await signModelInput(image, env.SESSION_SECRET))).status, 403);
  assert.equal((await get(glb, glbToken, 'POST')).status, 405);
  const head = await get(glb, glbToken, 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('Content-Length'), String(objects.get(glb).length));
  assert.equal(await head.text(), '');
  assert.equal(reads, 0);
  for (const [asset, data] of objects) {
    const file = await get(asset, await signModelInput(asset, env.SESSION_SECRET));
    assert.equal(file.status, 200);
    assert.equal(file.headers.get('Cache-Control'), 'no-store');
    assert.equal(file.headers.get('Content-Type'), asset === glb ? 'model/gltf-binary' : 'application/octet-stream');
    assert.equal(await file.text(), data);
  }
});

runtimeTest('SVG assets are sandboxed attachments on both download routes and cannot be uploaded as images', async t => {
  const { signMcpFile } = await import('../cloud/auth.mjs'), { request, env, files } = setup(t);
  const asset = '11111111-1111-1111-1111-111111111111.svg', body = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><text>Title</text></svg>');
  const cookie = `cg_session=${await signSession({ name: 'Artist', email: 'artist@example.com' }, env.SESSION_SECRET)}`;
  const upload = await request('/api/assets', { method: 'POST', cookie, bytes: body, headers: { 'Content-Type': 'image/svg+xml' } });
  assert.equal(upload.status, 400);
  assert.equal(files.size, 0);
  files.set('assets/' + asset, { body, size: body.length, httpEtag: '"svg"' });
  const token = await signMcpFile(asset, env.SESSION_SECRET);
  for (const response of [await request('/assets/' + asset, { cookie }), await request(`/api/mcp-files/${asset}?token=${token}`)]) {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Content-Type'), 'image/svg+xml');
    assert.equal(response.headers.get('Content-Disposition'), `attachment; filename="${asset}"`);
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.equal(response.headers.get('Content-Security-Policy'), "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:");
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), body);
  }
});

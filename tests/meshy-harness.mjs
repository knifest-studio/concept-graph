// Shared by the Meshy tests: the cloud Worker with real rooms and SQL, and the fake Meshy answered through fetch.
import test from 'node:test';
import * as nodeModule from 'node:module';
import { Readable } from 'node:stream';
import { signSession } from '../cloud/auth.mjs';
import { applyLocalGraph, readCloudGraph } from '../src/cloud-sync.mjs';

// Only the Cloudflare base class is replaced; routing, Yjs, SQL and the rooms run for real, as in nano-banana.test.mjs.
let DatabaseSync, worker, BoardRoom, Directory;
if (nodeModule.registerHooks) {
  ({ DatabaseSync } = await import('node:sqlite'));
  const hooks = nodeModule.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier !== 'cloudflare:workers') return nextResolve(specifier, context);
      return { url: 'data:text/javascript,' + encodeURIComponent('export const env = {}; export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } } export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }'), shortCircuit: true };
    },
  });
  try { ({ default: worker, BoardRoom, Directory } = await import('../cloud/worker.mjs')); }
  finally { hooks.deregister(); }
}
export const runtimeTest = nodeModule.registerHooks ? test : test.skip;

export function png(width = 1, height = 1) {
  const bytes = new Uint8Array(33), view = new DataView(bytes.buffer);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]); view.setUint32(16, width); view.setUint32(20, height); bytes.set([8, 6, 0, 0, 0], 24);
  return bytes;
}

// The fake Meshy server answered through fetch, without opening a port.
export function stand(handler, log = []) {
  return async (url, init = {}) => {
    const request = new Request(url, init), parsed = new URL(request.url), body = request.body ? Buffer.from(await request.arrayBuffer()) : null;
    if (body) log.push({ method: request.method, path: parsed.pathname, body: JSON.parse(body) });
    else log.push({ method: request.method, path: parsed.pathname });
    const incoming = Object.assign(Readable.from(body ? [body] : []), { method: request.method, url: parsed.pathname + parsed.search, headers: { host: parsed.host, ...Object.fromEntries(request.headers) } });
    let status, headers, bytes;
    await handler(incoming, { writeHead: (code, values) => { status = code; headers = values; }, end: value => { bytes = value; } });
    return new Response(bytes === '' ? null : bytes, { status, headers: Object.fromEntries(Object.entries(headers).map(([key, value]) => [key, String(value)])) });
  };
}
export const answer = (status, body, headers) => Response.json(body, { status, headers });

export function cloudSetup(t, extra = {}) {
  const database = new DatabaseSync(':memory:');
  t.after(() => database.close());
  const sql = { exec(query, ...bindings) { const rows = database.prepare(query).all(...bindings).map(row => ({ ...row })); return { toArray: () => rows }; } };
  const files = new Map(), waits = [], rooms = new Map();
  let directory;
  const env = {
    SESSION_SECRET: 'session-test', NANO_BANANA_ALLOWED: '@studio.example', NANO_BANANA_DAILY_IMAGES: '100', NANO_BANANA_MONTHLY_USD: '100', SITE_OWNER_EMAIL: 'lead@studio.example',
    Directory: { idFromName: name => name, get: () => directory },
    BoardRoom: { idFromName: name => name, get: name => rooms.get(name) || room(name) },
    FILES: {
      async put(key, bytes, metadata) { files.set(key, { bytes: new Uint8Array(bytes), size: bytes.byteLength, ...metadata }); },
      async get(key) { const file = files.get(key); return file ? { size: file.size, httpMetadata: file.httpMetadata, arrayBuffer: async () => file.bytes.slice().buffer, get body() { return new Blob([file.bytes]).stream(); } } : null; },
      async head(key) { return files.get(key) || null; },
      async delete(keys) { for (const key of [keys].flat()) files.delete(key); },
      // R2 multipart, kept whole in memory.
      async createMultipartUpload(key, metadata) {
        const parts = [];
        return { uploadPart: async (number, bytes) => { parts[number - 1] = new Uint8Array(bytes); return { partNumber: number }; },
          complete: async () => { const bytes = Buffer.concat(parts); files.set(key, { bytes, size: bytes.length, ...metadata }); }, abort: async () => {} };
      },
    },
    ASSETS: { fetch: async () => new Response('static') }, ...extra,
  };
  directory = new Directory({ storage: { sql } }, env);
  const room = name => {
    const values = new Map(), storage = { kv: { get: key => values.get(key), put: (key, value) => values.set(key, value), delete: key => values.delete(key) }, transactionSync: callback => callback(),
      get: async key => values.get(key), put: async (key, value) => { values.set(key, value); }, getAlarm: async () => null, setAlarm: async () => {} };
    const created = new BoardRoom({ storage, id: { name }, waitUntil: promise => waits.push(promise), blockConcurrencyWhile: callback => callback(), getWebSockets: () => [] }, env);
    created.onSave = async () => {};
    rooms.set(name, created); t.after(() => created.document.destroy());
    return created;
  };
  const request = (path, { cookie } = {}) => worker.fetch(new Request(`http://localhost:8787${path}`, { headers: cookie ? { Cookie: cookie } : {} }), env);
  const cookie = email => signSession({ name: 'Lead', email }, env.SESSION_SECRET).then(value => `cg_session=${value}`);
  const board = directory.createBoard('Robots'), boardRoom = room(board.id), reference = '12345678-1234-1234-1234-123456789abc.png';
  applyLocalGraph(boardRoom.document, { nodes: [{ id: 'i', type: 'image', position: { x: 0, y: 0 }, data: { asset: reference, caption: 'Robot' } }], edges: [], groups: [], runs: [] }, { nodes: [], edges: [], groups: [], runs: [] }, 'seed');
  files.set(`assets/${reference}`, { bytes: png(640, 480), size: 33 });
  const add = (nodes, edges = []) => { const before = readCloudGraph(boardRoom.document); applyLocalGraph(boardRoom.document, { ...before, nodes: [...before.nodes, ...nodes], edges: [...before.edges, ...edges] }, before, 'seed'); };
  return { env, directory, files, request, cookie, board, boardRoom, add, settle: async () => { await Promise.all(waits); await Promise.all(waits); } };
}
export const lead = { name: 'Lead', email: 'lead@studio.example' };

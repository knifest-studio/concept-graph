// Local AIMoCap fake, the API read 2026-12-04 from https://aimocap.net/docs/api-reference: create a job, PUT the clip to
// its upload link, complete the upload, poll, read the result. Point AIMOCAP_ENDPOINT at it with any AIMOCAP_API_KEY.
// node scripts/fake-aimocap.mjs (PORT changes the port, FAKE_DELAY_MS how long a job runs). Error codes come back as
// { error: { code, message } }, one of the shapes cloud/mocap.mjs reads, since the real body shape is not documented.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const ticks = 46186158000; // FBX time units per second
// A walking MetaHuman-style skeleton with bones only, no mesh: what AIMoCap's default target may deliver. ASCII FBX 7.4
// with one take of Lcl Rotation/Translation curves, readable by three.js FBXLoader.
const skeleton = [
  ['root', null, [0, 0, 0]], ['pelvis', 'root', [0, 95, 0]], ['spine_01', 'pelvis', [0, 12, 0]], ['spine_03', 'spine_01', [0, 25, 0]], ['neck_01', 'spine_03', [0, 20, 0]], ['head', 'neck_01', [0, 12, 0]],
  ...['l', 'r'].flatMap(side => {
    const x = side === 'l' ? 1 : -1;
    return [[`clavicle_${side}`, 'spine_03', [8 * x, 15, 0]], [`upperarm_${side}`, `clavicle_${side}`, [12 * x, 0, 0]], [`lowerarm_${side}`, `upperarm_${side}`, [28 * x, 0, 0]], [`hand_${side}`, `lowerarm_${side}`, [25 * x, 0, 0]],
      [`thigh_${side}`, 'pelvis', [10 * x, -5, 0]], [`calf_${side}`, `thigh_${side}`, [0, -42, 0]], [`foot_${side}`, `calf_${side}`, [0, -40, 0]], [`ball_${side}`, `foot_${side}`, [0, -8, 12]]];
  }),
];
// One stride a second: legs and arms swing in opposition, knees bend, arms hang down from the T-pose.
const stride = (seconds, phase) => Array.from({ length: seconds * 4 + 1 }, (_, index) => Math.sin((index / 4 + phase) * Math.PI * 2));
function curves(seconds) {
  const swing = (side, amount) => stride(seconds, side === 'l' ? 0 : .5).map(value => value * amount);
  return [
    ['pelvis', 'T', { y: stride(seconds, .25).map(value => 95 + 2 * Math.abs(value)), z: Array.from({ length: seconds * 4 + 1 }, (_, index) => index * 15) }],
    ...['l', 'r'].flatMap(side => [
      [`thigh_${side}`, 'R', { x: swing(side, 28) }],
      [`calf_${side}`, 'R', { x: swing(side, 20).map(value => 25 + value) }],
      [`upperarm_${side}`, 'R', { x: swing(side, -25), z: swing(side, 0).map(() => side === 'l' ? -75 : 75) }],
    ]),
  ];
}
export function skeletonFbx({ seconds = 2 } = {}) {
  const ids = new Map(skeleton.map(([name], index) => [name, 1000 + index])), lines = [], connections = [];
  const list = values => `*${values.length} {\n\t\t\ta: ${values.join(',')}\n\t\t}`;
  for (const [name, parent, [x, y, z]] of skeleton) {
    lines.push(`\tModel: ${ids.get(name)}, "Model::${name}", "LimbNode" {\n\t\tVersion: 232\n\t\tProperties70:  {\n\t\t\tP: "Lcl Translation", "Lcl Translation", "", "A",${x},${y},${z}\n\t\t}\n\t}`);
    connections.push(`\tC: "OO",${ids.get(name)},${parent ? ids.get(parent) : 0}`);
  }
  const stack = 5000, layer = 5001, times = Array.from({ length: seconds * 4 + 1 }, (_, index) => index * ticks / 4);
  lines.push(`\tAnimationStack: ${stack}, "AnimStack::Take 001", "" {\n\t\tProperties70:  {\n\t\t\tP: "LocalStop", "KTime", "Time", "",${seconds * ticks}\n\t\t}\n\t}`, `\tAnimationLayer: ${layer}, "AnimLayer::BaseLayer", "" {\n\t}`);
  connections.push(`\tC: "OO",${layer},${stack}`);
  let next = 6000;
  for (const [bone, kind, axes] of curves(seconds)) {
    const node = next++;
    lines.push(`\tAnimationCurveNode: ${node}, "AnimCurveNode::${kind}", "" {\n\t}`);
    connections.push(`\tC: "OO",${node},${layer}`, `\tC: "OP",${node},${ids.get(bone)}, "${kind === 'T' ? 'Lcl Translation' : 'Lcl Rotation'}"`);
    // FBXLoader reads a rotation only when all three axes have curves, as exporters always write them.
    const still = kind === 'T' ? skeleton.find(([name]) => name === bone)[2] : [0, 0, 0];
    for (const [axis, values] of ['x', 'y', 'z'].map((axis, index) => [axis, axes[axis] || times.map(() => still[index])])) {
      const curve = next++;
      lines.push(`\tAnimationCurve: ${curve}, "AnimCurve::", "" {\n\t\tDefault: 0\n\t\tKeyVer: 4009\n\t\tKeyTime: ${list(times)}\n\t\tKeyValueFloat: ${list(values.map(value => Math.round(value * 1000) / 1000))}\n\t}`);
      connections.push(`\tC: "OP",${curve},${node}, "d|${axis.toUpperCase()}"`);
    }
  }
  return Buffer.from(`; FBX 7.4.0 project file
; Concept Graph AIMoCap fake: a skeleton with no mesh
FBXHeaderExtension:  {
\tFBXHeaderVersion: 1003
\tFBXVersion: 7400
}
GlobalSettings:  {
\tVersion: 1000
\tProperties70:  {
\t\tP: "UpAxis", "int", "Integer", "",1
\t\tP: "UpAxisSign", "int", "Integer", "",1
\t\tP: "FrontAxis", "int", "Integer", "",2
\t\tP: "FrontAxisSign", "int", "Integer", "",1
\t\tP: "CoordAxis", "int", "Integer", "",0
\t\tP: "CoordAxisSign", "int", "Integer", "",1
\t\tP: "UnitScaleFactor", "double", "Number", "",1
\t}
}
Objects:  {
${lines.join('\n')}
}
Connections:  {
${connections.join('\n')}
}
`);
}
// The smallest MP4 the board stores (ftyp box only); enough for storage and download checks.
export const previewMp4 = () => Buffer.from([0, 0, 0, 20, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0, 105, 115, 111, 109]);

const fps = [24, 30, 60, 120], types = ['full_body', 'upper_body'], maxBytes = 50 * 1024 * 1024, maxSeconds = 30;
const send = (response, status, value) => { const body = Buffer.from(JSON.stringify(value)); response.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': body.length }); response.end(body); };
async function readBody(request, limit) {
  const parts = [];
  let size = 0;
  for await (const part of request) { size += part.length; if (size > limit) return null; parts.push(part); }
  return Buffer.concat(parts);
}

// `failures` makes the next create or complete answer with an error code ({ create: 'export_fps_invalid' }), for tests.
export function fakeAimocapHandler({ delay = 2000, failures = {} } = {}) {
  const jobs = new Map();
  return async (request, response) => {
    const origin = `http://${request.headers.host}`, url = new URL(request.url, origin), path = url.pathname;
    const fail = (status, code) => send(response, status, { error: { code, message: `Fake AIMoCap refused: ${code}` } });
    const upload = /^\/uploads\/([\da-f-]+)$/.exec(path)?.[1];
    if (request.method === 'PUT' && upload) {
      const job = jobs.get(upload);
      if (!job || url.searchParams.get('signature') !== job.signature) return send(response, 403, { message: 'Bad signature.' });
      if (request.headers.authorization) return send(response, 400, { message: 'Presigned uploads take no Authorization header.' });
      // S3-style presigned links need the length up front.
      if (!request.headers['content-length']) return send(response, 411, { message: 'Content-Length required.' });
      const bytes = await readBody(request, maxBytes);
      if (!bytes) return send(response, 413, { message: 'Too large.' });
      if (bytes.length < 12 || bytes.subarray(4, 8).toString('latin1') !== 'ftyp') return send(response, 400, { message: 'Not an MP4.' });
      job.uploaded = bytes.length;
      response.writeHead(200); return response.end();
    }
    const result = /^\/results\/([\da-f-]+)\/(default\.fbx|preview\.mp4)$/.exec(path);
    if (request.method === 'GET' && result) {
      if (!jobs.get(result[1])?.done) return send(response, 404, { message: 'Not ready.' });
      const fbx = result[2] === 'default.fbx', bytes = fbx ? skeletonFbx() : previewMp4();
      response.writeHead(200, { 'Content-Type': fbx ? 'application/octet-stream' : 'video/mp4', 'Content-Length': bytes.length }); return response.end(bytes);
    }
    if (!path.startsWith('/api/v1/mocap/jobs')) return send(response, 404, { message: 'Not found.' });
    if (!/^Bearer \S+/.test(request.headers.authorization || '')) return send(response, 401, { error: { code: 'unauthorized', message: 'API key missing.' } });
    if (request.method === 'POST' && path === '/api/v1/mocap/jobs') {
      let input;
      try { input = JSON.parse(await readBody(request, 64 * 1024)); } catch {}
      if (failures.create) return fail(400, failures.create);
      if (!input?.sourceFilename) return fail(400, 'api_source_duration_invalid');
      if (!fps.includes(input.exportFps ?? 30)) return fail(400, 'export_fps_invalid');
      if (!types.includes(input.mocapType)) return fail(400, 'mocap_type_invalid');
      if (!Array.isArray(input.targetIds) || !input.targetIds.length) return fail(400, 'api_target_ids_required');
      if (input.targetIds.some(id => !['default', 'unitree_g1'].includes(id))) return fail(400, 'api_target_unsupported');
      const jobId = randomUUID(), signature = randomUUID();
      jobs.set(jobId, { input, signature, status: 'draft' });
      return send(response, 200, { data: { jobId, status: 'draft', mocapType: input.mocapType, uploadUrl: `${origin}/uploads/${jobId}?signature=${signature}`, sourceKey: `uploads/${jobId}.mp4` } });
    }
    const match = /^\/api\/v1\/mocap\/jobs\/([\da-f-]+)(\/complete-upload|\/result)?$/.exec(path), job = match && jobs.get(match[1]);
    if (!job) return send(response, 404, { error: { code: 'not_found', message: 'No such job.' } });
    if (request.method === 'POST' && match[2] === '/complete-upload') {
      if (failures.complete) return fail(400, failures.complete);
      if (!job.uploaded) return fail(400, 'api_source_duration_invalid');
      if (job.uploaded > maxBytes) return fail(400, 'api_file_size_limit_exceeded');
      const end = job.input.trimEndSec ?? job.input.sourceDurationSec;
      if (end > maxSeconds) return fail(400, 'api_duration_limit_exceeded');
      if (job.input.trimEndSec !== undefined && !(job.input.trimEndSec > (job.input.trimStartSec || 0))) return fail(400, 'api_trim_range_invalid');
      Object.assign(job, { status: 'processing', at: Date.now() });
      return send(response, 200, { data: { jobId: match[1], status: 'processing' } });
    }
    if (job.status === 'processing' && Date.now() - job.at >= delay) Object.assign(job, { status: 'completed', done: true });
    if (request.method === 'GET' && !match[2]) return send(response, 200, { data: { job: { id: match[1], status: job.status, mocapType: job.input.mocapType } } });
    if (request.method === 'GET' && match[2] === '/result') {
      if (!job.done) return fail(409, 'job_not_completed');
      return send(response, 200, { data: { jobId: match[1], status: 'completed', targetIds: ['default'], mocapType: job.input.mocapType, previewVideoUrl: `${origin}/results/${match[1]}/preview.mp4`,
        outputs: [{ targetId: 'default', resultType: 'fbx', status: 'completed', fbxUrl: `${origin}/results/${match[1]}/default.fbx` }] } });
    }
    return send(response, 405, { message: 'Method not allowed.' });
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 8850, delay = Number(process.env.FAKE_DELAY_MS ?? 2000);
  createServer(fakeAimocapHandler({ delay })).listen(port, '127.0.0.1', () => console.log(`Fake AIMoCap listening on http://127.0.0.1:${port}`));
}

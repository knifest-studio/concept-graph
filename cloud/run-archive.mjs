import { poseTask } from '../graph.mjs';
import { pack, unpack } from './versions.mjs';

// Every generation leaves a record on its board, and nothing removes one. On Dec 22 2026 the team's largest board had
// 6,169 of them, three quarters older than a week, in 11 of the 35 MiB its document takes with light cards, with about
// 150 more every day. Old ones move to files in R2, history/<board>/<file>: gzipped JSON, never changed once written, as
// lasting as the board's images. Its document lists the files (src/run-archive.mjs); versions and backups hold that list.
const day = 24 * 60 * 60 * 1000;
// What stays is the last week's and at least the newest 500 (agents read up to that many), and never more than 2,000. A
// move takes 500 or more at once: each is one more file for every tab to load.
export const keepFor = 7 * day, keepNewest = 500, keepMost = 2000, moveFrom = 500, perFile = 1000;

const filePattern = /^\d{13}-[\da-f]{8}$/;
export const archivePrefix = board => `history/${board}/`;
export const archiveKey = (board, file) => filePattern.test(file) ? archivePrefix(board) + file : null;

const active = run => ['running', 'queued'].includes(run.status), started = run => Date.parse(run.startedAt || run.createdAt);

// The runs that should leave the document now, oldest first; none while they are few. What a card shows of a run stays
// with it: the last failure or report of a prompt that is still here. So do Pose runs, which mark their images, and any
// copy of them, as poses (image-control.mjs).
export function runsToMove(doc, now = Date.now()) {
  const nodes = doc.getMap('nodes'), latest = new Map(), place = run => JSON.stringify([run.nodeId, run.provider]);
  const runs = [...doc.getMap('runs')].filter(([id, run]) => run?.id === id && Number.isFinite(started(run))).map(([, run]) => run).sort((a, b) => started(a) - started(b));
  for (const run of runs) latest.set(place(run), run);
  const shown = run => run.task === poseTask || (nodes.has(run.nodeId) && (run.error || run.report) && latest.get(place(run)) === run);
  const old = runs.slice(0, -keepNewest).filter((run, index) => (index < runs.length - keepMost || started(run) < now - keepFor) && !active(run) && !shown(run));
  return old.length >= moveFrom ? old : [];
}

// Writes runs as one file; gives its name and what the document says of it.
export async function writeArchive(bucket, board, runs, now = Date.now()) {
  const file = `${now}-${crypto.randomUUID().slice(0, 8)}`, body = await pack(new TextEncoder().encode(JSON.stringify(runs)));
  await bucket.put(archiveKey(board, file), body, { httpMetadata: { contentType: 'application/json', contentEncoding: 'gzip' } });
  return [file, { runs: runs.length, from: runs[0].startedAt || runs[0].createdAt, to: runs.at(-1).startedAt || runs.at(-1).createdAt }];
}

export async function readArchive(bucket, board, file) {
  const object = await bucket.get(archiveKey(board, file));
  if (!object) throw new Error(`A file of the board’s history is missing: ${file}`);
  return JSON.parse(new TextDecoder().decode(await unpack(new Uint8Array(await object.arrayBuffer()))));
}

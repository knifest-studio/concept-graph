import { NanoError } from './nano-banana.mjs';
import { runOutputId } from '../src/run-outputs.mjs';

// Going on with a generation after its room was stopped.
//
// Cloudflare stops rooms without asking. All of a site's stop at once for a release, for a changed setting, and when
// somebody starts or ends `wrangler tail` or opens the dashboard's live log ("Enabling `wrangler tail` or Cloudflare
// dashboard logs requires a software update", https://developers.cloudflare.com/durable-objects/platform/known-issues/,
// read 2026-12-22); one stops alone when it runs out of memory or its machine is restarted. In the five weeks before
// Dec 22 2026 that cut off 48 generations, all of them images, and somebody had to run each prompt again.
//
// So a room keeps what each run asks for and what its calls have given, and when it starts again it makes the calls that
// are missing. An answer under way when the room stopped is lost, and the provider may bill it all the same: its
// estimate stays in the month beside what the call costs when it is made again, as it would if a person ran the prompt
// again. 3D models, videos and motion capture take minutes and cost up to a few dollars a call, so they still end as
// interrupted.
export const restartable = request => !request.model3d && !request.video && !request.mocap;
// A run that takes the room down with it must not do so for ever, and nobody waits for a picture after an hour.
export const maxRestarts = 2, restartWithin = 60 * 60 * 1000;
// Tabs come back in a second or two with whatever the board had not saved; the calls wait for that.
export const restartDelay = 3000;
// While something generates the room has an alarm this close: after a stop it starts the room even if nobody opens it.
export const watchEvery = 30 * 1000;
export const interruptedError = 'Generation was interrupted. Run the prompt again.';
// How the stored run is written; a room of another version leaves it and ends the run as interrupted.
export const keptVersion = 1;

const layersPerCall = 6;

// What the calls have given so far, as the room stores it with the board: only those that are over, one way or another.
export const finishedCalls = results => Object.fromEntries(results.flatMap(({ finished, placed, usd, problem }, index) => finished ? [[index, { placed, usd, ...(problem ? { problem } : {}) }]] : []));
// A call that failed for a reason the board can name is over; one cut off in any other way may be made again.
export function endCall(result, reason) {
  if (reason && !(reason instanceof NanoError)) return;
  result.finished = true;
  if (reason) result.problem = { kind: reason.kind, message: reason.message, ...(reason.failure ? { failure: reason.failure } : {}) };
}
// The same as an outcome of Promise.allSettled; a call nobody has made yet is rejected without a reason.
export function callOutcome({ finished, problem }) {
  if (finished && !problem) return { status: 'fulfilled' };
  return { status: 'rejected', reason: problem && Object.assign(new NanoError(problem.kind, problem.message), problem.failure ? { failure: problem.failure } : {}) };
}

// What is left of a run. `kept` is the run as it was stored when it began, `tracked` what had become of its calls by the
// board's last save, and `outputIds` what the board shows of it now, which can be more: tabs bring back what was not
// saved. Returns the calls to make, in order; every call's result so far; what the lost ones may have cost, by call; and
// the next free output number.
export function restartPlan({ run: { id }, request, estimates }, { started = 0, results = {}, lost = {} } = {}, outputIds = []) {
  const prefix = runOutputId(id, ''), slots = outputIds.filter(value => value.startsWith(prefix)).map(value => Number(value.slice(prefix.length)));
  // Upscales, vectors and layers have output numbers of their own. The others take the next free one as they come, so all
  // that is known of an unrecorded output is that some call under way made it.
  const own = request.upscale || request.vectorize ? slot => slot : request.layers ? slot => Math.floor(slot / layersPerCall) : null;
  // How many outputs make a call complete. Nobody can tell for a call that finds as many as there are, or that works on
  // after placing one.
  const each = request.extract || request.layers || request.vectorize ? Infinity : request.imageControl ? request.count : 1;
  let unrecorded = slots.length - Object.values(results).reduce((sum, { placed }) => sum + placed, 0);
  const plan = { order: [], results: [], lost: { ...lost }, next: Math.max(-1, ...slots) + 1 };
  for (const [index, usd] of estimates.entries()) {
    if (results[index]) { plan.results.push({ ...results[index], finished: true }); continue; }
    const arrived = own ? slots.filter(slot => own(slot) === index).length : Math.max(0, Math.min(unrecorded, each));
    if (arrived) {
      if (!own) unrecorded -= arrived;
      // A description is an output too, but no image.
      plan.results.push({ placed: request.describe ? 0 : arrived, usd, finished: true, ...(arrived < each ? { problem: { kind: 'interrupted', message: interruptedError } } : {}) });
      continue;
    }
    if (index < started) plan.lost[index] = (plan.lost[index] || 0) + usd;
    plan.order.push(index); plan.results.push({ placed: 0, usd: 0 });
  }
  return plan;
}

// How to settle a run the room will not go on with: a finished call at what it gave, one never sent at nothing. A call
// that was sent and never heard of keeps its reservation, and with it its estimate, unless an earlier stop already lost
// one like it. `once`: however much a call placed, it counts as one image (Extract).
export function settledCalls({ reservations, estimates = [], sent, started = 0, results = {}, lost = {}, once = false }) {
  return reservations.flatMap((id, index) => {
    const result = results[index], before = lost[index] || 0;
    if (result) return [{ id, images: once ? Math.min(1, result.placed) : result.placed, usd: result.usd + before }];
    if (sent ? !sent.includes(index) : index >= started) return [{ id, images: 0, usd: before }];
    return before ? [{ id, images: 0, usd: (estimates[index] || 0) + before }] : [];
  });
}

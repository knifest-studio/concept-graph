import { DurableObject } from 'cloudflare:workers';
import { serverPlace } from './gpt-image.mjs';

// One provider call made by the site itself, with nobody's connection behind it.
//
// A room is one object that many people talk to, and the runtime sends an object's fetch() on the channels of its
// newest event, not of the one that began the work (getIncomingRequestForIoChannels in workerd's io-context.c++,
// https://github.com/cloudflare/workerd/pull/8700); a cursor moving in an open tab is such an event. Cloudflare then
// tells the called site the country of the person behind that event and a city in it that need not be the person's own
// (undocumented; measured from public probes on 2026-12-22). So whether OpenAI takes one person's call hangs on whose page
// last said something to the room, wherever that person really is.
//
// An alarm is an event with no person behind it, so here the call goes out from one. Cloudflare does not say what place
// it gives such a call. Others measured the United States, wherever the object ran, for 48 hours in a row
// (https://github.com/freecorps/brigade/blob/main/docs/spikes/s2-probe-placement.md), and a visitor's country again
// once several calls shared an object (https://github.com/ahmedkhaleel2004/gitdiagram/blob/main/cloudflare/us-relay.ts).
// So each call gets an object of its own, and nothing else is asked of it while the call waits to go out. The room's
// request stays open meanwhile, and the body and the answer pass through unread. All read 2026-12-22.
export class Relay extends DurableObject {
  // Asked before the call is handed over: nothing has been sent, so this may fail, or be repeated, at no cost. The alarm
  // clears up after a room that never comes back.
  async ready() { await this.ctx.storage.setAlarm(Date.now() + 60 * 1000); }

  async fetch(request) {
    const call = this.call = { request, stopper: new AbortController(), ...Promise.withResolvers() };
    await this.ctx.storage.setAlarm(Date.now());
    return call.promise;
  }

  async alarm() {
    const { call } = this;
    // Nothing is kept, so an alarm that runs again after a restart finds no call and cannot send one twice. Cleared
    // before sending, since a write that failed later would take the paid answer with it.
    await this.ctx.storage.deleteAll();
    if (!call || call.sent) return;
    call.sent = true;
    try {
      const { url, method, headers, body } = call.request, asked = serverPlace();
      // Only what the provider needs goes on: nothing that could say who asked or from where.
      const response = await fetch(url, { method, body, redirect: 'manual', signal: call.stopper.signal, headers: { 'Content-Type': headers.get('Content-Type'), Authorization: headers.get('Authorization') } });
      const answer = new Response(response.body, response), place = await asked;
      for (const [name, value] of Object.entries(place)) answer.headers.set(`x-relay-${name}`, value);
      call.resolve(answer);
      // For `wrangler tail`: the board keeps no word of a relay (boardFailure in board-room.mjs says why).
      console.log('Relay call:', response.status, place.colo, place.loc);
    } catch (cause) { call.reject(cause); }
  }

  // The room no longer waits: the run was cancelled, the call took too long, or the way to the relay broke.
  stop() { this.call?.stopper.abort(); }
}

// Waits for `promise` no longer than `signal` allows; a method of another object cannot be given a signal.
const within = (promise, signal) => new Promise((resolve, reject) => {
  const stop = () => reject(signal.reason);
  if (signal.aborted) stop(); else signal.addEventListener('abort', stop, { once: true });
  promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
});

// Sends one call through a relay of its own; `request` makes it, once there is a relay to take it. `place` is where
// Cloudflare placed the relay: the data centre and the country. Without an answer or an error the relay could not
// start, and nothing was sent.
export async function relayCall(relays, url, request, signal) {
  let id;
  try { id = relays.newUniqueId(); await within(relays.get(id).ready(), AbortSignal.any([signal, AbortSignal.timeout(10000)])); }
  catch { return {}; }
  // From here the call may have been sent. The runtime would repeat one that seems lost, and drop the repeat, paid or
  // not, ten seconds after the start (https://developers.cloudflare.com/durable-objects/best-practices/automatic-retries/).
  try {
    const response = await relays.get(id, { retry: { maxRetries: 0 } }).fetch(url, request());
    return { response, place: Object.fromEntries(['colo', 'loc'].map(name => [name, response.headers.get(`x-relay-${name}`)]).filter(([, value]) => value)) };
  } catch (cause) {
    // The relay does not learn by itself that the room gave up before the answer began; after that it does. By another
    // stub, since one that has failed goes on failing.
    relays.get(id).stop().catch(() => {});
    throw cause;
  }
}

// The site cannot say that it is down, so a second, tiny Worker asks it every minute and tells the owner in Telegram
// when it stops working and when it is back. One failed look is not an outage: the owner is told after two in a row,
// reminded while it lasts, and told of the recovery after two good looks.
export const failsToTell = 2, goodToTell = 2, remind = 30 * 60 * 1000, patience = 10 * 1000;

// What a visitor needs: the page itself, and the API behind it (the Worker and its Directory, see /api/health).
const looks = [{ path: '/', page: true }, { path: '/api/health' }];
const minutes = ms => Math.max(1, Math.round(ms / 60000));

async function look(site, { path, page }, fetcher) {
  let response;
  try {
    response = await (fetcher || fetch)(new URL(path, site).href, { redirect: 'manual', signal: AbortSignal.timeout(patience), headers: { 'User-Agent': 'concept-graph-watch' } });
  } catch (cause) {
    return `GET ${path} → ${cause?.name === 'TimeoutError' ? `no answer in ${patience / 1000} s` : `${cause?.name || 'Error'}: ${cause?.message || cause}`}`.slice(0, 300);
  }
  if (page) {
    const fits = response.status === 200 && (response.headers.get('content-type') || '').includes('text/html');
    await response.body?.cancel().catch(() => {});
    return fits ? null : `GET ${path} → ${response.status}${response.status === 200 ? ' (not a page)' : ''}`;
  }
  const answer = await response.json().catch(() => null);
  if (response.status === 200 && answer?.ok === true) return null;
  return `GET ${path} → ${response.status}${typeof answer?.part === 'string' ? ` (${answer.part.slice(0, 40)})` : response.status === 200 ? ' (not the health answer)' : ''}`;
}

// One look at the site as a visitor meets it, at its public address. Null when it works, else what failed.
export async function probe(site, fetcher) {
  for (const item of looks) {
    const failed = await look(site, item, fetcher);
    if (failed) return failed;
  }
  return null;
}

export const fresh = () => ({ seen: false, fails: 0, good: 0, downSince: null, backAt: null, toldAt: null, reason: '', hello: false });

export class SiteWatch {
  // `send` resolves to true once Telegram took the message; `state` is what the previous run left.
  constructor({ site, send, fetcher, state } = {}) {
    this.site = site; this.send = send; this.fetcher = fetcher;
    this.state = { ...fresh(), ...state };
  }

  async tell(text) {
    try { return await this.send(text) === true; }
    catch (cause) { console.error('Could not tell the owner:', cause?.message || cause); return false; }
  }

  // A message that did not get through is tried again on the next run: nothing is marked as told until it was. A site
  // this watcher has never seen working is a wrong address, not an outage, so nobody is woken for it.
  async check(now = Date.now()) {
    const state = this.state, failed = await probe(this.site, this.fetcher);
    if (failed) {
      state.good = 0; state.fails += 1; state.reason = failed;
      state.downSince ??= now;
      const due = state.seen && (state.toldAt == null ? state.fails >= failsToTell : now - state.toldAt >= remind);
      const lasting = state.toldAt == null ? '' : ` вже ${minutes(now - state.downSince)} хв`;
      if (due && await this.tell(`⛔ Concept Graph · сайт не працює${lasting}\n${failed}`)) state.toldAt = now;
      return state;
    }
    if (!state.good) state.backAt = now;
    state.seen = true; state.fails = 0; state.good = Math.min(state.good + 1, goodToTell);
    if (state.toldAt == null) { state.downSince = null; state.reason = ''; }
    else if (state.good >= goodToTell && await this.tell(`✅ Concept Graph · сайт знову працює\nне працював ${minutes(state.backAt - state.downSince)} хв`)) {
      state.toldAt = null; state.downSince = null; state.reason = '';
    }
    if (!state.hello && state.toldAt == null) state.hello = await this.tell('✅ Concept Graph · перевірку доступності сайту підключено');
    return state;
  }
}

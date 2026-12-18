import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SiteWatch, probe, remind, patience } from '../cloud/watch/site-watch.mjs';

const site = 'https://site.example', minute = 60 * 1000;
const page = () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html; charset=utf-8' } });
const healthy = url => url.endsWith('/api/health') ? Response.json({ ok: true }) : page();
const broken = url => url.endsWith('/api/health') ? Response.json({ ok: false, part: 'directory' }, { status: 503 }) : page();

// A watcher that keeps its state between runs, as the Worker's object does, with a site that can be switched.
function stand({ answers = healthy, delivered = true } = {}) {
  const sent = [], stand = { answers, delivered, sent, state: undefined, asked: [] };
  stand.run = async now => {
    const watch = new SiteWatch({ site, state: stand.state, fetcher: async url => { stand.asked.push(url); return stand.answers(url); }, send: async text => { if (stand.delivered) sent.push(text); return stand.delivered; } });
    stand.state = JSON.parse(JSON.stringify(await watch.check(now)));
    return stand.state;
  };
  return stand;
}

test('a look asks for the page and the health answer at the public address, and names what failed', async () => {
  const asked = [];
  assert.equal(await probe(site, async (url, options) => { asked.push([url, options.redirect, options.signal instanceof AbortSignal]); return healthy(url); }), null);
  assert.deepEqual(asked, [[`${site}/`, 'manual', true], [`${site}/api/health`, 'manual', true]]);
  assert.equal(await probe(site, async url => broken(url)), 'GET /api/health → 503 (directory)');
  assert.equal(await probe(site, async () => new Response('gone', { status: 404 })), 'GET / → 404');
  assert.equal(await probe(site, async () => Response.json({})), 'GET / → 200 (not a page)');
  assert.equal(await probe(site, async url => url.endsWith('/api/health') ? new Response('<html>', { headers: { 'content-type': 'text/html' } }) : page()), 'GET /api/health → 200 (not the health answer)');
  assert.equal(await probe(site, async () => { throw new DOMException('The operation timed out.', 'TimeoutError'); }), `GET / → no answer in ${patience / 1000} s`);
  assert.equal(await probe(site, async () => { throw new TypeError('Network connection lost.'); }), 'GET / → TypeError: Network connection lost.');
});

test('a working site gets one message that the check is on, then silence', async () => {
  const watch = stand();
  for (let run = 0; run < 5; run++) await watch.run(run * minute);
  assert.deepEqual(watch.sent, ['✅ Concept Graph · перевірку доступності сайту підключено']);
  assert.equal(watch.state.hello, true);
});

test('the owner is told after two failed looks in a row, reminded while it lasts, and told when the site is back', async () => {
  const watch = stand();
  await watch.run(0);
  watch.sent.length = 0;
  watch.answers = broken;
  await watch.run(1 * minute);
  assert.deepEqual(watch.sent, [], 'one failed look is not an outage');
  await watch.run(2 * minute);
  assert.deepEqual(watch.sent, ['⛔ Concept Graph · сайт не працює\nGET /api/health → 503 (directory)']);
  for (let run = 3; run < 31; run++) await watch.run(run * minute);
  assert.equal(watch.sent.length, 1, 'no repeats within the reminder period');
  await watch.run(2 * minute + remind);
  assert.deepEqual(watch.sent.slice(1), ['⛔ Concept Graph · сайт не працює вже 31 хв\nGET /api/health → 503 (directory)']);
  watch.answers = healthy;
  await watch.run(40 * minute);
  assert.equal(watch.sent.length, 2, 'one good look is not a recovery');
  await watch.run(41 * minute);
  assert.deepEqual(watch.sent.slice(2), ['✅ Concept Graph · сайт знову працює\nне працював 39 хв']);
  await watch.run(42 * minute);
  assert.equal(watch.sent.length, 3);
  assert.deepEqual({ fails: watch.state.fails, downSince: watch.state.downSince, toldAt: watch.state.toldAt, reason: watch.state.reason }, { fails: 0, downSince: null, toldAt: null, reason: '' });
});

test('a single failed look between good ones tells nobody', async () => {
  const watch = stand();
  await watch.run(0);
  watch.answers = broken; await watch.run(1 * minute);
  watch.answers = healthy; await watch.run(2 * minute);
  watch.answers = broken; await watch.run(3 * minute);
  watch.answers = healthy; await watch.run(4 * minute);
  assert.equal(watch.sent.length, 1, 'only the first message that the check is on');
  assert.equal(watch.state.downSince, null);
});

test('a message Telegram did not take is sent on the next run, for the outage and for the recovery', async () => {
  const watch = stand({ delivered: false });
  await watch.run(0);
  watch.answers = broken;
  await watch.run(1 * minute); await watch.run(2 * minute);
  assert.equal(watch.state.toldAt, null);
  watch.delivered = true;
  await watch.run(3 * minute);
  assert.deepEqual(watch.sent, ['⛔ Concept Graph · сайт не працює\nGET /api/health → 503 (directory)']);
  watch.answers = healthy; watch.delivered = false;
  await watch.run(4 * minute); await watch.run(5 * minute);
  assert.equal(watch.sent.length, 1);
  watch.delivered = true;
  await watch.run(6 * minute);
  assert.deepEqual(watch.sent.slice(1), ['✅ Concept Graph · сайт знову працює\nне працював 3 хв', '✅ Concept Graph · перевірку доступності сайту підключено']);
});

test('a site the watcher has never seen working is a wrong address, not an outage: nobody is told until it answers once', async () => {
  const watch = stand({ answers: () => new Response('no such site', { status: 404 }) });
  for (let run = 0; run < 40; run++) await watch.run(run * minute);
  assert.deepEqual(watch.sent, []);
  assert.equal(watch.state.seen, false);
  watch.answers = healthy;
  await watch.run(40 * minute);
  assert.deepEqual(watch.sent, ['✅ Concept Graph · перевірку доступності сайту підключено']);
  watch.answers = broken;
  await watch.run(41 * minute); await watch.run(42 * minute);
  assert.equal(watch.sent.at(-1), '⛔ Concept Graph · сайт не працює\nGET /api/health → 503 (directory)');
});

test('a sender that throws, as when the site Worker cannot be called at all, does not stop the check', async () => {
  const watch = new SiteWatch({ site, state: { seen: true }, fetcher: async url => broken(url), send: async () => { throw new Error('The site Worker is gone.'); } });
  await watch.check(0);
  const state = await watch.check(minute);
  assert.equal(state.fails, 2);
  assert.equal(state.toldAt, null);
});

test('the watcher is a Worker of its own: every minute, no public address, the site reached at its public address', () => {
  const config = JSON.parse(readFileSync(new URL('../cloud/watch/wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  const siteConfig = JSON.parse(readFileSync(new URL('../cloud/wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  assert.deepEqual(config.triggers.crons, ['* * * * *']);
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, false);
  assert.ok(config.compatibility_flags.includes('global_fetch_strictly_public'));
  assert.deepEqual(config.services, [{ binding: 'SITE_ALERTS', service: siteConfig.name, entrypoint: 'Alerts' }]);
  assert.match(config.vars.SITE_URL, /^https:\/\//);
  assert.match(readFileSync(new URL('../cloud/worker.mjs', import.meta.url), 'utf8'), /export class Alerts extends WorkerEntrypoint/);
});

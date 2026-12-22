import test from 'node:test';
import assert from 'node:assert/strict';
import { alertQuiet, alertText, budgetQuiet, problemLevel, ProblemAlerts, telegramSender } from '../cloud/alerts.mjs';
import { startChat, waitForStart } from '../scripts/telegram-alerts.mjs';

const minute = 60000;
const failure = (extra = {}) => ({ source: 'generation', kind: 'upstream', name: 'gpt-image-2.5-flare', error: 'GPT Image returned more than the board can hold (over 2 MB). Try a smaller size.',
  facts: { answer: 'envelope', key: 'encrypted_edit_state', held: 2521779 }, board: '12345678-0000-4000-8000-000000000000', run: '87654321-0000-4000-8000-000000000000', person: 'Lead', ...extra });
function alerts(ok = () => true) { const sent = []; return { sent, alerts: new ProblemAlerts({ send: async text => { if (!ok(sent.length)) return false; sent.push(text); return true; } }) }; }

test('a person’s own prompt or references are not the site’s problem; an empty answer counts only in a run', () => {
  assert.deepEqual(['bad_request', 'refused'].map(problemLevel), [null, null]);
  assert.deepEqual(['no_image', 'no_text'].map(problemLevel), ['soft', 'soft']);
  assert.deepEqual(['key', 'billing', 'config', 'budget'].map(problemLevel), ['urgent', 'urgent', 'urgent', 'urgent']);
  assert.deepEqual(['upstream', 'busy', 'timeout', 'region', 'interrupted', 'error', undefined].map(problemLevel), Array(7).fill('site'));
});

test('the first failure of a kind reaches the owner at once, with what failed and nothing about the board', async () => {
  const { sent, alerts: gathered } = alerts();
  assert.equal(await gathered.report(failure(), 1000), true);
  assert.equal(sent[0], ['🔴 gpt-image-2.5-flare · невдала генерація', 'GPT Image returned more than the board can hold (over 2 MB). Try a smaller size.',
    'answer: envelope · key: encrypted_edit_state · held: 2521779', 'id: 12345678/87654321'].join('\n'));
  assert.doesNotMatch(sent[0], /Lead/);
  assert.equal(await gathered.report(failure({ kind: 'refused', error: 'GPT Image declined this prompt.' }), 2000), false);
  assert.equal(await new ProblemAlerts().report(failure(), 1000), false);
  assert.equal(sent.length, 1);
});

test('repeats wait for one summary: how many more, for how many people and boards', async () => {
  const { sent, alerts: gathered } = alerts();
  await gathered.report(failure(), 0);
  // Other numbers in the text are the same problem.
  await gathered.report(failure({ error: 'GPT Image returned more than the board can hold (over 5 MB). Try a smaller size.', person: 'Olena', board: 'aaaaaaaa-0000-0000-0000-000000000000' }), 2 * minute);
  await gathered.report(failure({ person: 'Olena' }), 3 * minute);
  assert.equal(sent.length, 1);
  assert.equal(gathered.next(3 * minute), alertQuiet);
  await gathered.flush(alertQuiet - 1); assert.equal(sent.length, 1);
  await gathered.flush(alertQuiet);
  assert.equal(sent[1].split('\n')[0], '🔴 gpt-image-2.5-flare · та сама помилка ще 2× за 30 хв (людей: 1, дошок: 2)');
  assert.equal(gathered.next(alertQuiet), undefined);
  // After a quiet period with nothing more, the next one is news again.
  await gathered.report(failure(), 3 * alertQuiet);
  assert.equal(sent[2].split('\n')[0], '🔴 gpt-image-2.5-flare · невдала генерація');
  // Another problem is not held back by this one.
  await gathered.report(failure({ name: 'gemini-nano-banana-3', error: 'Nano Banana is busy right now. Try again in a minute.', kind: 'busy', facts: undefined }), 3 * alertQuiet + 1);
  assert.equal(sent[3], '🔴 gemini-nano-banana-3 · невдала генерація\nNano Banana is busy right now. Try again in a minute.\nid: 12345678/87654321');
});

test('an answer without an image alerts only when three pile up within a quarter of an hour', async () => {
  const { sent, alerts: gathered } = alerts(), empty = at => gathered.report(failure({ kind: 'no_image', error: 'Nano Banana returned no image.', facts: undefined }), at);
  await empty(0); await empty(20 * minute); await empty(30 * minute);
  assert.equal(sent.length, 0); assert.equal(gathered.next(30 * minute), undefined);
  await empty(33 * minute);
  assert.equal(sent[0].split('\n')[0], '🔴 gpt-image-2.5-flare · невдала генерація 3× за 13 хв (людей: 1, дошок: 1)');
});

test('a warning and a notice are told at once, each with its own mark, and are not counted as failures', async () => {
  const { sent, alerts: gathered } = alerts();
  await gathered.report({ source: 'warning', kind: 'board_size', name: 'Пам’ять дошки', error: 'A board takes about 80 MiB of the 128 MiB a room has.', facts: { nodes: 4935, records: 238690, storedMiB: 11 }, board: '12345678-0000-4000-8000-000000000000' }, 0);
  await gathered.report({ source: 'notice', kind: 'board_compacted', name: 'Пам’ять дошки', error: 'A board’s document was rebuilt without its edit history: about 85 → 51 MiB in memory.', facts: { records: '238690 → 82260', epoch: 1 }, board: '12345678-0000-4000-8000-000000000000' }, 1);
  assert.deepEqual(sent, [
    '🟡 Пам’ять дошки · попередження\nA board takes about 80 MiB of the 128 MiB a room has.\nnodes: 4935 · records: 238690 · storedMiB: 11\nid: 12345678',
    '🟢 Пам’ять дошки · зроблено\nA board’s document was rebuilt without its edit history: about 85 → 51 MiB in memory.\nrecords: 238690 → 82260 · epoch: 1\nid: 12345678']);
  // Another board's warning within the quiet period waits for the summary, like any repeat.
  await gathered.report({ source: 'warning', kind: 'board_size', name: 'Пам’ять дошки', error: 'A board takes about 66 MiB of the 128 MiB a room has.', board: 'a51976fc-0000-4000-8000-000000000000' }, 2);
  assert.equal(sent.length, 2); assert.equal(gathered.next(2), alertQuiet);
  await gathered.flush(alertQuiet);
  assert.equal(sent[2].split('\n')[0], '🟡 Пам’ять дошки · те саме ще 1× за 30 хв');
});

test('a spent budget and a refused key are urgent; the budget is repeated at most every six hours', async () => {
  const { sent, alerts: gathered } = alerts(), budget = { source: 'budget', kind: 'budget', name: 'Бюджет команди', error: 'Team budget for this month is used up ($600).' };
  await gathered.report(budget, 0); await gathered.report(budget, alertQuiet + 1);
  assert.deepEqual(sent, ['⛔ Бюджет команди · генерації зупинено\nTeam budget for this month is used up ($600).']);
  assert.equal(gathered.next(alertQuiet + 1), budgetQuiet);
  await gathered.report(failure({ kind: 'key', error: 'The site’s OpenAI key was refused. Ask the site owner.', facts: undefined }), 5);
  assert.match(sent[1], /^⛔ gpt-image-2\.5-flare · невдала генерація\nThe site’s OpenAI key was refused/);
});

test('an account that ran out comes with the page to top it up, and with the monthly limit that stops automatic top-ups', async () => {
  const { nanoError } = await import('../cloud/nano-banana.mjs'), { gptImageError } = await import('../cloud/gpt-image.mjs');
  const lines = async ({ kind, message }) => { const { sent, alerts: gathered } = alerts(); await gathered.report(failure({ kind, error: message, facts: { status: 402 } }), 0); return sent[0].split('\n').slice(2); };
  const limit = 'Якщо автопоповнення увімкнене, підніміть його місячний ліміт.', rest = ['status: 402', 'id: 12345678/87654321'];
  assert.deepEqual(await lines(nanoError(402, 'payment_required')), ['Поповнити: https://aistudio.google.com/billing', limit, ...rest]);
  assert.deepEqual(await lines(gptImageError(429, 'insufficient_quota')), ['Поповнити: https://platform.openai.com/account/billing', limit, ...rest]);
  assert.deepEqual(await lines({ kind: 'billing', message: 'The site’s fal.ai account is out of credit.' }), ['Поповнити: https://fal.ai/dashboard/billing', ...rest]);
  // A refused key is another matter.
  assert.deepEqual(await lines(nanoError(401)), rest);
});

test('a message Telegram did not take is sent again a minute later, then given up after five tries', async () => {
  const { sent, alerts: gathered } = alerts(count => count > 0 || gathered.tries++ >= 2);
  gathered.tries = 0;
  assert.equal(await gathered.report(failure(), 0), false);
  assert.equal(gathered.next(0), minute);
  await gathered.report(failure(), 30000); await gathered.flush(minute); assert.equal(sent.length, 0);
  await gathered.flush(2 * minute);
  assert.equal(sent[0].split('\n')[0], '🔴 gpt-image-2.5-flare · невдала генерація 2× за 2 хв (людей: 1, дошок: 1)');
  const lost = alerts(() => false);
  await lost.alerts.report(failure(), 0);
  for (let at = minute; at <= 6 * minute; at += minute) await lost.alerts.flush(at);
  assert.equal(lost.alerts.next(7 * minute), undefined);
});

test('failures that arrive while a message is on its way do not each send their own', async () => {
  const sent = [], release = [];
  const gathered = new ProblemAlerts({ send: text => new Promise(resolve => { sent.push(text); release.push(resolve); }) });
  const first = gathered.report(failure(), 1000), second = gathered.report(failure(), 1001), third = gathered.report(failure({ person: 'Olena' }), 1002);
  assert.equal(await second, false); assert.equal(await third, false); assert.equal(sent.length, 1);
  release[0](true); assert.equal(await first, true);
  assert.equal(gathered.next(2000), 1000 + alertQuiet);
  const summary = gathered.flush(1000 + alertQuiet); release[1](true); await summary;
  assert.equal(sent[1].split('\n')[0], '🔴 gpt-image-2.5-flare · та сама помилка ще 2× за 30 хв (людей: 2, дошок: 1)');
});

test('alert text stays inside one Telegram message and shows only simple facts', () => {
  const entry = { level: 'site', count: 1, people: new Set(), boards: new Set(), first: 0, sample: { source: 'site', name: 'POST /api/boards/:id/nano', error: 'x'.repeat(5000), facts: { status: 500, nested: { secret: 1 }, json: false } } };
  const text = alertText(entry, 0);
  assert.equal(text.length, 4096); assert.match(text, /^🔴 POST \/api\/boards\/:id\/nano · помилка сайту\n/);
  assert.equal(alertText({ ...entry, sample: { ...entry.sample, error: 'TypeError: boom' } }, 0).split('\n')[2], 'status: 500 · json: false');
});

test('the sender posts JSON to the bot’s sendMessage and reports whether Telegram took it', async () => {
  assert.equal(telegramSender({}), null); assert.equal(telegramSender({ TELEGRAM_BOT_TOKEN: '1:a' }), null);
  const calls = [], env = { TELEGRAM_BOT_TOKEN: '123:abc', TELEGRAM_CHAT_ID: '77', TELEGRAM_API: 'http://127.0.0.1:8793/' };
  const send = telegramSender(env, async (url, init) => { calls.push({ url, body: JSON.parse(init.body), type: init.headers['Content-Type'], method: init.method }); return Response.json({ ok: true, result: {} }); });
  assert.equal(await send('hello'), true);
  assert.deepEqual(calls, [{ url: 'http://127.0.0.1:8793/bot123:abc/sendMessage', body: { chat_id: '77', text: 'hello', link_preview_options: { is_disabled: true } }, type: 'application/json', method: 'POST' }]);
  // The token goes only to Telegram or a stand-in on this machine.
  for (const api of [undefined, 'https://elsewhere.example', 'not a url']) assert.equal(await telegramSender({ ...env, TELEGRAM_API: api }, async url => { calls.push(url); return Response.json({ ok: true }); })('x'), true);
  assert.deepEqual(calls.slice(1), Array(3).fill('https://api.telegram.org/bot123:abc/sendMessage'));
  const error = console.error, logged = []; console.error = (...args) => logged.push(args.join(' '));
  try {
    assert.equal(await telegramSender(env, async () => Response.json({ ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }, { status: 403 }))('x'), false);
    assert.equal(await telegramSender(env, async () => { throw new TypeError('offline 123:abc'); })('x'), false);
  } finally { console.error = error; }
  assert.equal(logged.length, 2); assert.doesNotMatch(logged.join('\n'), /123:abc/);
});

test('setup takes the chat only from a private "/start <code>" and marks the updates read', async () => {
  const updates = [{ update_id: 4, message: { text: '/start other', chat: { id: 1, type: 'private' } } }, { update_id: 5, message: { text: '/start code1', chat: { id: -9, type: 'group' } } },
    { update_id: 6, message: { text: ' /start code1 ', chat: { id: 42, type: 'private' } } }];
  assert.equal(startChat(updates, 'code1'), 42); assert.equal(startChat(updates.slice(0, 2), 'code1'), undefined); assert.equal(startChat([{ update_id: 1 }], 'code1'), undefined);
  const calls = [];
  const fetcher = async (url, init) => { const body = JSON.parse(init.body); calls.push([url.split('/').at(-1), body.offset]); return Response.json({ ok: true, result: calls.length === 1 ? updates.slice(0, 1) : calls.length === 2 ? updates.slice(1) : [] }); };
  assert.equal(await waitForStart('123:abc', 'code1', { fetcher, wait: 0 }), 42);
  assert.deepEqual(calls, [['getUpdates', 0], ['getUpdates', 5], ['getUpdates', 7]]);
  await assert.rejects(waitForStart('123:abc', 'code1', { fetcher: async () => Response.json({ ok: false, description: 'Conflict: a webhook is active' }, { status: 409 }) }), /Telegram refused getUpdates: Conflict/);
});

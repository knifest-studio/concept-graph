// Telling the site owner about problems before teammates do. Dec 18 2026: GPT Image runs failed for four hours and the
// owner heard of it from people. The Directory gathers problems from every board and from the Worker, and writes to the
// owner's Telegram bot: the first of a kind at once, its repeats as one summary per quiet period.
// Messages carry no board names, people's names or prompt text: only what failed, how often and for how many.

export const alertQuiet = 30 * 60 * 1000, budgetQuiet = 6 * 60 * 60 * 1000;
const burst = 3, burstWindow = 15 * 60 * 1000, retryAfter = 60 * 1000, maxRetries = 5, forgetAfter = 24 * 60 * 60 * 1000, maxProblems = 200;
const telegramApi = 'https://api.telegram.org', maxText = 4096;

// A failed generation is the site's problem unless the person's own prompt or references caused it. A model that
// answers without an image usually dislikes the prompt, so only a run of those counts.
const personal = new Set(['bad_request', 'refused']), soft = new Set(['no_image', 'no_text']), urgent = new Set(['key', 'billing', 'config', 'budget']);
export const problemLevel = kind => personal.has(kind) ? null : soft.has(kind) ? 'soft' : urgent.has(kind) ? 'urgent' : 'site';

const words = { generation: 'невдала генерація', site: 'помилка сайту', budget: 'генерації зупинено', warning: 'попередження', notice: 'зроблено' };
// Not everything the owner hears is a failure: a warning comes while there is still time, a notice after the site helped itself.
const icons = { warning: '🟡', notice: '🟢' };
const text = (value, length) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, length) : '';
const minutes = ms => Math.max(1, Math.round(ms / 60000));
const short = id => text(id, 8);
// The same problem with other numbers in its text ("over 2 MB", "over 5 MB") is one problem.
const problemKey = ({ source, name, kind, error }) => [source, name, kind, error.replace(/\d+/g, '#').slice(0, 160)].join('|');

function facts(value) {
  if (!value || typeof value !== 'object') return '';
  return Object.entries(value).filter(([, item]) => ['string', 'number', 'boolean'].includes(typeof item)).map(([key, item]) => `${key}: ${item}`).join(' · ').slice(0, 300);
}

// Where the owner tops up an account that ran out, by what the error calls it. Google's and OpenAI's automatic top-ups
// have a monthly limit of their own and stop at it until the next month, so a balance can run out with them switched
// on: Gemini's did on Dec 22 2026 (https://aistudio.google.com/docs/billing#auto-reload and
// https://help.openai.com/en/articles/8264644-setting-up-and-managing-prepaid-api-billing, read that day).
const limited = '\nЯкщо автопоповнення увімкнене, підніміть його місячний ліміт.';
const topUps = [['Gemini account', `https://aistudio.google.com/billing${limited}`], ['OpenAI account', `https://platform.openai.com/account/billing${limited}`], ['fal.ai account', 'https://fal.ai/dashboard/billing']];
const topUp = ({ kind, error }) => { const page = kind === 'billing' && topUps.find(([account]) => error.includes(account))?.[1]; return page ? `Поповнити: ${page}` : ''; };

// What the owner reads. A first message describes the problem; a later one says how much more of it there was.
export function alertText(entry, now) {
  const { sample, count, people, boards, sentAt, first } = entry, icon = icons[sample.source] || (entry.level === 'urgent' ? '⛔' : '🔴');
  const head = sentAt != null ? `${icons[sample.source] ? 'те саме' : 'та сама помилка'} ще ${count}× за ${minutes(now - sentAt)} хв` : count > 1 ? `${words[sample.source]} ${count}× за ${minutes(now - first)} хв` : words[sample.source];
  const scope = count > 1 && (people.size || boards.size) ? ` (людей: ${people.size}, дошок: ${boards.size})` : '';
  const id = sample.board ? `id: ${short(sample.board)}${sample.run ? `/${short(sample.run)}` : ''}` : '';
  return [`${icon} ${sample.name} · ${head}${scope}`, sample.error, topUp(sample), facts(sample.facts), id].filter(Boolean).join('\n').slice(0, maxText);
}

// The token only goes to Telegram or an explicit loopback fake (scripts/fake-telegram.mjs, tests).
function apiBase(value) {
  try { const url = new URL(value); if (['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return url.origin; } catch {}
  return telegramApi;
}

// Sends one message to the owner's chat; resolves to whether Telegram took it. Without both secrets nothing is sent.
export function telegramSender(env = {}, fetcher) {
  const token = env.TELEGRAM_BOT_TOKEN, chat = env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return null;
  return async message => {
    try {
      const response = await (fetcher || fetch)(`${apiBase(env.TELEGRAM_API)}/bot${token}/sendMessage`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text: message, link_preview_options: { is_disabled: true } }), signal: AbortSignal.timeout(10000) });
      const body = await response.json().catch(() => null);
      // The token is part of the address, so only Telegram's own words are logged.
      if (!body?.ok) console.error('Telegram did not take an alert:', response.status, text(body?.description, 200));
      return !!body?.ok;
    } catch (cause) { console.error('Could not reach Telegram:', cause?.name); return false; }
  };
}

// Gathers problems and decides when the owner hears of each. `send` resolves to whether the message went out.
export class ProblemAlerts {
  constructor({ send } = {}) { this.send = send; this.problems = new Map(); }

  async report(problem, now = Date.now()) {
    const level = problemLevel(problem?.kind);
    if (!this.send || !level) return false;
    const sample = { source: words[problem.source] ? problem.source : 'site', kind: text(problem.kind, 40), name: text(problem.name, 80) || 'Concept Graph', error: text(problem.error, 500) || 'Unknown error',
      facts: problem.facts, board: text(problem.board, 36), run: text(problem.run, 36) };
    const key = problemKey(sample);
    if (!this.problems.has(key) && this.problems.size >= maxProblems) this.problems.delete(this.problems.keys().next().value);
    const entry = this.problems.get(key) || { level, quiet: sample.kind === 'budget' ? budgetQuiet : alertQuiet, first: now, count: 0, people: new Set(), boards: new Set(), times: [], retries: 0 };
    this.problems.set(key, entry);
    // After a quiet period with nothing more to say, the next one is news again, not "the same error once more".
    if (entry.sentAt != null && !entry.count && now - entry.sentAt >= entry.quiet) entry.sentAt = undefined;
    if (!entry.count) entry.first = now;
    entry.count++; entry.sample = sample; entry.last = now;
    if (problem.person) entry.people.add(String(problem.person));
    if (sample.board) entry.boards.add(sample.board);
    entry.times = [...entry.times.filter(time => now - time < burstWindow), now];
    // A soft problem that has not piled up yet counts only its recent ones.
    if (level === 'soft' && entry.sentAt == null && entry.retryAt == null) Object.assign(entry, { count: entry.times.length, first: entry.times[0] });
    return this.due(entry, now) ? this.deliver(entry, now) : false;
  }

  due(entry, now) {
    if (!entry.count || entry.sending) return false;
    if (entry.retryAt != null) return entry.retryAt <= now;
    if (entry.sentAt != null) return now - entry.sentAt >= entry.quiet;
    return entry.level !== 'soft' || entry.times.filter(time => now - time < burstWindow).length >= burst;
  }

  async deliver(entry, now) {
    // Several variants of one run fail at the same moment: what arrives while this message is on its way waits for the summary.
    const told = entry.count;
    let sent = false;
    entry.sending = true;
    try { sent = await this.send(alertText(entry, now)); } finally { entry.sending = false; }
    if (sent) Object.assign(entry, { sentAt: now, count: entry.count - told, retries: 0, retryAt: undefined }, entry.count === told ? { people: new Set(), boards: new Set() } : {});
    else if (++entry.retries > maxRetries) Object.assign(entry, { count: 0, retries: 0, retryAt: undefined });
    else entry.retryAt = now + retryAfter;
    return sent;
  }

  // The summaries whose quiet period has passed, and the messages Telegram did not take.
  async flush(now = Date.now()) {
    for (const [key, entry] of this.problems) {
      if (this.due(entry, now)) await this.deliver(entry, now);
      else if (now - entry.last > forgetAfter) this.problems.delete(key);
    }
  }

  // When flush next has something to send, for the caller's alarm.
  next(now = Date.now()) {
    let next;
    for (const entry of this.problems.values()) {
      if (!entry.count || (entry.sentAt == null && entry.retryAt == null)) continue;
      const at = Math.max(now + 1000, entry.retryAt ?? entry.sentAt + entry.quiet);
      if (next === undefined || at < next) next = at;
    }
    return next;
  }
}

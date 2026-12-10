// The Spending window's chart: the month day by day, split by what was made or by whose key paid for it.
// Series are in a fixed order, so a colour always means the same thing however the view is filtered.
export const spendingGroups = Object.freeze({
  kind: Object.freeze(['nano', 'gpt', 'describe', 'upscale', 'model3d', 'video', 'extract', 'vectorize', 'pose', 'controlnet', 'mocap', 'edit3d', 'retexture', 'rig', 'animate', 'uvunwrap', 'print3d', 'relief', 'convert3d', 'earlier']),
  provider: Object.freeze(['google', 'openai', 'fal', 'tripo', 'meshy', 'aimocap', 'unknown']),
});

// The series a month spent anything on, most spent first (legend, stacks and table alike); the lump from before the site
// recorded what or whose key it was goes last, whatever it cost. Colors follow the key, so they stay put.
const unsplit = new Set(['earlier', 'unknown']);
export function spendingSeries(group, totals) {
  return (spendingGroups[group] || spendingGroups.kind).filter(key => totals[key] > 0)
    .sort((a, b) => unsplit.has(a) - unsplit.has(b) || totals[b] - totals[a]);
}

// Every day of a month (UTC), with what was spent and how it splits; `email` keeps one person's spending only.
// Rows are the spending API's `daily`: { day, email, kind, provider, usd }.
export function spendingDays(rows, { month, group = 'kind', email = '' }) {
  const keys = spendingGroups[group] || spendingGroups.kind, field = keys === spendingGroups.provider ? 'provider' : 'kind';
  const [year, number] = String(month).split('-').map(Number);
  const length = year && number ? new Date(Date.UTC(year, number, 0)).getUTCDate() : 0;
  const days = Array.from({ length }, (_, index) => ({ day: `${month}-${String(index + 1).padStart(2, '0')}`, usd: 0, parts: {} }));
  for (const row of rows || []) {
    if ((email && row.email !== email) || !String(row.day).startsWith(`${month}-`)) continue;
    const entry = days[Number(row.day.slice(8)) - 1], usd = Number(row.usd) || 0;
    if (!entry || !usd) continue;
    const key = keys.includes(row[field]) ? row[field] : keys.at(-1);
    entry.parts[key] = (entry.parts[key] || 0) + usd;
    entry.usd += usd;
  }
  return days;
}

// Who spent what on one day, most first, from the spending API's `daily` rows: each person's money and what they made,
// split by kind like the month's list (a kind's rows on different keys add up).
export function dayPeople(rows, day) {
  const people = new Map();
  for (const row of rows || []) {
    if (row.day !== day) continue;
    const entry = people.get(row.email) || { email: row.email, usd: 0, kinds: new Map() }, kind = row.kind || 'earlier';
    const item = entry.kinds.get(kind) || { kind, made: 0, outputs: 0, usd: 0 };
    item.made += Number(row.made) || 0; item.outputs += Number(row.outputs) || 0; item.usd += Number(row.usd) || 0;
    entry.kinds.set(kind, item); entry.usd += Number(row.usd) || 0;
    people.set(row.email, entry);
  }
  return [...people.values()].map(entry => ({ ...entry, kinds: [...entry.kinds.values()].filter(item => item.usd > 0 || item.outputs > 0).sort((a, b) => b.usd - a.usd) }))
    .filter(entry => entry.usd > 0 || entry.kinds.length).sort((a, b) => b.usd - a.usd || a.email.localeCompare(b.email));
}

// The days that count towards the average: those that spent at least `threshold` (and anything at all), so weekends and
// quiet days do not pull the typical working day down. `elapsed` is how many of the month's days have begun.
export function activeDayStats(days, threshold, today) {
  const limit = Math.max(0, Number(threshold) || 0), elapsed = days.filter(day => !today || day.day <= today);
  const active = elapsed.filter(day => day.usd > 0 && day.usd >= limit), total = active.reduce((sum, day) => sum + day.usd, 0);
  const busiest = elapsed.reduce((best, day) => day.usd > (best?.usd || 0) ? day : best, null);
  return { average: active.length ? total / active.length : 0, activeDays: active.length, elapsedDays: elapsed.length, busiest,
    total: elapsed.reduce((sum, day) => sum + day.usd, 0) };
}

// Round axis steps (1, 2, 2.5 or 5 times a power of ten) whose top tick covers `max`.
export function axisTicks(max, count = 4) {
  if (!(max > 0)) return [0, 1];
  const raw = max / count, power = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(factor => factor * power).find(value => value >= raw);
  const ticks = [];
  for (let value = 0; value < max + step / 2 && ticks.length <= count + 1; value += step) ticks.push(Math.round(value * 100) / 100);
  if (ticks.at(-1) < max) ticks.push(Math.round((ticks.at(-1) + step) * 100) / 100);
  return ticks;
}

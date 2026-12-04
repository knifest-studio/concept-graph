import test from 'node:test';
import assert from 'node:assert/strict';
import { activeDayStats, axisTicks, dayPeople, spendingDays, spendingGroups, spendingSeries } from '../src/spending-stats.mjs';

const rows = [
  { day: '2026-11-02', email: 'a@studio.example', kind: 'earlier', provider: 'unknown', usd: 0.4 },
  { day: '2026-11-17', email: 'a@studio.example', kind: 'nano', provider: 'google', usd: 12 },
  { day: '2026-11-17', email: 'b@studio.example', kind: 'video', provider: 'fal', usd: 6 },
  { day: '2026-11-18', email: 'b@studio.example', kind: 'upscale', provider: 'fal', usd: 3 },
  { day: '2026-11-18', email: 'b@studio.example', kind: 'mystery', provider: 'elsewhere', usd: 1 },
  { day: '2026-11-22', email: 'a@studio.example', kind: 'gpt', provider: 'openai', usd: 0.5 },
  { day: '2026-10-31', email: 'a@studio.example', kind: 'gpt', provider: 'openai', usd: 9 },
];

test('the chart gets every day of the month, split by kind or by provider, for everyone or one person', () => {
  const days = spendingDays(rows, { month: '2026-11' });
  assert.equal(days.length, 30); assert.equal(days[0].day, '2026-11-01'); assert.equal(days.at(-1).day, '2026-11-30');
  assert.deepEqual(days[16], { day: '2026-11-17', usd: 18, parts: { nano: 12, video: 6 } });
  // Anything the chart does not know joins the last series (not split / not recorded) instead of vanishing.
  assert.deepEqual(days[17].parts, { upscale: 3, earlier: 1 });
  assert.deepEqual(spendingDays(rows, { month: '2026-11', group: 'provider' })[17].parts, { fal: 3, unknown: 1 });
  assert.deepEqual(spendingDays(rows, { month: '2026-11', email: 'a@studio.example' }).filter(day => day.usd).map(day => day.day), ['2026-11-02', '2026-11-17', '2026-11-22']);
  assert.equal(spendingDays(rows, { month: '2024-02' }).length, 29);
  assert.equal(spendingDays(undefined, { month: '2026-11' }).reduce((sum, day) => sum + day.usd, 0), 0);
  // Tripo and AIMoCap bill on their own keys, so they get their own series rather than "not recorded".
  assert.deepEqual(spendingGroups.provider, ['google', 'openai', 'fal', 'tripo', 'meshy', 'aimocap', 'unknown']);
  assert.ok(spendingGroups.kind.includes('mocap'));
  assert.deepEqual(spendingDays([{ day: '2026-12-04', email: 'a@studio.example', kind: 'mocap', provider: 'aimocap', usd: .5 }], { month: '2026-12', group: 'provider' })[3].parts, { aimocap: .5 });
  assert.deepEqual(spendingDays([{ day: '2026-12-04', email: 'a@studio.example', kind: 'mocap', provider: 'aimocap', usd: .5 }], { month: '2026-12' })[3].parts, { mocap: .5 });
  // Meshy, like Tripo, bills its own key.
  const direct = [{ day: '2026-11-20', email: 'a@studio.example', kind: 'model3d', provider: 'meshy', usd: .6 }, { day: '2026-11-20', email: 'a@studio.example', kind: 'model3d', provider: 'tripo', usd: .82 }];
  assert.deepEqual(spendingDays(direct, { month: '2026-11', group: 'provider' })[19].parts, { meshy: .6, tripo: .82 });
});

test('the active-day average leaves out days under the threshold and days still to come', () => {
  const days = spendingDays(rows, { month: '2026-11' });
  const stats = activeDayStats(days, 1, '2026-11-23');
  assert.deepEqual({ ...stats, busiest: stats.busiest.day }, { average: (18 + 4) / 2, activeDays: 2, elapsedDays: 23, busiest: '2026-11-17', total: 22.9 });
  // Threshold 0 counts every day that spent anything; a past month counts all its days.
  assert.equal(activeDayStats(days, 0, '2026-11-23').activeDays, 4);
  assert.equal(activeDayStats(days, 'x', null).elapsedDays, 30);
  assert.deepEqual(activeDayStats(days, 100, '2026-11-23').average, 0);
  assert.equal(activeDayStats(spendingDays([], { month: '2026-11' }), 1, '2026-11-23').busiest, null);
});

test('axis ticks are round and cover the tallest day', () => {
  assert.deepEqual(axisTicks(18), [0, 5, 10, 15, 20]);
  assert.deepEqual(axisTicks(0.37), [0, 0.1, 0.2, 0.3, 0.4]);
  assert.deepEqual(axisTicks(41), [0, 20, 40, 60]);
  assert.deepEqual(axisTicks(0), [0, 1]);
  for (const max of [0.01, 0.9, 3.3, 7, 99, 260]) { const ticks = axisTicks(max); assert.ok(ticks.at(-1) >= max, `${max}: ${ticks}`); assert.ok(ticks.length <= 7, `${max}: ${ticks}`); }
});

test('the legend lists what cost most first, and the unsplit lump last however much it was', () => {
  const totals = { nano: 165.52, gpt: 53.96, describe: 0.03, upscale: 2.06, model3d: 2.9, video: 11.02, extract: 0.03, earlier: 39.83 };
  assert.deepEqual(spendingSeries('kind', totals), ['nano', 'gpt', 'video', 'model3d', 'upscale', 'describe', 'extract', 'earlier']);
  assert.deepEqual(spendingSeries('provider', { google: 5, openai: 9, fal: 0, unknown: 20 }), ['openai', 'google', 'unknown']);
  assert.deepEqual(spendingSeries('kind', {}), []);
});

test('one day\'s people: most spent first, kinds added up across keys, other days left out', () => {
  const rows = [
    { day: '2026-11-30', email: 'a@x', kind: 'nano', provider: 'google', usd: 2, outputs: 50, made: 50 },
    { day: '2026-11-30', email: 'b@x', kind: 'gpt', provider: 'openai', usd: 5, outputs: 40, made: 40 },
    { day: '2026-11-30', email: 'b@x', kind: 'describe', provider: 'google', usd: 0.01, outputs: 0, made: 2 },
    { day: '2026-11-30', email: 'b@x', kind: 'describe', provider: 'openai', usd: 0.01, outputs: 0, made: 1 },
    { day: '2026-11-29', email: 'a@x', kind: 'nano', provider: 'google', usd: 9, outputs: 200, made: 200 },
  ];
  const people = dayPeople(rows, '2026-11-30');
  assert.deepEqual(people.map(entry => [entry.email, Math.round(entry.usd * 100) / 100]), [['b@x', 5.02], ['a@x', 2]]);
  assert.deepEqual(people[0].kinds.map(item => [item.kind, item.made, item.outputs]), [['gpt', 40, 40], ['describe', 3, 0]]);
  assert.deepEqual(dayPeople(rows, '2026-11-28'), []);
});

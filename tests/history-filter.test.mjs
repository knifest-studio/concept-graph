import test from 'node:test';
import assert from 'node:assert/strict';
import { historyPeople, runsBy } from '../src/history-filter.mjs';

test('History lists who generated, busiest first, and filters to one person until they have no runs left', () => {
  const runs = [{ id: 1, by: { name: 'Bo', color: '#2563eb' } }, { id: 2, by: { name: 'Ada', color: '#e63946' } }, { id: 3, by: { name: 'Bo', color: '#2563eb' } }, { id: 4 }, { id: 5, by: { name: 'Cy' } }];
  const people = historyPeople(runs);
  assert.deepEqual(people, [{ name: 'Bo', color: '#2563eb', count: 2 }, { name: 'Ada', color: '#e63946', count: 1 }, { name: 'Cy', color: undefined, count: 1 }]);
  assert.deepEqual(runsBy(runs, people, 'Bo'), { person: 'Bo', runs: [runs[0], runs[2]] });
  assert.deepEqual(runsBy(runs, people, null), { person: null, runs });
  // Someone whose generations were all removed: everyone's are shown again rather than an empty list.
  assert.deepEqual(runsBy(runs, people, 'Dee'), { person: null, runs });
  assert.deepEqual(historyPeople([]), []);
});

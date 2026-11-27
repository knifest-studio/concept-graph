// Who generated on a board, most active first, so History can show one person's generations.
export function historyPeople(runs) {
  const people = new Map();
  for (const run of runs) {
    const name = run.by?.name;
    if (name) people.set(name, { name, color: run.by.color, count: (people.get(name)?.count || 0) + 1 });
  }
  return [...people.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

// A filter for someone who no longer has runs here shows everyone again.
export const runsBy = (runs, people, name) => name && people.some(person => person.name === name) ? { person: name, runs: runs.filter(run => run.by?.name === name) } : { person: null, runs };

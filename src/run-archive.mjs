import { byRun } from './cloud-sync.mjs';

// A board's generation history only grows, while its document has to fit in its room. Runs nobody works with any more
// leave the document for files of their own (cloud/run-archive.mjs), and its `archive` map lists the files: name →
// { runs, from, to }. A tab loads them as soon as the board is open and shows their runs among the others, so History,
// an image's details and everything else that looks a run up know all of them.
export const archiveFiles = doc => [...doc.getMap('archive')].map(([file, entry]) => ({ ...entry, file })).sort((a, b) => a.file < b.file ? -1 : 1);
export const archivedCount = doc => archiveFiles(doc).reduce((count, { runs }) => count + (Number.isInteger(runs) ? runs : 0), 0);

// The board's own record of a run wins: one that changed while it was being moved is still there.
export function withArchived(runs, archived) {
  if (!archived.size) return runs;
  const own = new Set(runs.map(run => run.id));
  return [...[...archived.values()].filter(run => !own.has(run.id)), ...runs].sort(byRun);
}

// After every file's name, which begins with a number.
const justLeft = 'left';

export class RunArchive {
  runs = new Map(); from = new Map(); files = new Map(); timers = new Set(); loading = 0;

  // `load` gives the runs of one file; `changed` is called once those asked for have arrived.
  constructor({ doc, load, changed, retryDelays = [2000, 10000, 60000] }) {
    Object.assign(this, { doc, load, changed, retryDelays });
    this.follow = () => { for (const { file } of archiveFiles(doc)) if (!this.files.has(file)) this.fetch(file); };
    // Runs that leave the board while it is open go on being shown before their file has arrived.
    this.keep = event => {
      const left = [];
      for (const [id, { action, oldValue }] of event.changes.keys) if (action === 'delete' && oldValue?.id === id) left.push(oldValue);
      this.add(left, justLeft);
    };
    doc.getMap('archive').observe(this.follow);
    doc.getMap('runs').observe(this.keep);
    this.follow();
  }

  // A run that changed while it was being moved is in two files, and as it is now in the later one.
  add(runs, file) {
    const newer = runs.filter(({ id }) => !(this.from.get(id) > file));
    for (const { id } of newer) this.from.set(id, file);
    if (newer.length) this.runs = new Map([...this.runs, ...newer.map(run => [run.id, run])]);
  }

  async fetch(file, attempt = 0) {
    this.files.set(file, false); this.loading++;
    let runs = [], again = false;
    try { runs = await this.load(file); }
    // One that is not there, or not for this person, will not be there the next time either.
    catch (cause) { again = ![403, 404].includes(cause?.status); }
    this.loading--;
    if (this.stopped) return;
    if (again) {
      const timer = setTimeout(() => { this.timers.delete(timer); this.fetch(file, attempt + 1); }, this.retryDelays[Math.min(attempt, this.retryDelays.length - 1)]);
      this.timers.add(timer);
    } else { this.files.set(file, true); this.add(runs, file); }
    if (!this.loading) this.changed();
  }

  // How many of the board's runs are still on their way, when `shown` are shown and `own` of them are the document's.
  missing(shown, own) { return [...this.files.values()].every(Boolean) ? 0 : Math.max(0, own + archivedCount(this.doc) - shown); }

  stop() {
    this.stopped = true;
    for (const timer of this.timers) clearTimeout(timer);
    this.doc.getMap('archive').unobserve(this.follow); this.doc.getMap('runs').unobserve(this.keep);
  }
}

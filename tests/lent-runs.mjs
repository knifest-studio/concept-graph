// A room reads its board with the document's own runs in it (BoardRoom board()): they may be replaced, never changed in
// place. In the tests of a room such a change throws.
const freeze = value => { if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.freeze(value); Object.values(value).forEach(freeze); } };
export function freezeLentRuns(room) {
  const board = room.board.bind(room);
  room.board = () => { const graph = board(); graph.runs.forEach(freeze); return graph; };
}

// The Split grid node (task 'split', graph.mjs): a card that cuts each image connected to it into its rows × columns grid.
// The browser cuts on a canvas (src/split-panels.mjs) and an agent's start_run in the Worker (cloud/split-image.mjs); both
// place the panels here, so they land the same way: per image, a slideshow folded in reading order beside the node and
// connected from it, like a run's results.
import { captionHeight, connectedSources, imageName, uniqueImageName } from '../graph.mjs';
import { frameBox } from './canvas.mjs';
import { imageAspect } from './image-edits.mjs';
import { cardSize, nearestFreePosition } from './node-placement.mjs';
import { panelLayout } from './storyboard-split.mjs';

// The image nodes feeding a split node, in the order they were connected.
export function splitSources(graph, nodeId) {
  const byId = new Map(graph.nodes.map(node => [node.id, node]));
  return connectedSources(graph.edges, nodeId).map(id => byId.get(id)).filter(node => node?.type === 'image');
}

// Each image's folded slideshow starts 90px right of the node's card, level with its top or under the node's earlier
// results there; the next image's goes below it. Unfolded, the panels lie as on the sheet, from the slideshow's corner.
const nodeGap = 90, deckGap = 40, pad = 30;
const padded = box => ({ x: box.x - pad, y: box.y - pad, width: box.width + 2 * pad, height: box.height + 2 * pad });
// What a new slideshow keeps clear of, as the page is drawn: cards, a folded group as its card (its hidden images take no
// room, as for a run's results in src/output-placement.mjs), an open group as its frame. Arrows may be covered.
// `outputs` are the node's earlier results there, so a new run starts its column under them.
function drawnBoxes(area, nodeId) {
  const groups = area.groups || [], grouped = new Set(groups.flatMap(group => group.nodeIds)), byId = new Map(area.nodes.map(node => [node.id, node]));
  const made = new Set((area.edges || []).filter(edge => edge.source === nodeId).map(edge => edge.target)), boxes = [], outputs = [];
  for (const node of area.nodes) {
    if (grouped.has(node.id) || node.type === 'arrow') continue;
    const size = cardSize(node), caption = captionHeight(node), drawn = { x: node.position.x, y: node.position.y - caption, width: size.width, height: size.height + caption };
    boxes.push(drawn); if (made.has(node.id)) outputs.push(drawn);
  }
  for (const group of groups) {
    if (!group.nodeIds.some(id => byId.has(id))) continue;
    const drawn = frameBox(group, area.nodes, byId);
    boxes.push(drawn); if (group.nodeIds.some(id => made.has(id))) outputs.push(drawn);
  }
  return { boxes: boxes.map(padded), outputs };
}

/**
 * The items one split adds: `cuts` holds, per source image in connection order, `{ source, panels }` with each panel's
 * stored `asset` and `pixels`. `box` is the node's card, `area` what is drawn on its page, `names` the nodes whose image
 * names new panels must not repeat, `makeId` gives new IDs and `groupName` names each image's slideshow. `data` goes on
 * every panel (creation time, author).
 */
export function splitPlacement({ nodeId, box, cuts, columns, area, names, makeId, groupName = base => `${base} panels`, data = {} }) {
  const nodes = [], edges = [], groups = [], named = [...names], { boxes, outputs } = drawnBoxes(area, nodeId), left = box.x + box.width + nodeGap;
  const column = outputs.filter(drawn => drawn.x < left + 310 && drawn.x + drawn.width > left);
  let wanted = { x: left, y: Math.round(Math.max(box.y, ...column.map(drawn => drawn.y + drawn.height + deckGap))) };
  for (const { source, panels } of cuts) {
    const base = imageName(source), { positions } = panelLayout(panels.map(panel => panel.pixels), columns);
    const block = panels.map((panel, index) => {
      const item = { id: makeId(), type: 'image', position: positions[index], data: { asset: panel.asset, caption: uniqueImageName(named, `${base} ${index + 1}`), pixels: panel.pixels, aspect: imageAspect(panel.pixels), ...data } };
      named.push(item);
      return item;
    });
    const group = { id: makeId(), name: groupName(base).slice(0, 80).trim() || 'Panels', nodeIds: block.map(item => item.id), collapsed: true, slideshow: true };
    // The folded card's place decides where the sheet goes: never left of the node's results or above the node.
    const frame = frameBox(group, block), spot = nearestFreePosition(wanted, frame, boxes, { minX: left, minY: box.y }) || wanted;
    for (const item of block) item.position = { x: Math.round(item.position.x + spot.x - frame.x), y: Math.round(item.position.y + spot.y - frame.y) };
    boxes.push(padded({ ...spot, width: frame.width, height: frame.height }));
    nodes.push(...block); groups.push(group);
    edges.push(...block.map(item => ({ id: makeId(), source: nodeId, target: item.id })));
    wanted = { x: left, y: Math.round(spot.y + frame.height + deckGap) };
  }
  return { nodes, edges, groups };
}

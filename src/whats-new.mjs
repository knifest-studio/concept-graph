// The six newest updates, newest first. Keep IDs stable: seeing this list acknowledges only these entries.
export const whatsNewEntries = [
  { id: 'custom-node-variables', title: 'Variables in custom nodes', benefit: 'Give a custom node variables: text, a number or a list to choose from. Each prompt made from it gets a field for every variable, so one custom node covers many cases. Agents can use them too.' },
  { id: 'vectorize-node', title: 'Vectorize node', benefit: 'Compare Recraft, Recraft Pro, Ideogram and Baidu on your images. Each result has a PNG preview and a downloadable SVG.' },
  { id: 'pose-controlnet', title: 'Pose and ControlNet nodes', benefit: 'Turn a photo into a pose skeleton, then use it to guide a new image. ControlNet also works with depth maps and edges. Agents can use both nodes.' },
  { id: 'extract-node', title: 'Extract node', benefit: 'Name what to cut out, such as characters: Extract finds each one in the connected images and gives it its own image node, on a transparent background or as a rectangle. Agents can use it too.' },
  { id: 'split-node', title: 'Split grid node', benefit: 'Connect storyboards to a Split grid node, choose the grid once and press its button: each sheet’s panels arrive beside it as a slideshow, ready to drag into prompts. Agents can use it too.' },
  { id: 'settings-per-model', title: 'Settings for each model', benefit: 'Generation settings have a tab for each model on the prompt, so Nano Banana and GPT Image keep their own shape, size and quality. A Generate button’s tooltip shows what it will use.' },
];
export const whatsNewSeenKey = 'concept-graph-whats-new-seen';
export function readWhatsNewSeen(storage) {
  try {
    const value = JSON.parse(storage.getItem(whatsNewSeenKey));
    return Array.isArray(value) ? value.filter(id => typeof id === 'string') : [];
  } catch { return []; }
}
export const hasUnseenWhatsNew = (seen, entries = whatsNewEntries) => entries.some(entry => !seen.includes(entry.id));
export function markWhatsNewSeen(storage, entries = whatsNewEntries) {
  const seen = [...new Set([...readWhatsNewSeen(storage), ...entries.map(entry => entry.id)])];
  try { storage.setItem(whatsNewSeenKey, JSON.stringify(seen)); } catch {}
  return seen;
}

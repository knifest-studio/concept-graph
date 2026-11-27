// The six newest updates, newest first. Keep IDs stable: seeing this list acknowledges only these entries.
export const whatsNewEntries = [
  { id: 'split-node', title: 'Split grid node', benefit: 'Connect storyboards to a Split grid node, choose the grid once and press its button: each sheet’s panels arrive beside it as a slideshow, ready to drag into prompts. Agents can use it too.' },
  { id: 'settings-per-model', title: 'Settings for each model', benefit: 'Generation settings have a tab for each model on the prompt, so Nano Banana and GPT Image keep their own shape, size and quality. A Generate button’s tooltip shows what it will use.' },
  { id: 'download-many', title: 'Download many at once', benefit: 'Download all on a run of variants, or right-click a selection, a group or a section, saves every image in one ZIP under its own name.' },
  { id: 'inherited-settings', title: 'Settings carry over', benefit: 'A prompt you drag from a result, or start with + Prompt from this, already has the size, thinking and other settings that made that image.' },
  { id: 'download-sections-agents', title: 'Download from the card, easier sections', benefit: 'Hover an image and press Download in its corner. Sections resize at any zoom, their title works zoomed out, and a new one asks for its name. The top bar shows when your AI agent works on the board, and Connect MCP lists and disconnects your agents.' },
  { id: 'video-node', title: 'One Video node, four models', benefit: 'Choose MiniMax, Omni, Kling or Seedance. Connect images and MP4 videos with stored roles; Seedance can edit or extend a video. See limits and an approximate cost, including input video, before generating.' },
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

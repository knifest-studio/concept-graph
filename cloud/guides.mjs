import { nanoEstimate } from './nano-banana.mjs';
import { gptImageEstimate } from './gpt-image.mjs';
import { meshyCreditUsd, model3dCallUsd, modelers, resolveModel3d } from '../src/model3d-generation.mjs';
import { retopoCallUsd } from '../src/retopo-generation.mjs';
import { meshyOps, resolveMeshyTool } from '../src/meshy-tools.mjs';
import { maxMocapSeconds, mocapUsd } from '../src/mocap-generation.mjs';

// Playbooks a connected agent reads on request (MCP get_guide, the "3d" prompt), so it can lead someone through a whole
// job the way Meshy's 3D Agent does (https://docs.meshy.ai/en/webapp/3d-agent, read 2026-12-04): idea, concepts, 3D,
// polish, motion, print, export. One source for every layer. Prices come from the same functions the cards price with,
// so the guide can't drift from the buttons. The server instructions only point here, so agents of people who never
// make 3D never read it.

const money = value => `$${value.toFixed(2)}`;
const range = values => { const low = Math.min(...values), high = Math.max(...values); return low === high ? money(low) : `${money(low)}–${money(high)}`; };
const image = [{ nodeId: 'image' }];
const model = (modeler, data = {}, options = {}) => resolveModel3d({ data: { modeler, ...data } }, image, options).callUsd;
// Each 3D choice from its cheapest (no texture) to its default price, on the key it runs on.
function generationPrices() {
  const direct = { meshyApi: true }, credit = meshyCreditUsd;
  return [
    `Meshy 7.1 or 6 on Meshy's own key: ${range([model(modelers.meshy, { meshTexture: 'none' }, direct), model(modelers.meshy, {}, direct)])} a model, ${money(model(modelers.meshy, { meshTextureResolution: '8k' }, direct))} with 8K texture, +${money(5 * credit)} for Ultra 2K/4K detail; 6 Lite ${money(model(modelers.meshy, { meshVersion: 'v6-lite', meshTexture: 'none' }, direct))} untextured. Text to 3D costs the same.`,
    `Meshy Smart Topology (T2.5/T2) on Meshy's key: ${range([model(modelers.meshySmart, { meshTexture: 'none' }, direct), model(modelers.meshySmart, {}, direct)])}. Without Meshy's key, Meshy runs on fal: 7.1 ${range([model(modelers.meshy, { meshTexture: 'none' }), model(modelers.meshy)])}, Smart ${range([model(modelers.meshySmart, { meshTexture: 'none' }), model(modelers.meshySmart)])}.`,
    `Tripo HD (H3.1): ${range([model(modelers.tripo, { meshTexture: 'none' }), model(modelers.tripo, { meshTexture: 'detailed', meshGeometry: 'detailed', meshQuad: true })])}. Tripo Smart Mesh: P1 ${range([model3dCallUsd(modelers.tripoSmart, { meshVersion: 'p1', meshTexture: 'none' }), model3dCallUsd(modelers.tripoSmart, { meshVersion: 'p1', meshTexture: 'standard' })])}, P2 ${range([model(modelers.tripoSmart, { meshTexture: 'none' }), model(modelers.tripoSmart, { meshTexture: 'extreme' })])}.`,
    `Hunyuan 3D from ${money(model(modelers.hunyuan))}, TRELLIS 2 ${range([model(modelers.trellis, { meshResolution: 512 }), model(modelers.trellis, { meshResolution: 1536 })])}, Rodin ${money(model(modelers.rodin))}.`,
  ];
}
function toolPrice(op, data = {}, models = [{ nodeId: 'm', asset: 'model.glb', label: 'Model', meshyTask: { id: 'task', at: Date.now(), kind: 'image-to-3d' }, meshSettings: { version: 'v7.1', texture: 'none' } }], images = []) {
  return resolveMeshyTool({ data: { text: 'x', meshyOp: op, ...data } }, models, images, { meshyApi: true }).callUsd;
}

const sections = {
  '3d': () => `# From an idea to a finished 3D model

Use this only when the person wants a 3D model. Never steer someone who works on images, video or chat toward 3D, and don't change how they already work. Reply in their language. Keep each step short: do it, show it, ask what next.

## Always
- Before any paid step, say what it will make and about what it costs (prices below), and wait for a yes. A run that is refused costs nothing.
- Call \`whoami\` first: it says which generators are set up (\`model3d.meshy\`, \`model3d.tripo\`), whether this person has 3D access, and what is left of the daily limit and the team budget, in dollars. Each image variant, each model and each Meshy tools run counts its cost toward the person's daily limit and the team budget. When a limit is hit, say so plainly: wait for tomorrow (UTC), ask a site admin for access or a higher limit, or make concepts with Codex on their own computer for free.
- Keep the board tidy: put the concepts, the chosen model and its chain of results near each other in one section (\`create_section\` with \`around\`), with clear names. Never delete their nodes without asking.
- After every \`start_run\`, poll \`get_run\` until it ends, then look at each new card with \`get_image\` (a model card returns its poster) and say what is good or off before going on.
- Nano Banana 3 supports transparent PNGs with \`background: 'transparent'\`, opaque JPEG at 8K with \`imageSize: '8K'\`, and editable lettering and layer groups up to 4K with \`output: 'svg'\`. Download its SVG through \`get_node\`, \`get_run\` or \`get_file_links\`. Use \`add_layers_node\` for separate PNG layers on an existing image, or \`add_upscale_node\` with \`upscaler: 'nano-banana'\` and \`scale: 8\` for direct 8K upsampling of sources without an alpha channel.
- Use \`add_vectorize_node\` to convert flat concept art or logos into downloadable SVGs. Connect up to ten images and choose Recraft, Recraft Pro, Ideogram or Baidu. Call \`start_run\`, poll \`get_run\` and ask \`get_file_links\` for each output’s \`data.svg.asset\`.

## 1. Understand the goal (one or two questions, not a form)
What it is for (game, film or render, 3D print, concept only), the style, the polygon budget or platform, whether it must be rigged or animated, and what they already have (an idea, a sketch, a photo, a reference board). Read the board with \`get_board\` to see what is already there.

## 2. Concepts
- Make one small batch, 4–8 variants in one consistent style: \`add_text_node\` with \`text\`, \`generator\` (\`nano-banana\` about ${money(nanoEstimate({ promptLength: 400 }))} an image, \`gpt-image\` about ${money(gptImageEstimate({ promptLength: 400 }))}, or \`codex\` free on their own computer) and \`variants\`, then \`start_run\`. Their own sketch or photo: \`upload_image\`, then \`add_image_node\`, and connect it with \`connect_nodes\` as a reference.
- To edit a specific object, use \`get_image\` to locate it, then \`edit_object\` with natural pixel coordinates and font, colour, material, remove or custom. This starts Nano Banana immediately. Selection adds $0.005 to the normal generation cost. For a move, write a normal prompt.
- Show the results and let them pick, combine or ask for more. Don't start 3D until they choose.
- A character that will be rigged: one clean full-body image, A- or T-pose, arms clear of the body, plain background, facing front. When detail matters, make front, side and back views of the same object for Multiview; the board's custom nodes (\`list_templates\`, then \`add_template_node\`) may hold one such as "Character multiview".

## 3. Turn the chosen image into 3D
\`add_model3d_node\` with \`imageIds\`, \`modeler\` and \`settings\`, then \`start_run\`. Choose by goal (read \`whoami\` for which keys exist):
- High detail or film: \`modeler: "meshy"\` (Meshy 7.1). On Meshy's own key, \`settings.detail\` \`2k\` or \`4k\` (Ultra) with \`optimize: false\` keeps the full high-poly mesh; 4K can pass the board's 80 MB limit, so prefer Ultra 2K, or optimize it next. \`textureResolution\` \`2k\`/\`4k\`/\`8k\`.
- Clean low-poly for games: \`modeler: "meshySmart"\` (T2.5, up to 30,000 triangles; T2 faster, up to 15,000) or \`modeler: "tripoSmart"\` (P2 quads, P1 cheaper). Or generate with \`optimize\` on and \`faces\` at the platform's budget, \`quad: true\` for editing (quads download as FBX).
- No image at all: a Meshy node with \`text\` and no \`imageIds\` makes the model from text (Text to 3D, Meshy's key only). With images, \`text\` is a texture prompt.
- Several views of one object: \`settings.inputs: "views"\` (Meshy needs only which image is the front; Tripo and Hunyuan take named sides).
- To rig later: \`settings.pose: "a-pose"\` or \`"t-pose"\` on Meshy.
- Others: \`tripo\` (H3.1, faithful faces, hair and skin), \`hunyuan\`, \`trellis\` (a quick base mesh), \`rodin\` (hard-surface props, PBR).
- \`settings.count\` 2 or 4 makes several takes of the same input to choose from.

## 4. Polish (only what the goal needs)
- Optimize: \`add_retopo_node\` with \`modelIds\`, \`provider\` (\`meshy\` 100–300,000 faces or a \`preset\`; \`tripo\` up to 20,000; \`rodin\`) and \`settings\` (\`topology\` \`quad\` for editing, \`faces\` for the platform). A Meshy model from the last 3 days is remeshed from Meshy's own full copy.
- Everything else goes through one Meshy tools node: \`add_meshy_tool_node\` with \`modelId\`, \`operation\`, \`text\` and \`settings\`, then \`start_run\`. Change it later with \`update_node\` (\`operation\`, \`toolSettings\`, \`text\`).
  - \`retexture\`: \`text\` describes the new texture, or connect 1 image or 2–4 views (\`imageIds\`); \`settings.textureResolution\`, \`pbr\`, \`uv\`.
  - \`uv\`: a clean UV unwrap before texturing.
  - \`edit\`: a change of shape in one sentence (\`text\`, up to 5 reference images); only untextured, watertight models; the result is untextured, so retexture after.
  - \`split\`: cut a Meshy 6/7 model into parts, one card each (\`settings.splitMode: "by_parts"\` with the parts named in \`text\`).
- Results chain by their Meshy task: Edit, then Retexture, then Rig, then Animate.

## 5. Motion
- \`operation: "rig"\` on a character card (\`settings.body\` \`biped\` or \`quadruped\`, \`skeleton\` for their engine, \`height\` in meters). Meshy checks first whether it can be rigged and says why not. It places one card: the rigged model, with walking and running clips its Pose / Walk / Run switch plays (\`data.clips\`; \`get_file_links\` takes their asset IDs). Rigging takes up to 380,000 triangles: optimize first if needed.
- \`operation: "animate"\` on a rigged card from the last 3 days: find moves with \`list_meshy_animations\` (\`search\`, \`rig\`) and pass up to 10 \`settings.actions\`, or \`settings.motion: "text"\` with the move described in \`text\` (biped rigs).
- Motion from a real video of one person fully in view, up to ${maxMocapSeconds} s: upload it (\`upload_video\`), then \`add_mocap_node\` with \`videoId\`, \`body\` and \`fps\`, then \`start_run\`.

## 6. 3D printing
\`operation: "analyze"\` checks printability for free (the run's \`report\` says if it is ready); then \`operation: "repair"\` with \`settings.printer\` (\`fdm\`, \`sla\`, \`full_color\`) and \`printHeight\` in mm makes it watertight and printable. \`operation: "relief"\` turns one connected image (no model) into a relief.

## 7. Export
Every model card downloads as GLB or FBX; rigged and animated cards keep Meshy's own FBX. The card's **More** download converts to OBJ, STL, USDZ, 3MF or Blend (${money(meshyCreditUsd)} each). For the files, call \`get_file_links\` with the card's \`asset\`, and tell them which card on the board holds the result. If they want to hear when a long run ends, \`send_chat\` on the board.

## Prices (from the site's own price tables)
${generationPrices().map(line => `- ${line}`).join('\n')}
- Retopology: Meshy ${money(retopoCallUsd('meshy', {}))}, Tripo ${range([retopoCallUsd('tripo', { retopoVersion: 'v1.0' }), retopoCallUsd('tripo', { retopoVersion: 'v3.0', retopoTopology: 'quad' })])}, Rodin ${money(retopoCallUsd('rodin', {}))}.
- Meshy tools: Edit ${money(toolPrice('edit'))}, Retexture ${range([toolPrice('retexture'), toolPrice('retexture', { toolTextureResolution: '8k' })])}, Rig ${money(toolPrice('rig'))} with the check, Animate ${money(toolPrice('animate', { toolActions: [1] }, [{ nodeId: 'm', asset: 'm.glb', label: 'M', meshyTask: { id: 'rig', at: Date.now(), kind: 'rig' } }]))} a library move or ${money(toolPrice('animate', { toolMotion: 'text' }, [{ nodeId: 'm', asset: 'm.glb', label: 'M', meshyTask: { id: 'rig', at: Date.now(), kind: 'rig' } }]))} from text, UV Unwrap ${money(toolPrice('uv'))}, Split ${money(toolPrice('split'))}, Repair ${money(toolPrice('repair'))}, printability check free, Relief ${money(toolPrice('relief', {}, [], [{ nodeId: 'i', asset: 'i.png', label: 'I' }]))}.
- Mocap: ${money(mocapUsd(maxMocapSeconds))} for ${maxMocapSeconds} s of video.
`,
};

export const guideTopics = Object.freeze(Object.keys(sections));
export function guide(topic) {
  if (!Object.hasOwn(sections, topic)) return null;
  return sections[topic]();
}
// The operations a guide may name, so a test can check them against the tools' schemas.
export const guideOperations = meshyOps;

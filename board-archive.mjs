import { objectAssetKeys } from './src/object-edits.mjs';
import { maxVideoBytes, validateMp4Header } from './src/video-assets.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, constants } from 'node:fs';
import { writeFile, stat, mkdtemp, copyFile, open, rm } from 'node:fs/promises';
import path from 'node:path';
import yauzl from 'yauzl';
import yazl from 'yazl';
import { isMeshyTool, isMocap, isRetopo, validateGraph, validateRunInputs, imageFormat } from './graph.mjs';
import { boardName } from './workspace.mjs';
import { hasPageData, validPageId } from './src/pages.mjs';
import { maxModelBytes, modelHeaderBytes, validateFbx, validateGlb } from './src/model-assets.mjs';
import { imageAssets } from './src/image-edits.mjs';

export const maxBoardArchiveBytes = 512 * 1024 * 1024;
const maxManifestBytes = 32 * 1024 * 1024, maxImageBytes = 30 * 1024 * 1024, maxEntries = 5000;
const assetPattern = /^[\da-f-]{36}\.(png|jpg|webp|gif)$/;
const assetLimit = asset => asset.endsWith('.mp4') ? maxVideoBytes : /\.(glb|fbx)$/.test(asset) ? maxModelBytes : maxImageBytes;
const hasSvg = graph => [...referencedAssets(graph)].some(asset => asset.endsWith('.svg'));
const format = 'concept-graph-board';
const fail = message => { throw new Error(message); };
const validId = value => typeof value === 'string' && value.length > 0 && value.length <= 120;

function validateNodeMetadata(node) {
  if (node.data.label !== undefined && (typeof node.data.label !== 'string' || node.data.label.length > 100000)) fail('Invalid image label.');
  if (node.data.runId !== undefined && !validId(node.data.runId)) fail('Invalid image history reference.');
}

function validateArchiveGraph(graph) {
  validateGraph(graph);
  if (!Number.isSafeInteger(graph.revision) || graph.revision < 0 || !graph.viewport || graph.viewport.zoom <= 0
    || !Array.isArray(graph.runs) || graph.runs.length > 5000) fail('Invalid board history or viewport.');
  const editable = JSON.stringify({ revision: graph.revision, nodes: graph.nodes, edges: graph.edges, groups: graph.groups, pages: graph.pages, sections: graph.sections, viewport: graph.viewport });
  if (Buffer.byteLength(editable) > 4 * 1024 * 1024) fail('The editable board content exceeds the 4 MB limit.');
  graph.nodes.forEach(validateNodeMetadata);
  const runIds = new Set();
  for (const run of graph.runs) {
    if (!run || !validId(run.id) || runIds.has(run.id) || !validId(run.nodeId)
      || !['queued', 'running', 'completed', 'error', 'failed', 'cancelled'].includes(run.status)
      || !Array.isArray(run.outputIds) || run.outputIds.length > 2000 || !run.outputIds.every(validId)
      || !Number.isFinite(Date.parse(run.createdAt))) fail('Invalid generation history.');
    runIds.add(run.id);
    for (const key of ['label', 'message', 'error', 'prompt']) {
      if (run[key] !== undefined && (typeof run[key] !== 'string' || run[key].length > 150000)) fail('Invalid generation text.');
    }
    if (run.captionMissing !== undefined && (!Number.isSafeInteger(run.captionMissing) || run.captionMissing < 0 || run.captionMissing > 2000)) fail('Invalid image caption count.');
    if (run.autoGroupId !== undefined && !validId(run.autoGroupId)) fail('Invalid automatic group reference.');
    if (run.page !== undefined && !validPageId(run.page)) fail('Invalid generation page.');
    for (const key of ['startedAt', 'finishedAt']) if (run[key] !== undefined && !Number.isFinite(Date.parse(run[key]))) fail('Invalid generation timestamp.');
    if ((run.model !== undefined && (typeof run.model !== 'string' || !/^[\w.\/:+-]{1,128}$/.test(run.model)))
      || (run.effort !== undefined && (typeof run.effort !== 'string' || !/^[a-z0-9_-]{1,32}$/.test(run.effort)))) fail('Invalid generation settings.');
    if (run.images !== undefined && (!Array.isArray(run.images) || run.images.length > 10 || !run.images.every(asset => typeof asset === 'string' && assetPattern.test(asset)))) fail('Invalid saved image inputs.');
    validateRunInputs(run.inputs);
    if (run.snapshot !== undefined) {
      validateGraph({ nodes: run.snapshot, edges: [] });
      run.snapshot.forEach(validateNodeMetadata);
    }
    if (run.target !== undefined) {
      validateGraph({ nodes: [run.target], edges: [] });
      if (run.target.type !== 'text') fail('Invalid saved prompt.');
    }
  }
}

function visitNodes(graph, visit) {
  graph.nodes.forEach(visit);
  for (const run of graph.runs) {
    run.snapshot?.forEach(visit);
    visit(run.target);
  }
}

function hasTemplate(graph) {
  let found = false;
  visitNodes(graph, node => { if (node?.type === 'text' && node.data.template !== undefined) found = true; });
  return found;
}

function hasCaptions(graph) {
  let found = false;
  visitNodes(graph, node => {
    if ((node?.type === 'image' && node.data.caption?.trim())
      || (node?.type === 'text' && (node.data.labelOutputs === true || node.data.template?.labelOutputs === true))) found = true;
  });
  return found;
}

function hasAnnotations(graph) {
  let found = !!graph.groups?.some(group => group.color !== undefined);
  visitNodes(graph, node => { if (node && (['drawing', 'sticky', 'stamp'].includes(node.type) || node.data.author !== undefined)) found = true; });
  return found;
}

const hasSections = graph => !!graph.sections?.length;
function hasShapes(graph) {
  let found = false;
  visitNodes(graph, node => { if (['shape', 'arrow'].includes(node?.type)) found = true; });
  return found;
}

// Plain text on the board, and image cards drawn wider or narrower than usual.
function hasTextAndSizes(graph) {
  let found = false;
  visitNodes(graph, node => { if (node?.type === 'textbox' || (node?.type === 'image' && node.data?.width !== undefined)) found = true; });
  return found;
}

function hasObjectEdits(graph) {
  let found = false;
  visitNodes(graph, node => { if (node?.data?.objectEdit) found = true; });
  return found;
}

function hasImageEdits(graph) {
  let found = false;
  visitNodes(graph, node => { if (node?.type === 'image' && (node.data.uncropped || node.data.mask || node.data.unresized)) found = true; });
  return found;
}

// A cloud run's input snapshot can refer to files no longer used by any node.
const hasRunInputs = graph => graph.runs.some(run => run.inputs?.length);

function hasVideos(graph) {
  let found = false;
  // A Mocap node and its result's preview MP4 carry videos too.
  visitNodes(graph, node => { if (node?.type === 'video' || node?.data?.task === 'video' || isMocap(node) || (node?.type === 'model' && node.data?.preview)) found = true; });
  return found;
}

function hasModels(graph) {
  let found = false;
  visitNodes(graph, node => { if (node?.type === 'model' || node?.data?.task === 'model3d' || isRetopo(node) || isMocap(node) || isMeshyTool(node)) found = true; });
  return found;
}

function referencedAssets(graph) {
  const assets = new Set();
  visitNodes(graph, node => {
    imageAssets(node).forEach(asset => assets.add(asset));
  });
  for (const run of graph.runs) {
    run.images?.forEach(asset => assets.add(asset));
    run.inputs?.forEach(input => assets.add(input.asset));
  }
  return assets;
}

async function fileHash(filename) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filename)) hash.update(chunk);
  return hash.digest('hex');
}

export async function exportBoardArchive(board, assetsDir) {
  const saved = structuredClone({ name: board.name, createdAt: board.createdAt, graph: board.graph });
  boardName(saved.name); validateArchiveGraph(saved.graph);
  const assets = {}, needed = referencedAssets(saved.graph);
  if (needed.size + 1 > maxEntries) fail('This board contains too many images to export.');
  let total = 0;
  for (const asset of needed) {
    const filename = path.join(assetsDir, asset), info = await stat(filename);
    if (!info.isFile() || info.size > assetLimit(asset)) fail('An asset exceeds its file size limit (images 30 MB, models 80 MB, videos 128 MB).');
    if (asset.endsWith('.fbx')) {
      const file = await open(filename);
      try {
        const header = new Uint8Array(modelHeaderBytes), { bytesRead } = await file.read(header);
        validateFbx(header.subarray(0, bytesRead));
      } finally { await file.close(); }
    }
    total += info.size;
    if (total > maxBoardArchiveBytes) fail('This board exceeds the 512 MB export limit.');
    assets[asset] = { size: info.size, sha256: await fileHash(filename) };
  }
  const manifest = Buffer.from(JSON.stringify({ format, version: hasObjectEdits(saved.graph) ? 14 : hasSvg(saved.graph) ? 13 : hasTextAndSizes(saved.graph) ? 12 : hasVideos(saved.graph) ? 11 : hasRunInputs(saved.graph) ? 10 : hasModels(saved.graph) ? 9 : hasImageEdits(saved.graph) ? 8 : hasShapes(saved.graph) ? 7 : hasSections(saved.graph) ? 6 : hasPageData(saved.graph) ? 5 : hasAnnotations(saved.graph) ? 4 : hasCaptions(saved.graph) ? 3 : hasTemplate(saved.graph) ? 2 : 1, exportedAt: new Date().toISOString(), board: saved, assets }, null, 2));
  if (manifest.length > maxManifestBytes || total + manifest.length + (needed.size + 1) * 512 > maxBoardArchiveBytes) fail('This board exceeds the archive size limits.');
  const zip = new yazl.ZipFile();
  zip.on('error', error => zip.outputStream.destroy(error));
  zip.addBuffer(manifest, 'board.json', { compress: false });
  for (const asset of needed) zip.addFile(path.join(assetsDir, asset), `assets/${asset}`, { compress: false });
  zip.end();
  return zip.outputStream;
}

async function readEntry(zip, entry, limit) {
  const chunks = []; let total = 0;
  for await (const chunk of await zip.openReadStreamPromise(entry)) {
    total += chunk.length;
    if (total > limit) fail('An archive entry exceeds its size limit.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export async function importBoardArchive(bytes, assetsDir) {
  if (!bytes.length || bytes.length > maxBoardArchiveBytes) fail('Choose a .conceptgraph file no larger than 512 MB.');
  let zip;
  try { zip = await yauzl.fromBufferPromise(bytes, { strictFileNames: true, validateEntrySizes: true }); }
  catch { fail('This .conceptgraph file is damaged or is not a valid board archive.'); }
  let staging;
  const installed = [];
  try {
    const entries = new Map(); let expanded = 0;
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName;
      if (entries.size >= maxEntries || entries.has(name)) fail('The archive has too many entries or duplicate filenames.');
      if (name !== 'board.json' && !/^assets\/[\da-f-]{36}\.(png|jpg|webp|gif|glb|fbx|mp4|svg)$/.test(name)) fail('The archive contains an unexpected file path.');
      if (!entry.canDecodeFileData() || ((entry.externalFileAttributes >>> 16) & 0o170000) === 0o120000) fail('Encrypted files, links, or unsupported compression are not allowed.');
      const limit = name === 'board.json' ? maxManifestBytes : assetLimit(name);
      if (!Number.isSafeInteger(entry.uncompressedSize) || entry.uncompressedSize < 0 || entry.uncompressedSize > limit) fail('An archive entry exceeds its size limit.');
      expanded += entry.uncompressedSize;
      if (expanded > maxBoardArchiveBytes) fail('The expanded archive exceeds 512 MB.');
      entries.set(name, entry);
    }
    const manifestEntry = entries.get('board.json');
    if (!manifestEntry) fail('The .conceptgraph file is missing board.json.');
    let manifest;
    try { manifest = JSON.parse((await readEntry(zip, manifestEntry, maxManifestBytes)).toString('utf8')); }
    catch { fail('The board manifest is damaged or invalid.'); }
    if (manifest?.format !== format || ![1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].includes(manifest.version)) fail('This board format version is not supported.');
    const board = manifest.board;
    boardName(board?.name); validateArchiveGraph(board.graph);
    if (manifest.version === 1 && hasTemplate(board.graph)) fail('This board uses custom nodes and requires a newer board format.');
    if (manifest.version < 3 && hasCaptions(board.graph)) fail('This board uses image captions and requires a newer board format.');
    if (manifest.version < 4 && hasAnnotations(board.graph)) fail('This board uses annotations or author metadata and requires a newer board format.');
    // Older archives have no page data, so every node opens on the default first page.
    if (manifest.version < 5 && hasPageData(board.graph)) fail('This board uses pages and requires a newer board format.');
    // Apps before sections refuse format 6 instead of opening the board without them.
    if (manifest.version < 6 && hasSections(board.graph)) fail('This board uses sections and requires a newer board format.');
    // Apps before shapes and arrows refuse format 7.
    if (manifest.version < 7 && hasShapes(board.graph)) fail('This board uses shapes or arrows and requires a newer board format.');
    if (manifest.version < 8 && hasImageEdits(board.graph)) fail('This board uses image crops or masks and requires a newer board format.');
    if (manifest.version < 9 && hasModels(board.graph)) fail('This board uses 3D models and requires a newer board format.');
    // Apps before format 10 would not import the images a run lists, so they refuse it instead.
    if (manifest.version < 10 && hasRunInputs(board.graph)) fail('This board lists the images its generations used and requires a newer board format.');
    if (manifest.version < 11 && hasVideos(board.graph)) fail('This board uses video and requires a newer board format.');
    if (manifest.version < 12 && hasTextAndSizes(board.graph)) fail('This board uses text boxes or resized images and requires a newer board format.');
    if (manifest.version < 13 && hasSvg(board.graph)) fail('This board uses layered SVG files and requires a newer board format.');
    if (manifest.version < 14 && hasObjectEdits(board.graph)) fail('This board uses object edits and requires a newer board format.');
    const needed = referencedAssets(board.graph), inventory = manifest.assets;
    if (!inventory || typeof inventory !== 'object' || Array.isArray(inventory)
      || Object.keys(inventory).length !== needed.size || entries.size !== needed.size + 1) fail('The image inventory does not match the board.');
    for (const asset of needed) {
      const info = inventory[asset], entry = entries.get(`assets/${asset}`);
      if (!entry || !info || !Number.isSafeInteger(info.size) || info.size !== entry.uncompressedSize || !/^[\da-f]{64}$/.test(info.sha256)) fail('A required image is missing or invalid.');
    }
    staging = await mkdtemp(path.join(path.dirname(assetsDir), '.board-import-'));
    const remap = new Map();
    for (const asset of needed) {
      const image = await readEntry(zip, entries.get(`assets/${asset}`), assetLimit(asset));
      if (createHash('sha256').update(image).digest('hex') !== inventory[asset].sha256) fail('An image checksum does not match; the archive may be damaged.');
      if (asset.endsWith('.mp4')) validateMp4Header(image);
      else if (asset.endsWith('.glb')) validateGlb(image);
      else if (asset.endsWith('.fbx')) validateFbx(image);
      else if (!asset.endsWith('.svg') && '.' + imageFormat(image) !== path.extname(asset)) fail('An image format does not match its filename.');
      const name = randomUUID() + path.extname(asset);
      await writeFile(path.join(staging, name), image, { flag: 'wx' });
      remap.set(asset, name);
    }
    const graph = structuredClone(board.graph);
    const remapNode = node => {
      if (node?.type === 'image') {
        node.data.asset = remap.get(node.data.asset);
        if (node.data.svg) node.data.svg.asset = remap.get(node.data.svg.asset);
        if (node.data.poseMap && remap.has(node.data.poseMap.sourceAsset)) node.data.poseMap.sourceAsset = remap.get(node.data.poseMap.sourceAsset);
        if (node.data.uncropped) node.data.uncropped.asset = remap.get(node.data.uncropped.asset);
        if (node.data.mask) for (const key of ['asset', 'marked', 'base', 'source']) node.data.mask[key] = remap.get(node.data.mask[key]);
        if (node.data.unresized) { node.data.unresized.asset = remap.get(node.data.unresized.asset); if (node.data.unresized.uncropped) node.data.unresized.uncropped.asset = remap.get(node.data.unresized.uncropped.asset); }
      }
      if (['model', 'video'].includes(node?.type)) { node.data.asset = remap.get(node.data.asset); if (node.data.poster) node.data.poster = remap.get(node.data.poster); if (node.type === 'model' && node.data.preview) node.data.preview = remap.get(node.data.preview); if (node.type === 'model' && node.data.fbx) node.data.fbx = remap.get(node.data.fbx); if (node.type === 'model' && node.data.clips) node.data.clips = node.data.clips.map(clip => ({ ...clip, asset: remap.get(clip.asset), ...(clip.fbx ? { fbx: remap.get(clip.fbx) } : {}) })); }
      if (node?.data?.objectEdit) for (const key of objectAssetKeys) if (node.data.objectEdit[key]) node.data.objectEdit[key] = remap.get(node.data.objectEdit[key]);
      if (node?.type === 'text' && node.data.template) node.data.template.assets = node.data.template.assets.map(asset => remap.get(asset));
    };
    graph.nodes.forEach(remapNode);
    for (const run of graph.runs) {
      if (run.images) run.images = run.images.map(asset => remap.get(asset));
      if (run.inputs) run.inputs = run.inputs.map(input => ({ ...input, asset: remap.get(input.asset) }));
      run.snapshot?.forEach(remapNode); remapNode(run.target);
      if (['queued', 'running'].includes(run.status)) {
        run.status = 'cancelled';
        run.message = 'This run was unfinished when exported. Run the prompt again to generate.';
        run.finishedAt = new Date().toISOString();
      }
    }
    graph.revision = 0;
    for (const name of remap.values()) {
      await copyFile(path.join(staging, name), path.join(assetsDir, name), constants.COPYFILE_EXCL);
      installed.push(name);
    }
    return { name: board.name, graph, assets: installed };
  } catch (error) {
    await Promise.all(installed.map(name => rm(path.join(assetsDir, name), { force: true })));
    throw error;
  } finally {
    zip.close();
    if (staging) await rm(staging, { recursive: true, force: true });
  }
}

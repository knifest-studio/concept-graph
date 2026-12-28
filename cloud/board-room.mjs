import { objectEditNanoOnly } from '../src/object-edits.mjs';
import { imageAssets } from '../src/image-edits.mjs';
import { isVideo, resolveVideo, videoInput, videoModels } from '../src/video-generation.mjs';
import { model3dInput, model3dOutputSettings } from '../src/model3d-generation.mjs';
import { isRetopo, retopoTask, retopoOutputSettings } from '../src/retopo-generation.mjs';
import { generateRetopo, retopoRequest, retopoSourceProblem } from './retopo.mjs';
import { isMocap, maxMocapBytes, mocapModel, mocapOutputSettings, mocapTask } from '../src/mocap-generation.mjs';
import { generateMocap, mocapRequest, mocapSourceProblem } from './mocap.mjs';
import { splitSources } from '../src/split-node.mjs';
import { cutElements, extractConcept, extractRequest, falExtract } from './extract.mjs';
import { falVectorize, openVectorSvg, readVectorSvg, vectorizeInputOrigin, vectorizePurpose, vectorizeRequest, vectorizeTimeout } from './vectorize.mjs';
import { rasterSvg, svgPreviewSide } from './svg-raster.mjs';
import { falImageControl, imageControlEstimate, imageControlRequest } from './image-control.mjs';
import { falVideo, videoRequest, videoFile, storeVideoMp4 } from './video.mjs';
import { signVectorizeInput, signVideoInput } from './auth.mjs';
import { YServer } from 'y-partyserver';
import { applyUpdate, Doc, encodeStateAsUpdate, encodeStateAsUpdateV2, encodeStateVector, getState, UpdateEncoderV1 } from 'yjs';
import { boardStats } from './board-stats.mjs';
import { assetPattern, imageFormat, imageTypes, MAX_IMAGE_BYTES, readBody } from './assets.mjs';
import { answerDropped, base64, imageResponseTooLarge, stopsKey, ownersProblem, unavailable, unavailableModel, describeCost, describeEstimate, describeModel, describeResult, NanoError, nanoBackground, nanoCanBackground, nanoBackgroundFirst, backgroundPollDelays, nanoCost, nanoEstimate, nanoModel, nanoEditPrompt, nanoBinaryMask, hardMaskPixels, hardMaskSize, nanoLayerSize, nanoLayersRequest, nanoNeeds2K, nanoUpscaleTiers, nanoUpscaleEstimate, nanoRequest, nanoResult, nanoSettings, nanoTimeout, readImageResponse, staleSettingsError, variantLanes, variantLanesFor, variantRunTimeout } from './nano-banana.mjs';
import { gptDescribeCost, gptDescribeEstimate, gptDescribeModel, gptDescribeRequest, gptDescribeResult } from './gpt-describe.mjs';
import { forbiddenRetryDelays, gptImageCost, gptImageEstimate, gptImageModel, gptImagePrompt, gptImageRequest, gptImageResult, gptImageSettings, gptAnswerStringLimit, providerFailure, relayFor, retriesForbidden, serverPlace } from './gpt-image.mjs';
import { relayCall } from './relay.mjs';
import { dropImages, leaveOut, requestInit } from './request-body.mjs';
import { callOutcome, endCall, finishedCalls, interruptedError, keptVersion, maxRestarts, restartable, restartDelay, restartPlan, restartWithin, settledCalls, watchEvery } from './run-restart.mjs';
import { extractModel, extractUsd, isVectorize, vectorizeTask, browserPreprocessorMessage, foldRunGroup, generationReasons, nano8kReason, generators, hasModelGeneration, imageSize, isDescribe, isExtract, isLayers, layersTask, isImageControl, isPose, poseTask, controlnetTask, isSiteGenerator, isSplit, isUpscale, isModel3d, promptVariants, resolveGeneration, runInputRecord, runSettings, upscalerOf, upscalers, withGenerator } from '../graph.mjs';
import { applyLocalGraph, readCloudGraph, readCloudNode } from '../src/cloud-sync.mjs';
import { cardDatum, cardsFormat, cardType, hasLightCards, setCardDatum } from '../src/board-cards.mjs';
import { archivedCount, archiveFiles } from '../src/run-archive.mjs';
import { boardAuthor } from '../src/annotations.mjs';
import { placeRunOutput, placeRunText, replaceRunPreview, runOutputId, runSummary, terminalRun } from '../src/run-outputs.mjs';
import { startView } from '../src/output-placement.mjs';
import { copyLibrary, deleteBoardTemplate, importBoardTemplates, libraryCopied, readBoardTemplates, saveBoardTemplate } from '../src/board-templates.mjs';
import { boardRole, canEdit } from './access.mjs';
import { BoardChat } from './chat.mjs';
import { voiceHasSpace, voiceSignal } from './voice.mjs';
import { revisionOf, runBoardTool, toolByName } from './mcp-tools.mjs';
import { PngFrameLimitError, reframePng } from './png-frame.mjs';
import { pngSheet } from './split-image.mjs';
import { couldNotReduce, derivedKey, fallbackSides, fitsLimits, headerBytes, inspectImage, planReferences, referenceLimits, referenceProblem, resizeRecovery, sendsAsIs, sniffFormat, stillTooLarge, vectorizeCopyProblem } from './reference-prep.mjs';
import { falModel3d, model3dFile, model3dPoster, model3dRequest, storeGeneratedModel } from './model3d.mjs';
import { tripoClient } from './tripo.mjs';
import { meshyClient, meshyTooLarge } from './meshy.mjs';
import { meshyToolRequest, meshyToolSourceProblem, runMeshyTool } from './meshy-tools.mjs';
import { splitGlbParts } from '../src/glb-parts.mjs';
import { isMeshyTool, meshyToolTask, meshyToolOutputSettings } from '../src/meshy-tools.mjs';
import { falInput, falUpscale, nanoContent, nanoFrame, nanoUpscaleFrame, upscaleCost, upscaleEstimate, upscaleFactor, upscaleModels, upscaleRequest, upscaleSettings } from './upscale.mjs';
import { backupKey, expiredVersions, keyOf, listAll, pack, removedMany, restoreDocument, shownVersion, unpack, versionEvery, versionKey, versionMetadata, versionPrefixes } from './versions.mjs';
import { archivePrefix, perFile, readArchive, runsToMove, writeArchive } from './run-archive.mjs';
import { problemLevel } from './alerts.mjs';
import { compactionDue, diedWait, holds, lightAfter, megabytes, memoryEstimate, rebuild, staleEpoch, structCount, takeApart, urgentBytes, warnBytes, weigh, worthRebuilding } from './compact.mjs';
import { base64Bytes, callMemoryBytes, expectedOutputBytes, extractCallBytes, vectorizeRenderBytes, vectorizeTransferBytes, roomMemoryBudget, imageControlDownloadBytes, imageResponseCap, imageResponseLimit, maxImageResponseBytes, maxLayerResponseBytes, streamImageCallBytes, videoMemoryBytes, MemoryBudget, memoryBudgetFor, model3dMemoryBytes, queueWaitTimeout, requestBytes, roomBusy, upscaleOutputBytes } from './room-memory.mjs';

const chunkSize = 512 * 1024, maxAgentDeletes = 200, mocapTimeout = 14 * 60 * 1000, longestRun = 14 * 60 * 1000;
// The same bytes encodeStateAsUpdate() gives, written into `buffer` when they fit. Yjs by itself gathers them in buffers
// that double and then copies them together: 23 MiB for a document of 11, every few seconds on a busy board.
const wholeUpdate = (doc, buffer) => {
  const encoder = new UpdateEncoderV1(), out = encoder.restEncoder, gather = encoder.toUint8Array;
  out.cbuf = buffer;
  encoder.toUint8Array = () => out.bufs.length ? gather.call(encoder) : out.cbuf.subarray(0, out.cpos);
  return encodeStateAsUpdateV2(doc, undefined, encoder);
};
// A provider's own account of a failed call (gpt-image.mjs providerFailure) travels on its NanoError to the run record.
const withFailure = (read, failure) => { try { return read(); } catch (cause) { if (failure && cause instanceof NanoError) cause.failure = failure; throw cause; } };
const failureOf = cause => cause?.failure ? { failure: cause.failure } : {};
// What of it the board keeps, for everyone who can open the board to read. Whether a relay was used, how often a GPT call
// went out, and the data centre that took it (`ray`) tell whether OpenAI serves the place of the person who started the
// run (gpt-image.mjs relayFor), so only the owner's alert says that. A run refused for its region still says so: whoever
// started it has to know.
const boardFailure = ({ relay, relayLoc, ...failure }, gpt) => {
  if (gpt) { delete failure.attempts; delete failure.ray; }
  return failure;
};
// Why a run failed, as the owner's alerts sort it (cloud/alerts.mjs): the person's own doing or the site's.
const problemKind = (cause, job) => job?.queueTimedOut ? 'busy' : job?.timedOut ? 'timeout' : cause instanceof NanoError ? cause.kind : 'error';
const abortableDelay = (ms, signal) => new Promise((resolve, reject) => {
  if (signal.aborted) return reject(signal.reason);
  const stop = () => { clearTimeout(timer); reject(signal.reason); }, timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
  signal.addEventListener('abort', stop, { once: true });
});
// How long tabs show that someone's agent works on the board after its last tool call (src/BoardPresence.jsx agrees).
export const agentShownMs = 3 * 60 * 1000;
// One call every 4 seconds per tab, and one to everyone every 15 seconds; answers are accepted for two minutes.
const callGap = 4000, everyoneGap = 15000, callLife = 2 * 60 * 1000;
// What one connection may send at once. Presence is relayed to everyone as it arrives: a selection, a stroke in progress
// and Codex sharing together stay well under maxPresenceBytes. App messages (chat, voice signals, calls) are far smaller.
export const maxTabs = 8, maxPresenceBytes = 64 * 1024, maxAppMessage = 256 * 1024;
const presenceMessage = 1, peopleKey = 'people';
// y-partyserver keeps the presence IDs each connection controls in its state under this key.
const presenceIds = connection => connection.state?.__ypsAwarenessIds || [];
const coordinate = value => Number.isFinite(value) && Math.abs(value) <= 1e7;
const origin = 'nano-banana', mcpOrigin = 'mcp', restoreOrigin = 'restore', timestamp = () => new Date().toISOString();
const active = run => ['running', 'queued'].includes(run?.status);
// A prompt's image run: its calls are variants of one request (not images to upscale or turn into 3D, nor a description).
const variantRun = request => !request.upscale && !request.model3d && !request.describe && !request.video && !request.mocap && !request.extract && !request.vectorize && !request.layers && !request.imageControl;
// A run of variants sends only a few of its reserved calls at a time. Its reservations, how many calls it has sent and
// what they gave stay in the room's storage until they are settled, so a room that stops mid-run can refund the calls it
// never sent, and make those that are missing (run-restart.mjs); for that it also keeps the run's request.
const variantsKey = 'variants:reserved', keptRun = id => `run:${id}`, writerKey = 'doc:writer';
// Which size rules a run's references follow (cloud/reference-prep.mjs).
const referencePurpose = (request, gpt) => request.model3d ? 'model3d' : request.upscale ? 'upscale' : request.vectorize ? vectorizePurpose(request) : request.extract || request.layers ? 'extract' : request.imageControl ? 'imageControl' : request.describe ? 'describe' : gpt ? 'gptImage' : 'nanoBanana';
const model3dLimits = ({ resolved }) => resolved.provider === 'tripo' ? referenceLimits.tripoViews : resolved.views ? referenceLimits.model3dViews : referenceLimits.model3d;
// Inputs a mask made (GPT Image's base and mask, Nano Banana's marked copy) and the masked image itself carry `maskOf`,
// so a size message names that image and says to remove the mask before Resize.
const referenceInputs = request => {
  if (request.model3d) return request.images;
  const masked = request.images.find(image => image.mask), maskOf = masked && (masked.label || '');
  const tagged = request.images.map(image => masked && (image.mask || (masked.nodeId && image.nodeId === masked.nodeId)) ? { ...image, maskOf } : image);
  return [...tagged, ...(request.mask ? [{ asset: request.mask, ...(masked ? { maskOf } : {}) }] : [])];
};

export class BoardRoom extends YServer {
  static options = { hibernate: true };
  static callbackOptions = { debounceWait: 1000, debounceMaxWait: 5000 };
  nanoJobs = new Map(); nanoStarting = new Set(); agentAsks = new Map(); calls = new Map(); callTimes = new Map();
  memory = new MemoryBudget(); memoryFits = roomMemoryBudget; storedBytes = 0;
  // Pauses before a GPT call refused for its region is sent again; tests shorten them.
  retryDelays = forbiddenRetryDelays;
  // Waits between looks at a Nano Banana call that runs in the background; tests shorten them.
  pollDelays = backgroundPollDelays;
  // The pause before a call lost on the way to its provider is sent again.
  resendDelay = 1000;
  // How long a room that starts again waits for its tabs before it goes on with its runs; tests shorten it.
  restartDelay = restartDelay;
  // AIMoCap client options (cloud/mocap.mjs): poll intervals in ms and a fetch stand-in; tests set them.
  mocapOptions = {};
  // Who changed the board since the last save and since the last version, by display name.
  editedBy = { save: new Set(), version: new Set() };

  async onLoad() {
    let update = this.storedUpdate();
    if (!update) return;
    applyUpdate(this.document, update);
    this.fitMemory(update.length);
    const now = Date.now(), kv = this.ctx.storage.kv, { weight, light } = this.rebuildDue(update.length, now);
    if (!weight) return;
    // The attempt is on disk before the work starts: one that takes the room down is not repeated at its next start.
    // The board as it was stays among its versions, so a rebuild can be undone like any other change.
    kv.put('compact:at', now); kv.put('compact:trying', now);
    try {
      await this.ctx.storage.sync?.();
      await this.writeVersion(update, { reason: 'auto', stats: kv.get('doc:stats'), editors: [] }, now);
      update = null;
      if (light) await this.archiveRuns(now);
      this.compact(weight, light);
    } catch (cause) { console.error('Could not rebuild the board document:', cause); }
    kv.delete('compact:trying');
  }

  // The document's weight when it should be rebuilt now, while the room starts, and whether its cards then are light
  // (cloud/compact.mjs); no weight to leave it as it is.
  rebuildDue(storedBytes, now = Date.now()) {
    const kv = this.ctx.storage.kv, light = hasLightCards(this.document);
    if (!kv.get('compact:first')) kv.put('compact:first', now);
    if (kv.get('compact:trying')) {
      kv.delete('compact:trying'); kv.put('compact:hold', now + diedWait);
      this.tellOwner({ source: 'site', kind: 'compact_died', name: 'Пам’ять дошки', error: 'The rebuild of a board’s document did not finish: the room may have run out of memory. The next attempt is in a week.' });
    }
    return compactionDue({ storedBytes, light, sockets: this.ctx.getWebSockets().length, last: kv.get('compact:at'), hold: kv.get('compact:hold'), first: kv.get('compact:first'), oldTabsAt: light ? 0 : this.oldTabsAt(now), tabsAt: kv.get('tabs:at'), now },
      () => weigh(this.document, storedBytes));
  }

  // Replaces the loaded document with one rebuilt from its contents and raises the board's epoch. The old document is
  // let go before the new one is built, so both never share the room's memory; the stored one is untouched until the
  // new one has been checked against the contents, and is loaded again if anything is off.
  compact(before, light = hasLightCards(this.document)) {
    const kv = this.ctx.storage.kv, Shared = this.document.constructor, lightened = light && !hasLightCards(this.document);
    const renew = () => { this.document.awareness?.destroy(); this.document.destroy(); this.document = new Shared(); };
    const failed = cause => {
      console.error('Could not rebuild the board document:', cause);
      this.tellOwner({ source: 'site', kind: 'compact_failed', name: 'Пам’ять дошки', error: `A board’s document could not be rebuilt: ${String(cause?.message || cause).slice(0, 200)}` });
      return false;
    };
    let roots;
    try { roots = takeApart(this.document, { light }); } catch (cause) { return failed(cause); }
    renew();
    let update;
    const epoch = (kv.get('doc:epoch') || 0) + 1;
    try {
      rebuild(this.document, roots);
      if (!holds(this.document, roots)) throw new Error('The rebuilt document differs from the board.');
      update = encodeStateAsUpdate(this.document);
      this.ctx.storage.transactionSync(() => { this.storeUpdate(update); kv.put('doc:epoch', epoch); });
    } catch (cause) { renew(); applyUpdate(this.document, this.storedUpdate()); return failed(cause); }
    // Tabs attached through a rebuild (a board close to the limit does not wait for them) hold the old document. One
    // that cannot be told still has the old epoch in its state, which is checked on everything it sends.
    for (const connection of this.getConnections()) { try { this.turnAway(connection, epoch); } catch (cause) { console.error('Could not turn a tab away:', cause); } }
    const after = memoryEstimate(structCount(this.document), update.length);
    this.fitMemory(update.length);
    // Only a board the owner was warned about is worth a message, and a large one that became light, once; the rest are
    // rebuilt in silence.
    if (before.bytes >= (lightened ? warnBytes / 2 : warnBytes)) this.tellOwner({ source: 'notice', kind: 'board_compacted', name: 'Пам’ять дошки', error: `A board’s document was rebuilt without its edit history${lightened ? ', with light cards' : ''}: about ${megabytes(before.bytes)} → ${megabytes(after)} MiB in memory.`,
      facts: { records: `${before.structs} → ${structCount(this.document)}`, epoch } });
    return true;
  }

  // Old runs leave the document for files (cloud/run-archive.mjs). The files are written first: a room that stops in
  // between still has the runs, and writes them again. Says whether any left.
  async archiveRuns(now = Date.now()) {
    try {
      const moved = runsToMove(this.document, now), files = [];
      for (let index = 0; index < moved.length; index += perFile) files.push(await writeArchive(this.env.FILES, this.name, moved.slice(index, index + perFile), now + files.length));
      if (!files.length) return false;
      this.document.transact(() => {
        const runs = this.document.getMap('runs'), archive = this.document.getMap('archive');
        // One that changed meanwhile stays.
        for (const run of moved) if (runs.get(run.id) === run) runs.delete(run.id);
        for (const [file, entry] of files) archive.set(file, entry);
      }, 'archive');
      return true;
    } catch (cause) { console.error('Could not move old runs out of the board:', cause); return false; }
  }

  // Looked at with a save, at most once an hour, and like light cards only when no tab from before has been here for a
  // day: it would not show these runs.
  async archiveOld(now = Date.now()) {
    if (now - (this.archiveLooked || 0) < 60 * 60 * 1000) return false;
    if (!hasLightCards(this.document) && now - this.oldTabsAt(now) < lightAfter) return false;
    this.archiveLooked = now;
    return this.archiveRuns(now);
  }

  // The runs that have left the document, file by file, the newest first. A file that cannot be read is passed over.
  async *archivedRuns() {
    for (const { file } of archiveFiles(this.document).reverse()) {
      let runs = [];
      try { runs = await readArchive(this.env.FILES, this.name, file); }
      catch (cause) { console.error('Could not read old runs:', cause); }
      yield runs;
    }
  }

  // One of them for an agent that asks for it; null while the document has it.
  async archivedRun(id) {
    if (!this.document.getMap('runs').has(id)) for await (const runs of this.archivedRuns()) { const run = runs.find(run => run.id === id); if (run) return run; }
    return null;
  }

  // Generations share what the board's own document leaves of the room (room-memory.mjs): less as it grows, the usual
  // budget again once it is rebuilt. Calls already let in keep what they hold; the next ones wait for the new limit.
  fitMemory(storedBytes) {
    this.storedBytes = storedBytes;
    const fits = memoryBudgetFor(memoryEstimate(structCount(this.document), storedBytes));
    if (fits === this.memoryFits) return;
    this.memoryFits = this.memory.limit = fits;
    this.memory.drain();
  }

  // A tab that holds the document of an earlier epoch would merge all of its history back (cloud/compact.mjs): nothing
  // it sends is read, and it is told to open the board anew. A tab from before epochs does not know that message, and one
  // from before light cards could not read this board however often it opened it; the close code both know keeps them
  // from knocking while nobody looks at them, and the site asks to reload the page (src/UpdateNotice.jsx).
  turnAway(connection, epoch) {
    const known = !connection.state?.legacy && (connection.state?.cards || !hasLightCards(this.document));
    connection.setState(state => ({ ...state, stale: true, role: 'view' }));
    try { if (known) this.sendCustomMessage(connection, JSON.stringify({ type: 'renewed', epoch })); } catch {}
    try { connection.close(known ? 4410 : 4429, 'Board document renewed'); } catch {}
  }

  // When a tab was last on the board, noted at most every five minutes. A room that was stopped abruptly finds no
  // sockets at its next start; this is how it knows people were working a moment ago. `tabs:old` is the same for tabs of
  // a release from before light cards (cloud/compact.mjs lightAfter).
  tabSeen(now = Date.now()) {
    if (now - (this.tabsNoted || 0) < 5 * 60 * 1000) return;
    const kv = this.ctx.storage.kv;
    this.tabsNoted = now;
    if (now - (kv.get('tabs:at') || 0) >= 5 * 60 * 1000) kv.put('tabs:at', now);
    if (this.oldTabHere()) kv.put('tabs:old', now);
  }

  oldTabHere() { return [...this.getConnections()].some(({ state }) => !state?.cards); }

  // When a tab that cannot read light cards was last here: now, while one is attached, however long it has said nothing.
  oldTabsAt(now = Date.now()) {
    const kv = this.ctx.storage.kv;
    if (!kv.get('tabs:old') || this.oldTabHere()) kv.put('tabs:old', now);
    return kv.get('tabs:old');
  }

  // What the site owner should hear about this board (cloud/alerts.mjs); the message carries only the board's ID.
  tellOwner(problem) {
    this.ctx.waitUntil(Promise.resolve().then(() => this.directory().reportProblem({ ...problem, board: this.name })).catch(cause => console.error('Could not report a problem:', cause)));
  }

  // The first generation on a board that went a way round and finished: the owner hears once that this way works there.
  tellOnce(key, notice) {
    const kv = this.ctx.storage.kv;
    if (kv.get(key)) return;
    kv.put(key, Date.now());
    this.tellOwner({ source: 'notice', ...notice });
  }

  // Cloudflare stopped waiting for the call, and the background finished it. Later ones say so in the runs' own records
  // (`answer.background`).
  tellOfRescue({ polls, waited }) {
    this.tellOnce('slow:told', { kind: 'slow_call_finished', name: 'Повільна генерація', error: 'A generation Cloudflare stopped waiting for after 125 s was run again in the background and finished.', facts: { waited: `${waited} s`, looks: polls } });
  }

  // OpenAI refused the call for the place it came from, and took it from the site itself.
  tellOfRelay({ colo, loc }) {
    this.tellOnce('relay:told', { kind: 'relayed_call_finished', name: 'Відмова за регіоном', error: 'A generation OpenAI refused for the region it was sent from was sent again by the site itself and finished.', facts: { colo, loc } });
  }

  // The owner hears, at most once a day, of a board that takes half of what a room can hold and will not get smaller by
  // itself. One that the next quiet hour will rebuild is no news, unless it comes close to the limit first or its last
  // rebuild did not finish.
  warnOfSize(storedBytes, nodes, now = Date.now()) {
    const kv = this.ctx.storage.kv;
    if (memoryEstimate(structCount(this.document), storedBytes) < warnBytes || now - (kv.get('size:warned') || 0) < 24 * 60 * 60 * 1000) return;
    const weight = weigh(this.document, storedBytes), light = hasLightCards(this.document), helps = (!light || worthRebuilding(weight)) && now >= (kv.get('compact:hold') || 0);
    if (helps && weight.bytes < urgentBytes) return;
    kv.put('size:warned', now);
    this.tellOwner({ source: 'warning', kind: 'board_size', name: 'Пам’ять дошки', error: `A board takes about ${megabytes(weight.bytes)} MiB of the 128 MiB a room has. ${helps ? `It will be rebuilt ${light ? '' : 'with light cards and '}without its edit history when its room next starts.` : 'The site cannot make it smaller: start a new board for new work, or delete what is no longer needed.'}`,
      facts: { nodes, records: weight.structs, history: `${Math.round(100 * weight.dead / Math.max(1, weight.structs))}%`, storedMiB: megabytes(storedBytes) } });
  }

  // Writes the document's bytes in chunks; the caller holds the storage transaction. A value is stored before put() is
  // over, with all of the buffer behind it, so the chunks take turns in a buffer of their own.
  storeUpdate(update) {
    const kv = this.ctx.storage.kv, count = Math.ceil(update.length / chunkSize), stored = kv.get('doc:count') || 0;
    let chunk;
    for (let i = 0; i < count; i++) {
      const bytes = update.subarray(i * chunkSize, (i + 1) * chunkSize);
      if (bytes.length === chunkSize) (chunk ||= new Uint8Array(chunkSize)).set(bytes);
      kv.put(`doc:${i}`, bytes.length === chunkSize ? chunk : bytes.slice());
    }
    for (let i = count; i < stored; i++) kv.delete(`doc:${i}`);
    kv.put('doc:count', count);
  }

  // The board as it is now. Its runs are the stored ones: they may be replaced, never changed in place.
  board() { return readCloudGraph(this.document, undefined, { sharedRuns: true }); }

  // The document as last saved, or null for a new board.
  storedUpdate() {
    const kv = this.ctx.storage.kv;
    const count = kv.get('doc:count') || 0;
    if (!count) return null;
    const chunks = [];
    let size = 0;
    for (let i = 0; i < count; i++) {
      const chunk = kv.get(`doc:${i}`);
      if (!(chunk instanceof Uint8Array)) throw new Error('Incomplete board snapshot.');
      chunks.push(chunk);
      size += chunk.length;
    }
    const update = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { update.set(chunk, offset); offset += chunk.length; }
    return update;
  }

  async onStart(props) {
    await super.onStart(props);
    const kv = this.ctx.storage.kv;
    // Of two values set apart from each other Yjs keeps the one from the higher client ID. Each start of the room takes a
    // higher one than the last, so what it wrote before it stopped, brought back late by a tab, never replaces what it
    // has written since.
    kv.put(writerKey, this.document.clientID = (kv.get(writerKey) ?? Math.floor(Math.random() * 2 ** 31)) + 1);
    for (const name of kv.get('version:editors') || []) this.editedBy.version.add(name);
    // A board stored before versions began gets its first one soon after it opens.
    if (kv.get('doc:count') && !kv.get('version:at') && !await this.ctx.storage.getAlarm()) await this.ctx.storage.setAlarm(Date.now() + 5000);
    // A person's edits arrive with their connection as the origin.
    this.document.on('update', (update, from) => { if (from?.state?.name) this.edited(from.state.name); });
    // Edits from here on reach connected people. The runs this room was making when it stopped go on, or end here. They are
    // found from storage rather than the board, which may have been saved before a run began.
    for (const id of Object.keys(kv.get(variantsKey) || {})) if (!this.nanoJobs.has(id) && !this.restartRun(id)) this.ctx.waitUntil(this.releaseUnsent(id));
    this.endLostRuns();
    // A board made before custom nodes belonged to boards copies the old team library the first time it opens.
    if (!libraryCopied(this.document)) {
      try { copyLibrary(this.document, await this.directory().libraryFor(this.name), 'library'); }
      catch (cause) { console.error('Could not copy the custom node library:', cause); }
    }
    const sizing = this.recordSizes();
    if (sizing) this.ctx.waitUntil(sizing.catch(cause => console.error('Could not read image sizes:', cause)));
  }

  // The Worker admitted this person and set their role. A viewer's document updates are ignored; their presence still syncs.
  onConnect(connection, ctx) {
    const role = ctx.request.headers.get('x-concept-graph-role'), email = ctx.request.headers.get('x-concept-graph-email');
    let name = null;
    try { name = decodeURIComponent(ctx.request.headers.get('x-concept-graph-name') || '') || null; } catch {}
    // A tab says which of the board's documents it holds (cloud/compact.mjs); one from before epochs says nothing.
    const kv = this.ctx.storage.kv, epoch = kv.get('doc:epoch') || 0, params = new URL(ctx.request.url).searchParams, given = params.get('epoch');
    if (given === null) connection.setState(state => ({ ...state, legacy: true }));
    // It also says that it can read light cards (src/board-cards.mjs).
    const cards = Number(params.get('cards')) >= cardsFormat;
    if (cards) connection.setState(state => ({ ...state, cards }));
    if (staleEpoch(given, epoch) || (!cards && hasLightCards(this.document))) { this.turnAway(connection, epoch); return; }
    this.tabSeen();
    if (!cards) kv.put('tabs:old', Date.now());
    // One person keeps at most maxTabs tabs on a board, so one account cannot fill the room with connections. The newest
    // tab wins: a tab that died without closing never locks its owner out, and the tab that lost its place stops (4429).
    const tabs = [...this.getConnections()].filter(item => item.id !== connection.id && item.state?.email === email).sort((a, b) => (a.state.at || 0) - (b.state.at || 0));
    // A tab already on its way out may still be listed; closing it again must never keep the new tab from connecting.
    for (const old of tabs.slice(0, Math.max(0, tabs.length - maxTabs + 1))) { try { old.close(4429, 'Too many tabs'); } catch {} }
    connection.setState(state => ({ ...state, role: ['owner', 'edit', 'view'].includes(role) ? role : 'view', email, name, color: ctx.request.headers.get('x-concept-graph-color'), at: Date.now() }));
    super.onConnect(connection, ctx);
    // `person` is this person's number on the board: chat authors and agents carry it instead of an email.
    this.sendCustomMessage(connection, JSON.stringify({ type: 'access', role: connection.state.role, person: this.person(email), epoch }));
    // A tab that opens while someone's agent works here sees it at once, not only after the agent's next call.
    for (const activity of this.recentAgents()) this.sendCustomMessage(connection, JSON.stringify(activity));
  }

  // People's AI agents (MCP) working on this board right now: kept in memory only, since it matters for minutes. Each
  // tool call refreshes it; tabs hear of it at most every 20 seconds per person and drop it after agentShownMs.
  recentAgents(now = Date.now()) {
    this.agents ??= new Map();
    for (const [email, activity] of this.agents) if (now - activity.at > agentShownMs) this.agents.delete(email);
    return [...this.agents.values()].map(({ sent, ...activity }) => activity);
  }
  agentWorked(user, tool, now = Date.now()) {
    this.recentAgents(now);
    const previous = this.agents.get(user.email), sent = previous?.sent || 0;
    const activity = { type: 'agent-activity', person: this.person(user.email), name: user.name, color: user.color, tool, at: now };
    const announce = !previous || now - sent >= 20000;
    this.agents.set(user.email, { ...activity, sent: announce ? now : sent });
    if (announce) this.broadcastCustomMessage(JSON.stringify(activity));
  }

  isReadOnly(connection) { return !canEdit(connection.state?.role); }

  // Emails stay on the server. People on a board tell each other apart by a number that stays theirs on this board:
  // chat authors, agents at work and each tab's own `person` carry it.
  person(email) {
    if (!email) return null;
    const kv = this.ctx.storage.kv, people = this.people ||= kv.get(peopleKey) || {};
    if (!people[email]) { people[email] = Object.keys(people).length + 1; kv.put(peopleKey, people); }
    return people[email];
  }

  // Viewers send presence and app messages too, so both are bounded before anything is parsed or relayed.
  onMessage(connection, message) {
    if (connection.state?.stale) return;
    this.tabSeen();
    if (typeof message === 'string') { if (message.length > maxAppMessage) return; }
    else {
      const bytes = message instanceof ArrayBuffer ? new Uint8Array(message) : new Uint8Array(message.buffer, message.byteOffset, message.byteLength);
      if (bytes[0] === presenceMessage && bytes.byteLength > maxPresenceBytes) return;
    }
    return super.onMessage(connection, message);
  }

  // Worker RPC after the owner changes sharing: everyone connected gets their new role at once, and people who lost
  // access are disconnected.
  async refreshAccess() {
    const access = await this.directory().roomAccess(this.name), members = new Map(access?.members || []);
    for (const connection of this.getConnections()) {
      const { email, role } = connection.state || {}, next = boardRole(access, email, members.get(email));
      if (next === role) continue;
      this.sendCustomMessage(connection, JSON.stringify({ type: 'access', role: next }));
      if (next) connection.setState(state => ({ ...state, role: next }));
      else connection.close(4403, 'Access removed');
    }
  }

  // Worker RPC when someone the board is closed to asks for access, or a viewer asks to edit: the owner, if they are here, is told at once.
  accessRequested({ name, email, role } = {}) {
    for (const connection of this.getConnections()) if (connection.state?.role === 'owner') this.sendCustomMessage(connection, JSON.stringify({ type: 'access-request', name: name || null, email, ...(role === 'edit' ? { role } : {}) }));
  }

  // Images placed before sizes were recorded (and uploads from older tabs) learn their pixel size from the start of their
  // file, so large ones show their 2K, 4K or 8K badge. Files whose size cannot be read are not tried again.
  // Returns null when every image already has its size, so nothing keeps the room awake.
  recordSizes() {
    const kv = this.ctx.storage.kv, skipped = new Set(kv.get('pixels:skipped') || []), nodes = this.document.getMap('nodes'), missing = [];
    for (const [id, node] of nodes) {
      if (!node?.get || cardType(node) !== 'image' || cardDatum(node, 'pixels')) continue;
      const asset = cardDatum(node, 'asset');
      if (typeof asset === 'string' && assetPattern.test(asset) && !skipped.has(asset)) missing.push([id, asset]);
    }
    return missing.length ? this.readSizes(missing, skipped) : null;
  }

  async readSizes(missing, skipped) {
    const kv = this.ctx.storage.kv, nodes = this.document.getMap('nodes'), sizes = new Map(), assets = [...new Set(missing.map(([, asset]) => asset))];
    for (let index = 0; index < assets.length; index += 20) {
      await Promise.all(assets.slice(index, index + 20).map(async asset => {
        try {
          const object = await this.env.FILES.get(`assets/${asset}`, { range: { offset: 0, length: 256 * 1024 } });
          const size = object && imageSize(new Uint8Array(await object.arrayBuffer()));
          sizes.set(asset, size?.width > 0 && size?.height > 0 ? { width: size.width, height: size.height } : null);
        } catch { sizes.set(asset, null); }
      }));
    }
    this.document.transact(() => {
      for (const [id, asset] of missing) {
        const node = nodes.get(id);
        if (sizes.get(asset) && node?.get && !cardDatum(node, 'pixels')) setCardDatum(node, 'pixels', sizes.get(asset));
      }
    }, 'pixels');
    const failed = assets.filter(asset => !sizes.get(asset));
    if (failed.length) kv.put('pixels:skipped', [...skipped, ...failed].slice(-2000));
  }

  edited(name) { if (typeof name === 'string' && name) { this.editedBy.save.add(name); this.editedBy.version.add(name); } }

  sendAway() {
    for (const job of this.nanoJobs.values()) job.controller?.abort?.();
    for (const connection of this.getConnections()) {
      this.sendCustomMessage(connection, JSON.stringify({ type: 'deleted' }));
      connection.close(4404, 'Board deleted');
    }
  }

  // Worker RPC after the owner deletes the board: everyone is sent away. The board stays stored, in the trash, for 30 days.
  async trash() {
    this.sendAway();
    await this.onSave();
  }

  // Worker RPC when a board leaves the trash for good: the stored document, its versions and old runs are erased. Daily backups
  // expire on their own (a bucket lifecycle rule), and nothing can remove them sooner.
  async destroy() {
    this.deleted = true;
    this.sendAway();
    await this.saving;
    await this.ctx.storage.deleteAll();
    const keys = (await Promise.all([versionPrefixes(this.name)[0], archivePrefix(this.name)].map(prefix => listAll(this.env.FILES, prefix)))).flat().map(object => object.key);
    for (let index = 0; index < keys.length; index += 1000) await this.env.FILES.delete(keys.slice(index, index + 1000));
  }

  // Saves are written one at a time. One that has not begun takes in every edit made before it does, so all who ask for
  // a save meanwhile share it.
  onSave() {
    if (this.deleted) return Promise.resolve();
    if (this.nextSave) return this.nextSave;
    const saving = this.nextSave = (this.saving || Promise.resolve()).then(() => { this.nextSave = null; return this.saveSnapshot(); });
    this.saving = saving.catch(() => {});
    return saving;
  }

  // The last version is taken once edits stop; a board opened for the first time since versions began gets its first.
  // While something generates the alarm only looks after the runs (watchRuns); the version waits until they are over.
  async onAlarm() {
    if (this.deleted) return;
    this.endLostRuns();
    if (this.nanoJobs.size) await this.watchRuns();
    else await this.onSave();
  }

  // A buffer with a little to spare over the last save. The next save takes the same one while it is still there: V8 puts
  // off collecting tens of MiB of old buffers, and a board of 11 MiB leaves one with every save. Saves never overlap, so
  // none writes over bytes another still reads.
  saveBuffer() {
    const kept = this.lastBuffer?.deref();
    if (kept?.length >= this.storedBytes + 32 * 1024) return kept;
    const buffer = new Uint8Array(Math.ceil(this.storedBytes * 1.02) + 64 * 1024);
    this.lastBuffer = new WeakRef(buffer);
    return buffer;
  }

  async saveSnapshot() {
    const kv = this.ctx.storage.kv, update = wholeUpdate(this.document, this.saveBuffer());
    const stats = { nodes: this.document.getMap('nodes').size, ...boardStats(this.document) }, updatedAt = new Date().toISOString();
    // A large deletion keeps the board as it was a moment ago; a restore has kept it already.
    const previous = kv.get('doc:stats'), removers = [...this.editedBy.save];
    const before = !this.restoring && previous && removedMany(previous.nodes, stats.nodes) ? this.storedUpdate() : null;
    this.editedBy.save.clear();
    this.ctx.storage.transactionSync(() => {
      this.storeUpdate(update);
      kv.put('doc:stats', stats);
      kv.put('version:editors', [...this.editedBy.version]);
      this.noteCalls();
    });
    this.fitMemory(update.length);
    this.warnOfSize(update.length, stats.nodes);
    if (before) {
      try { await this.writeVersion(before, { reason: 'before-delete', stats: previous, editors: [...this.editedBy.version], by: removers, removed: previous.nodes - stats.nodes }); }
      catch (cause) { console.error('Could not keep the board before a large deletion:', cause); }
    }
    // The board is stored before old runs leave it, so nothing waits for their files; without them it is stored once more.
    if (await this.archiveOld()) return this.saveSnapshot();
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', update))].map(byte => byte.toString(16).padStart(2, '0')).join('');
    try { await this.keepVersion(update, hash, stats); }
    catch (cause) { console.error('Could not keep a board version:', cause); }
    if (hash === kv.get('directory:hash')) return;
    await this.directory().updateBoardStats(this.name, { imageCount: stats.imageCount, covers: stats.covers, updatedAt });
    kv.put('directory:hash', hash);
  }

  // A version at most every ten minutes while the board changes; an alarm takes the last one after edits stop.
  async keepVersion(update, hash, stats) {
    const kv = this.ctx.storage.kv, now = Date.now();
    if (hash === kv.get('version:hash')) return;
    const due = (kv.get('version:at') || 0) + versionEvery;
    if (now < due) {
      if (!await this.ctx.storage.getAlarm()) await this.ctx.storage.setAlarm(due);
      return;
    }
    const editors = [...this.editedBy.version];
    await this.writeVersion(update, { reason: 'auto', stats, editors }, now);
    for (const name of editors) this.editedBy.version.delete(name);
    kv.put('version:at', now); kv.put('version:hash', hash); kv.put('version:editors', [...this.editedBy.version]);
  }

  async writeVersion(update, meta, at = Date.now()) {
    const body = await pack(update), customMetadata = versionMetadata(meta), kv = this.ctx.storage.kv;
    const key = versionKey(this.name, at, meta.reason);
    await this.env.FILES.put(key, body, { customMetadata });
    // The day's first version is also its backup, which the bucket lock keeps from being deleted or overwritten.
    const backup = backupKey(this.name, at);
    if (kv.get('backup:last') !== backup) {
      try { await this.env.FILES.put(backup, body, { customMetadata: { ...customMetadata, copy: key.split('/').pop() } }); }
      catch (cause) { console.error('Could not write the daily backup:', cause); }
      kv.put('backup:last', backup);
    }
    if (at - (kv.get('version:pruned') || 0) >= 60 * 60 * 1000) {
      kv.put('version:pruned', at);
      try {
        const entries = (await listAll(this.env.FILES, versionPrefixes(this.name)[0])).map(object => ({ key: object.key, version: shownVersion(object) })).filter(entry => entry.version);
        const doomed = expiredVersions(entries.map(({ key, version }) => ({ key, at: Date.parse(version.at), reason: version.reason })), at);
        for (let index = 0; index < doomed.length; index += 1000) await this.env.FILES.delete(doomed.slice(index, index + 1000));
      } catch (cause) { console.error('Could not remove old board versions:', cause); }
    }
  }

  // Cloudflare Images through the IMAGES binding (5,000 transformations a month on the free plan).
  async transformImage(bytes, transform, format) {
    const stream = new ReadableStream({ start(controller) { controller.enqueue(bytes); controller.close(); } });
    const result = await this.env.IMAGES.input(stream).transform(transform).output({ format, ...(format === 'image/jpeg' ? { quality: 95 } : {}) });
    return readBody(result.response(), MAX_IMAGE_BYTES);
  }

  // A stack must align to its input. Upscales can keep the provider frame if its unexpected ratio cannot be corrected.
  async cutBack(image, plan, source, strict = false) {
    const size = imageSize(image.bytes), content = size && nanoContent(plan, source, size);
    if (!content) return image;
    if (content.width === size.width && content.height === size.height) return image;
    try {
      let bytes = image.format === 'png' ? await reframePng(image.bytes, content, MAX_IMAGE_BYTES) : null;
      if (!bytes && this.env.IMAGES) bytes = await this.transformImage(image.bytes, {
        trim: { top: content.top, left: content.left, bottom: size.height - content.top - content.height, right: size.width - content.left - content.width },
      }, image.format === 'png' ? 'image/png' : 'image/jpeg');
      if (!bytes) throw new Error('Unsupported PNG crop.');
      const format = imageFormat(bytes);
      return { bytes, format, contentType: imageTypes[format] };
    } catch (cause) {
      if (strict && (cause instanceof PngFrameLimitError || cause?.status === 413)) throw imageResponseTooLarge();
      if (strict) throw new NanoError('upstream', 'Could not align the output to the source image.');
      console.error('Could not cut the output back to its source shape:', cause); return image;
    }
  }

  // Worker RPC: the board's versions, newest first. A daily backup shows once the version it copies is gone.
  async listVersions() {
    const objects = (await Promise.all(versionPrefixes(this.name).map(prefix => listAll(this.env.FILES, prefix)))).flat();
    const names = new Set(objects.map(object => object.key.split('/').pop()));
    return objects.filter(object => !names.has(object.customMetadata?.copy)).map(shownVersion).filter(Boolean).sort((a, b) => b.at.localeCompare(a.at));
  }

  // Worker RPC for someone who may edit. The board as it is now is kept first, so a restore can be undone the same way.
  async restoreVersion({ id, user }) {
    const key = keyOf(this.name, id), object = key && await this.env.FILES.get(key);
    if (!object) return { error: 'Version not found.', status: 404 };
    const snapshot = new Doc();
    try {
      try { applyUpdate(snapshot, await unpack(new Uint8Array(await object.arrayBuffer()))); }
      catch (cause) { console.error('Could not read a board version:', key, cause); return { error: 'This version could not be read.', status: 500 }; }
      // Runs that have left the document since that version do not come back into it. Their files are read first: what
      // people change meanwhile is still kept below.
      const archived = new Set();
      for await (const runs of this.archivedRuns()) for (const run of runs) archived.add(run.id);
      await this.saving;
      const stats = { nodes: this.document.getMap('nodes').size, ...boardStats(this.document) };
      try { await this.writeVersion(encodeStateAsUpdate(this.document), { reason: 'before-restore', stats, editors: [user.name], by: [user.name] }); }
      catch (cause) { console.error('Could not keep the board before a restore:', cause); return { error: 'Could not keep the current board before restoring. Try again.', status: 503 }; }
      const changed = restoreDocument(this.document, snapshot, restoreOrigin, archived);
      this.edited(user.name);
      this.restoring = true;
      try { await this.onSave(); } finally { this.restoring = false; }
      const version = shownVersion(object);
      this.broadcastCustomMessage(JSON.stringify({ type: 'restored', by: user.name, at: version?.at }));
      return { restored: { id, at: version?.at, changed } };
    } finally { snapshot.destroy(); }
  }

  async onClose(connection, code, reason, wasClean) {
    // After hibernation the room may have no awareness state to remove; tell peers this voice socket is gone anyway.
    if (Number.isSafeInteger(connection.state?.voiceId)) this.broadcastCustomMessage(JSON.stringify({ type: 'voice-left', from: connection.state.voiceId }));
    super.onClose(connection, code, reason, wasClean);
    if (!connection.state?.stale && !this.deleted) {
      this.ctx.storage.kv.put('tabs:at', Date.now());
      if (!connection.state?.cards) this.ctx.storage.kv.put('tabs:old', Date.now());
    }
    for (const ask of [...this.agentAsks.values()]) if (ask.connection === connection.id) ask.done({ error: 'The board in your browser was closed before it answered.' });
    if (this.deleted) return;
    // A tab that was turned away changed nothing, however often it knocks.
    if (connection.state?.stale) return;
    // y-partyserver 2.2 debounces saves but does not flush them on close.
    if (![...this.getConnections()].some(item => item.id !== connection.id)) await this.onSave();
  }

  directory() { return this.env.Directory.get(this.env.Directory.idFromName('boards')); }

  // Records a run's reservations, how many of its calls have been sent and what they gave; null forgets the run.
  trackVariants(id, fields) {
    const kv = this.ctx.storage.kv, open = { ...kv.get(variantsKey) };
    if (fields) open[id] = { ...open[id], ...fields }; else { delete open[id]; kv.delete(keptRun(id)); }
    if (Object.keys(open).length) kv.put(variantsKey, open); else kv.delete(variantsKey);
  }

  // Stored before a call is sent, so a restart never refunds one that was. Two images may get ready in the other order, so
  // the count only goes up.
  trackStarted(id, index) {
    const started = this.ctx.storage.kv.get(variantsKey)?.[id]?.started || 0;
    if (index >= started) this.trackVariants(id, { started: index + 1 });
  }

  // Together with the board as it is stored, what its running calls have given: a room that starts again needs both to
  // agree, or it would make an image twice or leave one out.
  noteCalls() {
    for (const { run, results, kept } of this.nanoJobs.values()) if (kept && results) {
      const finished = finishedCalls(results);
      if (Object.keys(finished).length) this.trackVariants(run.id, { results: finished });
    }
  }

  // What a room that starts again needs to go on with this run. One that cannot be stored just ends as interrupted.
  keepRun({ controller, next, ...job }) {
    try { this.ctx.storage.kv.put(keptRun(job.run.id), { version: keptVersion, ...job }); return true; }
    catch (cause) { console.error('Could not keep a run for a restart:', cause); return false; }
  }

  // Goes on with a run this room was making when it stopped, or says that it cannot. The attempt is stored before the
  // work starts, so a run that takes the room down is not made again for ever.
  restartRun(id) {
    const kv = this.ctx.storage.kv, tracked = kv.get(variantsKey)?.[id], kept = kv.get(keptRun(id)), restarts = (tracked?.restarts || 0) + 1;
    if (!tracked || kept?.version !== keptVersion || terminalRun(this.document.getMap('runs').get(id)?.status)) return false;
    if (restarts > maxRestarts || Date.now() - Date.parse(kept.run.createdAt) > restartWithin) return false;
    this.trackVariants(id, { restarts });
    const { version, ...stored } = kept, job = { ...stored, controller: new AbortController(), next: 0, kept: true, answerNote: { restarts } };
    this.nanoJobs.set(id, job);
    this.ctx.waitUntil(this.watchRuns());
    this.ctx.waitUntil(this.goOn(job));
    return true;
  }

  async goOn(job) {
    const { run: { id } } = job, runs = this.document.getMap('runs');
    await new Promise(resolve => setTimeout(resolve, this.restartDelay));
    const current = runs.get(id), plan = restartPlan(job, this.ctx.storage.kv.get(variantsKey)?.[id], current?.outputIds);
    // Calls count as sent anew from here: those lost so far are in `lost`.
    this.trackVariants(id, { lost: plan.lost, started: 0 });
    Object.assign(job, plan);
    // Cancelled while it waited, or finished after all, as a tab knew: what is left is to settle it.
    if (terminalRun(current?.status)) job.controller.abort();
    else {
      const run = { ...(current || job.run) }, finished = plan.results.length - plan.order.length;
      if (run.variantsStarted !== undefined) run.variantsStarted = finished * (job.request.imageControl ? job.request.count : 1);
      this.document.transact(() => runs.set(id, run), origin);
      job.run = run;
    }
    await this.runNano(job);
  }

  // While something generates the room has an alarm close by. Should it be stopped, the alarm starts it again, and the
  // runs with it, even when nobody has the board open.
  async watchRuns() {
    try {
      const next = Date.now() + watchEvery, at = await this.ctx.storage.getAlarm();
      if (!at || at > next) await this.ctx.storage.setAlarm(next);
    } catch (cause) { console.error('Could not set an alarm for a run:', cause); }
  }

  // Runs the board shows as going while this room is not making them: cut off when it stopped, or brought back by a tab
  // after the room had already given them up.
  endLostRuns() {
    for (const run of [...this.document.getMap('runs').values()]) {
      if (isSiteGenerator(run?.provider) && active(run) && !this.nanoJobs.has(run.id)) this.writeRun(run.id, { status: 'failed', error: interruptedError, count: run.outputIds?.length || 0 }, 'interrupted');
    }
  }

  // For a run this room will not go on with: calls it never sent settle at nothing, finished ones at what they gave; a call
  // sent and never heard of keeps its estimate, since the provider may have billed it.
  async releaseUnsent(id) {
    const tracked = this.ctx.storage.kv.get(variantsKey)?.[id];
    if (!tracked) return;
    try {
      const settled = settledCalls(tracked);
      if (settled.length) await this.directory().settleNanoMany(settled);
      this.trackVariants(id, null);
    } catch (cause) { console.error('Could not settle the calls of an interrupted run:', cause); }
  }

  // Only an active run changes, so a cancellation or failure written by someone else is never undone.
  // A run that has ended folds its slideshow into its card, as every generator's results do (foldRunGroup in graph.mjs).
  foldRun(id) {
    this.document.transact(() => {
      const before = this.board(), graph = { ...before, groups: before.groups.map(group => ({ ...group })) };
      const run = this.document.getMap('runs').get(id);
      const groups = run?.task === layersTask ? graph.groups.filter(group => group.id.startsWith(`${id}-layers-`)).map(group => ({ autoGroupId: group.id })) : [run];
      const changed = groups.map(group => foldRunGroup(graph, group));
      if (changed.includes(true)) applyLocalGraph(this.document, graph, before, origin);
    }, origin);
  }

  writeRun(id, fields, problem) {
    const runs = this.document.getMap('runs'), run = runs.get(id);
    if (!run || terminalRun(run.status)) return;
    // Why a run failed on what only the owner can put right is for the owner alone (nano-banana.mjs ownersProblem); the
    // board keeps how many of its calls did.
    const { failure: facts, ...rest } = fields, owners = !!fields.error && ownersProblem(problem), failure = facts && !owners && boardFailure(facts, run.provider === generators.gptImage);
    if (owners) rest.error = `${/^\d+ of \d+ [^:]+: /.exec(fields.error)?.[0] || ''}${[undefined, 'describe'].includes(run.task) ? unavailableModel : unavailable}`;
    this.document.transact(() => runs.set(id, { ...run, finishedAt: timestamp(), ...rest, ...(failure && Object.keys(failure).length ? { failure } : {}) }), origin);
    if (fields.error && isSiteGenerator(run.provider)) this.reportProblem(run, fields, problem);
  }

  // The owner hears of a failure that is not the person's own doing; the Directory gathers them from every board.
  reportProblem(run, fields, kind = 'error') {
    if (!problemLevel(kind)) return;
    if (ownersProblem(kind)) console.error('For the site owner:', run.model || run.provider, fields.error, JSON.stringify(fields.failure || {}));
    const problem = { source: 'generation', kind, name: [run.task, run.model].filter(Boolean).join(' · ') || run.provider, error: fields.error, facts: fields.failure, board: this.name, run: run.id, person: run.by?.name };
    this.ctx.waitUntil(Promise.resolve().then(() => this.directory().reportProblem(problem)).catch(cause => console.error('Could not report a problem:', cause)));
  }

  // The person's latest edits travel over their socket and can arrive after this request; wait briefly for them.
  caughtUp(client, clock, wait = 5000) {
    const ready = () => !Number.isSafeInteger(client) || getState(this.document.store, client) >= clock;
    if (ready()) return true;
    return new Promise(resolve => {
      const check = () => { if (ready()) done(true); };
      const done = value => { clearTimeout(timer); this.document.off('update', check); resolve(value); };
      const timer = setTimeout(() => done(ready()), wait);
      this.document.on('update', check);
    });
  }

  // Worker RPC for a signed-in person on the allowed list. Reserves their quota, puts the run on the board and returns;
  // the paid call continues in the background (waitUntil keeps the room alive for up to 15 minutes). `settings` says the
  // request comes from a page that shows generation settings (agents always do); `languages` is its Accept-Language.
  async startNano({ nodeId, generator, view, client, clock, requester, settings: knowsSettings = false, languages, siteOrigin, via = 'browser' }) {
    if (generator !== undefined && !isSiteGenerator(generator)) return { error: 'Choose a site generator.', status: 400 };
    if (!await this.caughtUp(client, clock)) return { error: 'Your latest edits have not reached the board yet. Try again in a moment.', status: 409 };
    const saved = this.board(), target = saved.nodes.find(item => item.id === nodeId);
    if (isPose(target)) return { error: browserPreprocessorMessage, status: 400 };
    const retopo = isRetopo(target), tool = isMeshyTool(target), mocap = isMocap(target), model3d = isModel3d(target) || retopo || tool, video = isVideo(target), vectorize = isVectorize(target), extract = isExtract(target), layers = isLayers(target), control = isImageControl(target), special = isUpscale(target) || model3d || mocap || video || extract || vectorize || layers || control;
    const graph = generator === undefined || special ? saved : withGenerator(saved, nodeId, generator), node = graph.nodes.find(item => item.id === nodeId);
    if (node?.data.objectEdit && node.data.generator !== generators.nanoBanana) return { error: objectEditNanoOnly, status: 400 };
    const gpt = !special && node?.data.generator === generators.gptImage, name = mocap ? 'Mocap' : video ? 'Video generation' : model3d ? '3D generation' : extract ? 'Extract' : vectorize ? 'Vectorize' : layers ? 'Layers' : control ? 'ControlNet' : gpt ? isDescribe(node) ? 'GPT' : 'GPT Image' : isDescribe(node) ? 'Gemini' : 'Nano Banana';
    const settings = gpt ? gptImageSettings(this.env) : nanoSettings(this.env);
    // Older pages omit the provider; new clicks carry it independently of subsequent changes to the default.
    const fal = video || extract || vectorize || control || (isUpscale(node) && upscalerOf(node) !== upscalers.nanoBanana);
    // Mocap runs on the site's AIMoCap key under the per-person 3D access.
    if (mocap && !this.env.AIMOCAP_API_KEY?.trim?.()) return { error: 'Mocap isn’t set up on this site. Ask the site owner to add an AIMoCap key.', status: 503 };
    if (!model3d && !mocap && (fal ? !upscaleSettings(this.env).fal : !settings.configured)) return { error: video || extract || vectorize || control ? `${name} isn’t set up on this site. Ask the site owner to add a fal.ai key.` : fal ? 'Topaz and SeedVR2 aren’t set up on this site yet. Choose Nano Banana, or ask the site owner to add a fal.ai key.' : `${name} isn’t set up on this site.`, status: 503 };
    if (video ? !await this.directory().videoAllowed(requester.email) : model3d || mocap ? !await this.directory().model3dAllowed(requester.email) : !await this.directory().nanoAllowed(requester.email)) return { error: video ? 'Video generation isn’t available for your account. Ask a site admin for access.' : mocap ? 'Mocap uses 3D access, which your account doesn’t have yet. Ask a site admin for access.' : model3d ? '3D generation isn’t available for your account. Ask a site admin for access.' : `${name} is not available for your account. Ask a site admin for access.`, status: 403 };
    const provider = gpt ? generators.gptImage : generators.nanoBanana, key = JSON.stringify([nodeId, special ? null : provider]);
    const busy = () => this.nanoStarting.has(key) || [...this.document.getMap('runs').values()].some(run => run?.nodeId === nodeId && active(run) && (special || ['upscale', 'model3d', retopoTask, meshyToolTask, mocapTask, 'video', 'extract', vectorizeTask, layersTask, poseTask, controlnetTask].includes(run.task) || run.provider === provider));
    if (busy()) return { error: 'This prompt is already generating.', status: 409 };
    this.nanoStarting.add(key);
    try {
      // Freeze the input assets for run history before reserving anything.
      let request, inputs;
      try {
        request = mocap ? mocapRequest(graph, nodeId) : video ? videoRequest(graph, nodeId) : retopo ? retopoRequest(graph, nodeId, this.model3dApis()) : tool ? meshyToolRequest(graph, nodeId, this.model3dApis()) : model3d ? model3dRequest(graph, nodeId, this.model3dApis())
          : isUpscale(node) ? upscaleRequest(graph, nodeId) : extract ? extractRequest(graph, nodeId) : vectorize ? vectorizeRequest(graph, nodeId) : layers ? nanoLayersRequest(graph, nodeId) : control ? imageControlRequest(graph, nodeId) : !isDescribe(node) && gpt ? gptImagePrompt(graph, nodeId) : nanoEditPrompt(graph, nodeId);
        inputs = runInputRecord(graph, nodeId);
      }
      catch (cause) { return { error: cause.message, status: 400 }; }
      // Rodin uses the fal key. Spending and key pauses follow the key, not the model name.
      const payer = mocap ? 'aimocap' : model3d && ['tripo', 'meshy'].includes(request.resolved.provider) ? request.resolved.provider : model3d || fal ? 'fal' : gpt ? 'openai' : 'google';
      if (model3d && payer === 'fal' && !upscaleSettings(this.env).fal) return { error: '3D generation isn’t set up on this site. Ask the site owner to add a fal.ai key.', status: 503 };
      if ((retopo || tool) && (!siteOrigin || !this.env.SESSION_SECRET)) return { error: 'The model input link could not be created. Reload the site and try again.', status: 503 };
      if (request.vectorizer === 'ideogram') {
        request.inputOrigin = vectorizeInputOrigin(siteOrigin, upscaleSettings(this.env).endpoint);
        if (!request.inputOrigin || !this.env.SESSION_SECRET) return { error: 'The Ideogram image link could not be created. Open the HTTPS site and try again.', status: 503 };
      }
      // A describe node gets one written description; it costs money but makes no image. An upscale makes one
      // image per connected image, each reserved at the largest size it could come out.
      const describe = !!request.describe, variants = variantRun(request), batched = variants || model3d || control || layers;
      // A prompt's settings, as this provider uses them. A page opened before settings existed would start a run it cannot
      // show (a 4K or 16:9 one, say), so a request that does not know them is refused once any of them applies.
      const generation = variants ? resolveGeneration(request.target, gpt ? generators.gptImage : generators.nanoBanana, { mask: !!request.mask }) : null;
      const sizeProblem = generation?.requested.imageSize === '8K' && !gpt && nano8kReason(generation.requested);
      if (sizeProblem && via === 'agent') return { error: sizeProblem, status: 400 };
      // Agents pass true. A page from before each generator had its own settings (1) would show and run the shared ones.
      if (generation && (!knowsSettings ? Object.keys(generation.applied).length : knowsSettings === 1 && hasModelGeneration(request.target?.data))) return { error: staleSettingsError(languages), status: 409 };
      // Layer stacks and 8K upscales each reserve the room for one call at a time.
      const svg = generation?.applied.nanoOutput === 'svg', png = gpt || svg || generation?.applied.background === 'transparent';
      const lanes = variants ? variantLanesFor({ gpt, png, imageSize: generation?.applied.imageSize || (svg ? '2K' : undefined) })
        : request.extract || vectorize || layers || control || request.scale === 8 ? 1 : variantLanes;
      const measure = { promptLength: request.prompt?.length || 0, references: request.images.length + (request.mask ? 1 : 0),
        ...(generation ? gpt ? { quality: generation.gpt.quality, megapixels: generation.gpt.megapixels } : { imageSize: generation.applied.imageSize || (svg ? '2K' : undefined), thinking: generation.applied.nanoThinking } : {}) };
      // Fail before reserving if an input is missing or too large for its provider.
      const problem = mocap ? await mocapSourceProblem(request, this.env.FILES) : retopo ? await retopoSourceProblem(request.resolved, this.env.FILES) : tool ? await meshyToolSourceProblem(request.resolved, this.env.FILES) : await this.referencesProblem(request, gpt, name);
      if (problem) {
        const resizeAssets = retopo || mocap || tool ? [] : resizeRecovery(referenceInputs(request), request.inspected || [], problem);
        return { error: problem, status: 400, ...(resizeAssets.length ? { resizeAssets } : {}) };
      }
      if (video) request.generation = resolveVideo(request.target, request.images);
      const sources = request.upscale || layers ? await this.imageSizes(request.images) : [];
      if (layers) request.tiers = sources.map(nanoLayerSize);
      const resolved = request.resolved, calls = model3d ? resolved.calls.length : control ? request.groups.length : request.upscale || request.extract || vectorize || layers ? request.images.length : describe || video || mocap ? 1 : promptVariants(request.target);
      const estimates = Array.from({ length: calls }, (_, index) => mocap ? resolved.usd : video ? request.generation.usd : model3d ? resolved.callUsd : request.extract ? extractUsd : vectorize ? request.model.usd : layers ? nanoEstimate({ ...measure, references: 1, imageSize: request.tiers[index], images: 6, thinking: 'high' }) : control ? imageControlEstimate(request, index) : request.upscale ? upscaleEstimate(request.upscaler, request.scale, sources[index]) : describe ? (gpt ? gptDescribeEstimate : describeEstimate)(measure) : gpt ? gptImageEstimate(measure) : nanoEstimate(measure));
      // What the calls make, for the owner's Spending window.
      const kind = mocap ? 'mocap' : video ? 'video' : tool ? resolved.kind : model3d ? 'model3d' : request.upscale ? 'upscale' : request.extract ? 'extract' : vectorize ? vectorizeTask : layers ? layersTask : control ? node.data.task : describe ? 'describe' : gpt ? 'gpt' : 'nano';
      const reservations = [], release = async () => {
        if (batched) await this.directory().settleNanoMany(reservations.map(id => ({ id, images: 0, usd: 0 })));
        else for (const id of reservations) await this.directory().settleNano(id, { images: 0, usd: 0 });
      };
      // Image variants, Layers, 3D and image control reserve the whole run in one directory RPC.
      if (batched) {
        const reserved = await this.directory().reserveNanoMany(requester.email, { dailyUsd: settings.dailyUsd, monthlyUsd: settings.monthlyUsd, estimates, images: layers ? 6 : control ? request.count : 1, kind, via, provider: payer });
        if (reserved.error) {
          const fit = control || layers ? `Only ${reserved.fit} of ${calls} input images fit. Connect fewer or lower the image count.` : `Only ${reserved.fit} of ${calls} ${model3d ? 'models' : 'variants'} fit; choose fewer.`;
          return { error: reserved.fit ? `${reserved.error} ${fit}` : reserved.error, status: reserved.status };
        }
        reservations.push(...reserved.reservations);
      } else for (let index = 0; index < calls; index++) {
        const reserved = await this.directory().reserveNano(requester.email, { dailyUsd: settings.dailyUsd, monthlyUsd: settings.monthlyUsd, estimateUsd: estimates[index], images: describe ? 0 : 1, kind, via, provider: payer });
        if (reserved.error) {
          await release();
          return index ? { ...reserved, error: `${reserved.error} Only ${index} of ${calls} images fit; connect fewer.` } : reserved;
        }
        reservations.push(reserved.reservation);
      }
      const task = mocap ? { task: mocapTask, outputCount: 1, settings: { requested: resolved.requested, applied: resolved.applied }, usd: resolved.usd }
        : video ? { task: 'video', videoModel: request.generation.model, settings: { requested: request.generation.requested, applied: request.generation.applied, unsupported: request.generation.unsupported }, usd: request.generation.usd }
        : model3d ? { ...(retopo ? { task: retopoTask, retopoProvider: resolved.provider } : tool ? { task: meshyToolTask, meshyOp: resolved.op } : { task: 'model3d', modeler: resolved.modeler }), outputCount: calls * (resolved.outputs || 1), settings: { requested: resolved.requested, applied: resolved.applied, unsupported: resolved.unsupported } }
        : describe ? { task: 'describe' } : request.upscale ? { task: 'upscale', scale: request.scale } : request.extract ? { task: 'extract', ...(request.mode === 'box' ? { extractMode: 'box' } : {}) }
        : vectorize ? { task: vectorizeTask, outputCount: calls, vectorizer: request.vectorizer, ...(request.vectorizeStacking === 'cut_out' ? { vectorizeStacking: 'cut_out' } : {}), ...(request.vectorizeDetail === 'simple' ? { vectorizeDetail: 'simple' } : {}) }
        : layers ? { task: layersTask } : control ? { task: node.data.task, outputCount: calls * request.count, controlMode: request.mode, controlMap: request.map, controlStrength: request.strength, controlCount: request.count, ...(node.data.controlSeed !== undefined ? {controlSeed:node.data.controlSeed} : {}), ...(node.data.controlRoles ? { controlRoles:node.data.controlRoles } : {}), ...(request.combined ? {controlCombine:true} : {}), ...(request.combined || request.sources.some(source => source.mode === 'reference') ? { controlWeights:Object.fromEntries(request.images.map((image, i) => [image.nodeId,request.sources[i].strength])) } : {}) } : {};
      const run = { id: crypto.randomUUID(), nodeId, ...runSummary(graph, request.target), ...(node.data.objectEdit ? { target: node } : {}), inputs, provider: gpt ? generators.gptImage : generators.nanoBanana, model: mocap ? mocapModel : video ? request.generation.endpoint : model3d ? resolved.endpoint : request.extract ? extractModel : vectorize ? request.model.endpoint : control ? request.model : request.upscale ? upscaleModels[request.upscaler] : describe ? gpt ? gptDescribeModel : describeModel : gpt ? gptImageModel : nanoModel, ...(startView(view) ? { view: startView(view) } : {}), status: 'queued', by: boardAuthor(requester) || { name: 'Teammate' }, startedAt: timestamp(), ...(calls > 1 && variants ? { variants: calls } : {}), variantsStarted: 0,
        ...runSettings(generation), ...task };
      run.createdAt = run.startedAt;
      // The prompt may have been deleted while the quota was checked.
      if (!this.document.getMap('nodes').has(nodeId)) {
        await release();
        return { error: 'This prompt was deleted.', status: 404 };
      }
      this.document.transact(() => this.document.getMap('runs').set(run.id, run), origin);
      const job = { run, email: requester.email, relay: gpt ? relayFor(this.env, this.name, requester.served) : null, payer, reservations, estimates, estimateUsd: estimates[0], request, measure, lanes, siteOrigin, controller: new AbortController(), next: 0 };
      this.nanoJobs.set(run.id, job);
      if (model3d) this.trackVariants(run.id, { reservations, sent: [] });
      else if (batched || restartable(request)) {
        this.trackVariants(run.id, { reservations, estimates, started: 0, ...(request.extract ? { once: true } : {}) });
        job.kept = this.keepRun(job);
      }
      this.ctx.waitUntil(this.watchRuns());
      this.ctx.waitUntil(this.runNano(job));
      return { run: { id: run.id } };
    } finally { this.nanoStarting.delete(key); }
  }

  listTemplates() { return readBoardTemplates(this.document); }

  async importTemplates(values, user) {
    const board = await this.directory().boardFor(this.name, user.email);
    if (!canEdit(board?.role)) return { error: 'You can only view this board.', status: 403 };
    try {
      const templates = importBoardTemplates(this.document, values, 'template-copy');
      this.edited(user.name);
      await this.onSave();
      return { templates };
    } catch (cause) { return { error: cause.message, status: 400 }; }
  }

  // Worker RPC for an agent connected over MCP; the Worker has checked the person's role. A tool reads and changes the
  // board in one turn, so no other edit lands in between, and the board is saved at once in case nobody is connected.
  async usesImageAsset(asset, client, clock) {
    if (!await this.caughtUp(client, clock)) return null;
    return this.board().nodes.some(node => imageAssets(node).includes(asset))
      || readBoardTemplates(this.document).some(template => template.assets.includes(asset));
  }

  // Worker RPC: one node as the board holds it now, for tool work done in the Worker (cloud/mcp.mjs).
  mcpNode(nodeId) { return readCloudNode(this.document, nodeId) || null; }
  // Worker RPC: the images feeding a Split grid node, in connection order, for start_run to cut in the Worker.
  mcpSplitSources(nodeId) { return splitSources(this.board(), nodeId); }

  async mcp({ tool: name, args, user, siteOrigin, prepared: given }) {
    const tool = toolByName.get(name);
    if (!tool || tool.account) return { error: 'Unknown tool.' };
    this.agentWorked(user, name);
    let keepAssets = false;
    try {
      if (name === 'list_chat') return { value: this.chat().history(args, user.email) };
      if (name === 'send_chat') {
        const { message } = this.chat().send(args, user, { agent: true, sender: `agent:${user.email}` });
        this.broadcastCustomMessage(JSON.stringify({ type: 'chat-message', message }));
        return { value: { message } };
      }
      if (name === 'start_run' && !given?.split) return await this.mcpStart(args.nodeId, user, siteOrigin);
      if (name === 'cancel_run') return await this.mcpCancel(args.runId, user);
      if (name === 'list_versions') return { value: { versions: (await this.listVersions()).slice(0, args.limit || 50) } };
      if (name === 'restore_version') { const result = await this.restoreVersion({ id: args.versionId, user }); return result.error ? { error: result.error } : { value: result.restored }; }
      const prepared = given || (await tool.prepare?.(args, this.env)) || (name === 'get_run' && await this.archivedRun(args.runId)) || {};
      const { result, revision, error } = this.useTool(tool, args, user, prepared);
      if (error) return { error };
      if (tool.access === 'view') return { value: result };
      keepAssets = name === 'edit_object';
      this.edited(user?.name);
      await this.saveEdit();
      if (name === 'edit_object') {
        const started = await this.mcpStart(result.promptId, user, siteOrigin);
        return { value: { ...result, runId: started.value?.runId || null, ...(started.error ? { error: started.error } : {}) } };
      }
      return { value: { ...result, revision } };
    } catch (cause) {
      // The shared board checks throw plain errors meant for people; anything else is a fault.
      const shown = cause?.expected || cause?.constructor === Error;
      if (!shown) console.error('Agent tool failed:', name, cause);
      return { error: shown ? cause.message : 'The tool failed. Read the board and try again.', ...(keepAssets ? { keepAssets } : {}) };
    }
  }

  // Reads the board, runs the tool on it and writes back what changed, all in one turn, and the copies of the board end
  // with that turn. Agents' calls wait for saves side by side, and each used to hold two copies until its own was over:
  // on Dec 22 2026, when the biggest board lost its room twice, five edits at once took a copy of it past 110 MB.
  useTool(tool, args, user, prepared) {
    const before = this.board(), revision = () => revisionOf(encodeStateVector(this.document));
    const { result, graph } = runBoardTool(tool, { graph: before, args, user, prepared, archived: archivedCount(this.document), revision: revision(), templates: readBoardTemplates(this.document),
      saveTemplate: (value, existing) => saveBoardTemplate(this.document, value, existing, mcpOrigin), deleteTemplate: id => deleteBoardTemplate(this.document, id, mcpOrigin) });
    if (graph) {
      // A runaway agent cannot empty a board in one call; whatever it does delete is kept in the board's versions.
      const kept = new Set(graph.nodes.map(node => node.id)), removed = before.nodes.filter(node => !kept.has(node.id)).length;
      if (removed > maxAgentDeletes) return { error: `This would delete ${removed} nodes; an agent can delete at most ${maxAgentDeletes} in one call. Ask the person to delete them on the board, or delete fewer at a time.` };
      applyLocalGraph(this.document, graph, before, mcpOrigin);
    }
    return { result, revision: revision() };
  }

  // An agent hears that its edit is done once the board is saved. While somebody who may edit has the board open, that
  // is left to the save every edit is followed by (callbackOptions): their tab has the edit already, and gives it back
  // to a room that stops before then, as it does with their own.
  async saveEdit() {
    if (![...this.getConnections()].some(connection => canEdit(connection.state?.role))) await this.onSave();
  }

  // Site providers run here; Codex runs on the person's own computer, so their open board starts it as Generate would.
  async mcpStart(nodeId, user, siteOrigin) {
    const node = readCloudNode(this.document, nodeId);
    if (!node) return { error: `Node not found: ${nodeId}` };
    if (node.type !== 'text') return { error: 'Generate from a prompt (a text node).' };
    if (node.data.objectEdit && node.data.generator !== generators.nanoBanana) return { error: objectEditNanoOnly };
    if (isSplit(node)) return { error: 'This Split grid node changed while starting. Try again.' };
    if (!isSiteGenerator(node.data.generator) && !isUpscale(node) && !isModel3d(node) && !isRetopo(node) && !isMeshyTool(node) && !isMocap(node) && !isVideo(node) && !isExtract(node) && !isVectorize(node) && !isLayers(node) && !isImageControl(node)) {
      const answer = await this.askTabs(user, { type: 'agent-generate', nodeId });
      if (answer.error) return { error: answer.error };
      return answer.runId ? { value: { runId: answer.runId, generator: 'codex', status: 'started' } } : { error: 'This prompt is already generating.' };
    }
    const result = await this.startNano({ nodeId, requester: user, settings: true, siteOrigin, via: 'agent' });
    if (result.error) return { error: result.error };
    const run = this.document.getMap('runs').get(result.run.id);
    const generator = isImageControl(node) || isVectorize(node) ? 'fal' : run.task === mocapTask ? 'aimocap' : run.task === meshyToolTask ? 'meshy' : run.task === retopoTask ? ['tripo', 'meshy'].includes(run.retopoProvider) ? run.retopoProvider : 'fal' : run.provider;
    return { value: { runId: run.id, generator, status: 'running' } };
  }

  async mcpCancel(runId, user) {
    const run = this.document.getMap('runs').get(runId);
    if (!run) return { error: 'Generation not found.' };
    if (isSiteGenerator(run.provider)) { const result = this.cancelNano({ runId, email: user.email }); return result.error ? { error: result.error } : { value: { cancelled: runId } }; }
    if (terminalRun(run.status)) return { value: { runId, status: run.status } };
    if (run.by?.name !== boardAuthor(user)?.name) return { error: 'Only the person who started this generation can cancel it.' };
    const answer = await this.askTabs(user, { type: 'agent-cancel', runId });
    return answer.error ? { error: answer.error } : { value: { cancelled: runId } };
  }

  // A person's Codex is reached only from their own open board. The room asks that person's tabs, one at a time, to start
  // or stop it for their agent, so an agent never spends anyone else's Codex.
  async askTabs(user, message, wait = 45000) {
    const tabs = [...this.getConnections()].filter(connection => connection.state?.email === user.email && canEdit(connection.state?.role));
    if (!tabs.length) return { error: 'Codex runs on your own computer, through this board open in your browser. Open the board in Concept Graph with the helper connected, then try again.' };
    let answer;
    for (const tab of tabs) {
      answer = await new Promise(resolve => {
        const requestId = crypto.randomUUID(), done = value => { clearTimeout(timer); this.agentAsks.delete(requestId); resolve(value); };
        const timer = setTimeout(() => done({ error: 'The board open in your browser did not answer. Check that it is still open, then try again.' }), wait);
        this.agentAsks.set(requestId, { connection: tab.id, done });
        try { this.sendCustomMessage(tab, JSON.stringify({ ...message, requestId })); }
        catch { done({ error: 'Could not reach the board open in your browser.' }); }
      });
      if (!answer.error) return answer;
    }
    return answer;
  }

  // Only the tab that was asked can answer.
  onCustomMessage(connection, message) {
    let value;
    try { value = JSON.parse(message); } catch { return; }
    if (typeof value?.type === 'string' && value.type.startsWith('chat-')) return this.chatMessage(connection, value);
    if (typeof value?.type === 'string' && value.type.startsWith('voice-')) return this.voiceMessage(connection, value);
    if (value?.type === 'attention') return this.callAttention(connection, value);
    if (value?.type === 'attention-reply') return this.answerAttention(connection, value);
    const ask = value?.type === 'agent-answer' && this.agentAsks.get(value.requestId);
    if (!ask || ask.connection !== connection.id) return;
    ask.done(typeof value.error === 'string' ? { error: value.error.slice(0, 500) || 'Generation could not start.' } : { runId: typeof value.runId === 'string' && value.runId.length <= 120 ? value.runId : null });
  }

  chat() { return this.boardChat ||= new BoardChat(this.ctx.storage.sql, email => this.person(email)); }

  chatMessage(connection, value) {
    if (!connection.state?.email || !connection.state?.role) return;
    const reply = value => this.sendCustomMessage(connection, JSON.stringify(value)), now = Date.now();
    try {
      if (value.type === 'chat-send') {
        // Limited per person, not per tab: more tabs give no more messages.
        const { message, duplicate } = this.chat().send(value, connection.state, { key: value.key });
        if (!duplicate) this.broadcastCustomMessage(JSON.stringify({ type: 'chat-message', message }));
        reply({ type: 'chat-message', message, key: value.key });
      } else if (value.type === 'chat-history') {
        if (now - (connection.state.chatHistoryAt || 0) < 200) throw new Error('Wait a moment before loading more messages.');
        connection.setState(state => ({ ...state, chatHistoryAt: now }));
        reply({ type: 'chat-history', ...this.chat().history(value, connection.state.email), before: value.before, after: value.after ?? 0 });
      } else if (value.type === 'chat-delete') {
        if (now - (connection.state.chatDeleteAt || 0) < 300) throw new Error('Wait a moment before deleting another message.');
        connection.setState(state => ({ ...state, chatDeleteAt: now }));
        this.broadcastCustomMessage(JSON.stringify({ type: 'chat-deleted', ...this.chat().delete(value.id, connection.state) }));
      }
    } catch (cause) { reply({ type: 'chat-failed', key: typeof value.key === 'string' ? value.key.slice(0, 120) : undefined, reason: cause.message, operation: value.type }); }
  }

  // Socket attachment state survives hibernation; awareness alone cannot arbitrate simultaneous joins.
  voiceMessage(connection, value) {
    if (!connection.state?.email || !connection.state?.role) return;
    const reply = value => this.sendCustomMessage(connection, JSON.stringify(value));
    const own = connection.state.voiceId, connections = [...this.getConnections()];
    if (value.type === 'voice-join') {
      const id = value.clientId;
      const key = typeof value.key === 'string' ? value.key.slice(0, 120) : undefined;
      if (!Number.isSafeInteger(id) || !presenceIds(connection).includes(id)) return reply({ type: 'voice-failed', key, reason: 'Voice is still connecting. Try again.' });
      const occupied = connections.filter(item => item.id !== connection.id).map(item => item.state?.voiceId).filter(Number.isSafeInteger);
      if (occupied.includes(id)) return reply({ type: 'voice-failed', key, reason: 'Voice is still connecting. Try again.' });
      if (!voiceHasSpace(occupied)) return reply({ type: 'voice-failed', key, reason: 'Voice is full (8 people). Try again when someone leaves.' });
      connection.setState(state => ({ ...state, voiceId: id }));
      return reply({ type: 'voice-joined', clientId: id, key });
    }
    if (value.type === 'voice-leave') { connection.setState(state => ({ ...state, voiceId: null })); return; }
    if (value.type !== 'voice-signal' || !Number.isSafeInteger(own) || !presenceIds(connection).includes(own) || !voiceSignal(value)) return;
    const target = connections.find(item => item.id !== connection.id && item.state?.voiceId === value.to && presenceIds(item).includes(value.to));
    if (!target) return;
    const now = Date.now(), rate = connection.state.voiceRate;
    if (rate && now - rate.at < 1000 && rate.count >= 100) return;
    connection.setState(state => ({ ...state, voiceRate: !rate || now - rate.at >= 1000 ? { at: now, count: 1 } : { ...rate, count: rate.count + 1 } }));
    this.sendCustomMessage(target, JSON.stringify({ type: 'voice-signal', from: own, data: value.data }));
  }

  // Someone asks one person (every tab of theirs) or everyone else to come to them. The room names the caller from the
  // connection it admitted, so nobody can call in someone else's name, and spaces calls out so nobody can flood the board.
  callAttention(connection, value) {
    const reply = message => this.sendCustomMessage(connection, JSON.stringify(message));
    const name = connection.state?.name, own = presenceIds(connection)[0], everyone = value.to === 'all', now = Date.now();
    if (!name || !Number.isSafeInteger(own) || (!everyone && !Number.isSafeInteger(value.to))) return;
    const last = this.callTimes.get(connection.state.email) || { at: 0, everyone: 0 };
    if (now - last.at < callGap || (everyone && now - last.everyone < everyoneGap)) return reply({ type: 'attention-failed', reason: 'busy' });
    const others = [...this.getConnections()].filter(item => item.id !== connection.id && item.state?.email !== connection.state?.email);
    const person = !everyone && others.find(item => presenceIds(item).includes(value.to))?.state?.email;
    const targets = everyone ? others : person ? others.filter(item => item.state?.email === person) : [];
    if (!targets.length) return reply({ type: 'attention-failed', reason: everyone ? 'alone' : 'gone' });
    this.callTimes.set(connection.state.email, { at: now, everyone: everyone ? now : last.everyone });
    for (const [key, call] of this.calls) if (now - call.at > callLife) this.calls.delete(key);
    const id = crypto.randomUUID();
    this.calls.set(id, { at: now, caller: connection.id, waiting: new Set(targets.map(item => item.state?.email)) });
    const spot = coordinate(value.spot?.x) && coordinate(value.spot?.y) ? { x: value.spot.x, y: value.spot.y } : null;
    const page = typeof value.page === 'string' && value.page.length <= 120 ? value.page : null;
    // A voice invite is the same call, asking people to join the board's voice chat rather than come to the caller's spot.
    const voice = value.voice === true ? { voice: true } : {};
    const message = JSON.stringify({ type: 'attention', id, from: { name, clientId: own }, everyone, ...voice, page, spot });
    for (const target of targets) this.sendCustomMessage(target, message);
    reply({ type: 'attention-sent', id, everyone, ...voice, people: new Set(targets.map(item => item.state?.email)).size });
  }

  // Each person called answers once, from any of their tabs; the caller hears who is coming and who is busy.
  answerAttention(connection, value) {
    const call = typeof value.id === 'string' && this.calls.get(value.id);
    if (!call || !['coming', 'later'].includes(value.answer) || !call.waiting.delete(connection.state?.email)) return;
    const caller = [...this.getConnections()].find(item => item.id === call.caller);
    if (caller) this.sendCustomMessage(caller, JSON.stringify({ type: 'attention-reply', id: value.id, from: { name: connection.state?.name || 'Teammate' }, answer: value.answer }));
  }

  // Worker RPC: only the person who started a run can stop it. The call is aborted; whatever arrived before stays.
  cancelNano({ runId, email }) {
    const job = this.nanoJobs.get(runId), run = this.document.getMap('runs').get(runId);
    if (!job) {
      if (!isSiteGenerator(run?.provider)) return { error: 'Generation not found.', status: 404 };
      if (active(run)) this.writeRun(runId, { status: 'failed', error: interruptedError, count: run.outputIds?.length || 0 }, 'interrupted');
      this.ctx.waitUntil(this.releaseUnsent(runId));
      return { ok: true };
    }
    if (job.email !== email) return { error: 'Only the person who started this generation can cancel it.', status: 403 };
    job.cancelled = true;
    job.controller.abort();
    this.writeRun(runId, { status: 'cancelled', count: run?.outputIds?.length || 0 });
    return { ok: true };
  }

  // The start of each stored image and its size, or null where it is missing. A ranged read still reports the size of the
  // whole object (R2Object.size).
  async inspectReferences(images) {
    return Promise.all(images.map(async image => {
      const object = await this.env.FILES.get(`assets/${image.asset}`, { range: { offset: 0, length: headerBytes } });
      return object ? inspectImage(new Uint8Array(await object.arrayBuffer()), object.size) : null;
    }));
  }

  // Checked before a run starts; what was read is kept on the request for the run itself. A 3D run sends each image on
  // its own, so each is checked on its own.
  async referencesProblem(request, gpt, name) {
    if (request.video) {
      for (const [index, image] of request.images.entries()) {
        if (image.kind === 'video') continue; // Uploads/results already validated MP4; never buffer reference videos here.
        const [info] = await this.inspectReferences([image]);
        if (!info || !info.size || !['png', 'jpg', 'webp'].includes(info.format)) return 'Video inputs must be stored PNG, JPEG or WebP images.';
        if (info.bytes > 30 * 1024 * 1024) return 'Video input images can be at most 30 MB.';
        if (request.generation.model === 'kling' && (Math.min(info.size.width, info.size.height) < 300 || info.size.width / info.size.height < .4 || info.size.width / info.size.height > 2.5)) return 'Kling images need at least 300 px per side and an aspect ratio from 0.4 to 2.5.';
        request.images[index].aspect = info.size.height / info.size.width;
      }
      return null;
    }
    const images = referenceInputs(request), purpose = referencePurpose(request, gpt), limits = request.model3d ? model3dLimits(request) : referenceLimits[purpose];
    // Storage trouble here leaves the check to the run, which reads the images again.
    try { request.inspected = await this.inspectReferences(images); }
    catch (cause) { console.error('Could not read reference images before a run:', cause); return null; }
    const infos = request.inspected, options = { binding: !!this.env.IMAGES, name, upscale: purpose === 'upscale', model3d: purpose === 'model3d' };
    if (request.scale === 8 && infos.some(info => info?.alpha)) return generationReasons.opaque8k;
    if (request.imageControl) {
      // Older images can lack stored pixels, and their dimensions may be beyond the initial range read.
      for (const [index, info] of infos.entries()) {
        if (request.sources[index].pixels || !info || info.size || info.bytes <= headerBytes || info.bytes > limits.totalBytes) continue;
        try {
          const object = await this.env.FILES.get(`assets/${images[index].asset}`);
          if (object) info.size = imageSize(new Uint8Array(await object.arrayBuffer()));
        } catch (cause) { console.error('Could not read ControlNet reference dimensions:', cause); }
      }
    }
    // A missing image still fails as a run, the way it always has.
    if (infos.some(info => !info)) return null;
    if (!request.vectorize && (purpose !== 'model3d' || request.resolved.views)) return referenceProblem(infos, images, limits, options);
    for (const [index, image] of images.entries()) { const problem = referenceProblem([infos[index]], [image], limits, options); if (problem) return problem; }
    return null;
  }

  // References as they are sent. Each original stays on the board untouched; one too large for the provider is sent as
  // a smaller copy that Cloudflare Images makes once and R2 keeps under derived/. A set still too large is reduced
  // further before it fails. `pair` holds the GPT Image mask and the image it edits, which must stay the same size.
  // `raw` asks for the files' bytes instead of their base64.
  async prepareReferences(images, purpose, { name = 'Nano Banana', pair = [], raw = false, stream = false, stored = false, infos, limits = referenceLimits[purpose] } = {}) {
    const upscale = purpose === 'upscale', model3d = purpose === 'model3d', binding = !!this.env.IMAGES;
    infos ||= await this.inspectReferences(images);
    const problem = referenceProblem(infos, images, limits, { binding, name, upscale, model3d });
    if (problem) throw new NanoError('bad_request', problem);
    // Without Cloudflare Images every original goes as it is, as before copies existed; referenceProblem found that they
    // fit. A copy that cannot be made falls back to its original where the provider takes that (sendsAsIs), and a mask
    // and its image fall back together so they stay the same size.
    const original = index => ({ key: `assets/${images[index].asset}`, bytes: infos[index].bytes }), asIs = new Set();
    // Each 3D reduction may need an R2 read and an Images transform alongside four fal streams.
    const parallel = model3d ? 1 : 3;
    let sources = null, refusal = null;
    const passes = (binding && !limits.untouched ? [undefined, ...fallbackSides] : [undefined])
      .flatMap(side => limits.lossless && binding ? [{ side }, { side, lossy: true }] : [{ side }]);
    for (const { side, lossy } of passes) {
      const plan = binding ? planReferences(infos, limits, { side, pair, lossy }) : infos.map(() => ({ prep: false })), found = new Array(plan.length);
      for (let start = 0; start < plan.length; start += parallel) await Promise.all(plan.slice(start, start + parallel).map(async (step, offset) => {
        const index = start + offset;
        if (!step.prep || asIs.has(index)) { found[index] = original(index); return; }
        try { found[index] = await this.reducedCopy(images[index], step); }
        catch (error) { if (!sendsAsIs(infos[index], limits)) throw error; refusal ||= error; asIs.add(index); found[index] = original(index); }
      }));
      if (pair.some(index => asIs.has(index))) for (const index of pair) {
        if (!sendsAsIs(infos[index], limits)) throw refusal;
        asIs.add(index); found[index] = original(index);
      }
      if (fitsLimits(found.map(source => source.bytes), limits)) { sources = found; break; }
    }
    // When an original that could not be reduced is what keeps the set too large, that image is named.
    if (!sources) throw refusal || new NanoError('bad_request', limits.lossless ? 'Could not fit the image within the vectorizer’s file size limit.' : stillTooLarge(name, limits));
    if (stored) {
      if (sources.some(source => source.data)) throw new NanoError('upstream', 'Could not store the prepared image for Ideogram. Try again.');
      return sources;
    }
    // One image is read at a time.
    const prepared = [];
    for (const [index, source] of sources.entries()) {
      if (stream) {
        const object = source.data ? new Response(source.data) : await this.env.FILES.get(source.key);
        if (!object) throw new NanoError('bad_request', 'An image is missing from storage. Reconnect it and try again.');
        prepared.push({ stream: object.body, byteLength: source.bytes, mimeType: source.format || imageTypes[infos[index].format] });
        continue;
      }
      let bytes = source.data;
      if (!bytes) {
        const object = await this.env.FILES.get(source.key);
        if (!object) throw new NanoError('bad_request', referenceProblem([null], [], limits, { upscale, model3d }));
        bytes = new Uint8Array(await object.arrayBuffer());
      }
      const image = images[index];
      prepared.push({ mimeType: imageTypes[sniffFormat(bytes)] || imageTypes[image.asset.split('.').pop()], ...(raw ? { bytes } : { data: base64(bytes) }), size: imageSize(bytes), byteLength: bytes.length,
        ...(upscale || model3d ? {} : { label: image.label, nodeId: image.nodeId, asset: image.asset, uploaded: image.uploaded, number: image.number, marks: image.marks }) });
    }
    return prepared;
  }

  async prepareNanoMask(request, name) {
    const hard = request.hard, inputs = referenceInputs(hard), infos = await this.inspectReferences(inputs);
    const base = infos[0], maskIndex = inputs.length - 1, mask = infos[maskIndex];
    if (!base || base.alpha || !hardMaskSize(base.size) || !mask?.size
      || mask.size.width !== base.size.width || mask.size.height !== base.size.height) return null;
    const references = await this.prepareReferences(inputs, 'nanoBanana', { name, infos, pair: [0, maskIndex], raw: true,
      limits: { ...referenceLimits.nanoBanana, pixels: hardMaskPixels } });
    const paired = references.pop(), prepared = references[0], binary = await nanoBinaryMask(prepared, paired, hard.binary);
    if (!binary) return null;
    if (prepared.mimeType !== 'image/png') {
      const { sheet } = await pngSheet(this.env, prepared.bytes);
      const size = imageSize(sheet);
      if (size?.width !== prepared.size.width || size?.height !== prepared.size.height) return null;
      prepared.bytes = sheet;
      prepared.mimeType = 'image/png';
    }
    if (references.reduce((sum, ref) => sum + base64Bytes(ref.bytes.length), binary.data.length) > base64Bytes(referenceLimits.nanoBanana.totalBytes)) return null;
    return { references, mask: binary, prompt: hard.prompt };
  }

  // A reduced copy of one image, stored once beside the original. Cloudflare Images reads the original as a stream.
  async reducedCopy(image, step) {
    const key = derivedKey(image.asset, step), stored = await this.env.FILES.head(key);
    if (stored) return { key, bytes: stored.size, format: step.format };
    const original = await this.env.FILES.get(`assets/${image.asset}`);
    if (!original) throw new NanoError('bad_request', 'A reference image is missing from storage. Reconnect it and try again.');
    // Keep an encoded copy within the board's image limit even when Ideogram can take a larger original.
    const copyLimit = step.limit && Math.min(step.limit.maxBytes, MAX_IMAGE_BYTES);
    let bytes;
    try {
      const result = await this.env.IMAGES.input(original.body).transform(step.transform).output({ format: step.format, ...(['image/jpeg', 'image/webp'].includes(step.format) ? { quality: 90 } : {}) });
      const response = result.response();
      if (copyLimit && Number(response.headers.get('Content-Length')) > copyLimit) {
        await response.body?.cancel();
        return { bytes: step.limit.maxBytes + 1 };
      }
      bytes = copyLimit ? await readBody(response, copyLimit) : new Uint8Array(await response.arrayBuffer());
    } catch (cause) {
      if (step.limit && cause.status === 413) return { bytes: step.limit.maxBytes + 1 };
      console.error('Could not reduce a reference image:', image.asset, cause); throw new NanoError('bad_request', couldNotReduce(image)); }
    // Cloudflare Images returns large animations untransformed; only the copy that was asked for is sent.
    const size = imageSize(bytes);
    const problem = step.limit && vectorizeCopyProblem(size, step.limit);
    if (problem) throw new NanoError('bad_request', problem);
    if (!size || Math.max(size.width, size.height) > step.side || imageTypes[sniffFormat(bytes)] !== step.format) throw new NanoError('bad_request', couldNotReduce(image));
    try { await this.env.FILES.put(key, bytes, { httpMetadata: { contentType: step.format } }); }
    catch (cause) { console.error('Could not keep a reduced reference image:', cause); return { key, bytes: bytes.length, format: step.format, data: bytes }; }
    return { key, bytes: bytes.length, format: step.format };
  }

  // Pixel sizes from the start of each file, enough to price an upscale before it runs; null where the header is unread.
  async imageSizes(images) {
    return Promise.all(images.map(async image => {
      try { const object = await this.env.FILES.get(`assets/${image.asset}`, { range: { offset: 0, length: 256 * 1024 } }); return object ? imageSize(new Uint8Array(await object.arrayBuffer())) || null : null; }
      catch { return null; }
    }));
  }

  async withModel3dLane(signal, weight, work) {
    const previous = this.model3dLane || Promise.resolve();
    let release, abort, lease;
    this.model3dLane = new Promise(resolve => { release = resolve; });
    try {
      signal.throwIfAborted();
      await Promise.race([previous, new Promise((resolve, reject) => { abort = () => reject(signal.reason); signal.addEventListener('abort', abort, { once: true }); })]);
      lease = await this.memory.acquire(weight, signal);
      signal.throwIfAborted();
      return await work();
    } finally {
      if (abort) signal.removeEventListener('abort', abort);
      lease?.release();
      // Cancelling a queued stage must leave later work chained behind the active stage.
      previous.then(release);
    }
  }

  // What Meshy's Convert needs from a model card (cloud/meshy-tools.mjs meshyConvert).
  modelCard(nodeId) {
    const node = readCloudNode(this.document, nodeId);
    return node?.type === 'model' ? { asset: node.data.asset, name: node.data.name, ...(node.data.meshyTask ? { meshyTask: node.data.meshyTask } : {}) } : null;
  }

  // Which direct 3D APIs the site has keys for; the rest of 3D runs on fal.
  model3dApis() { return { tripoApi: !!this.env.TRIPO_API_KEY, meshyApi: !!this.env.MESHY_API_KEY }; }

  startedModelCall(job, index, signal) {
    signal.throwIfAborted();
    const runs = this.document.getMap('runs'), run = runs.get(job.run.id);
    if (run) this.document.transact(() => runs.set(run.id, { ...run, variantsStarted: Math.max(run.variantsStarted, index + 1) }), origin);
    job.sent.push(index);
    this.trackVariants(job.run.id, { sent: job.sent });
  }

  async callModel3d(job, index, result, begin) {
    const { request } = job, signal = AbortSignal.any([job.controller.signal]), { resolved } = request, images = resolved.calls[index], image = images[0];
    const limits = model3dLimits(request), infos = images.map(item => request.inspected.find((_, i) => request.images[i].nodeId === item.nodeId));
    const bytes = infos.every(Boolean) && planReferences(infos, limits).some(step => step.prep) ? 8 * 1024 * 1024 : infos.reduce((sum, info) => sum + (info?.bytes || 0), 0);
    const options = { endpoint: upscaleSettings(this.env).endpoint, signal };
    let seed;
    if (resolved.tripo || (resolved.applied.meshCount > 1 && ['trellis', 'rodin'].includes(resolved.modeler))) {
      do { seed = crypto.getRandomValues(new Uint16Array(1))[0]; } while (job.seeds.has(seed));
      job.seeds.add(seed);
    }
    const prepare = async (raw = false) => {
      begin();
      const prepared = await this.prepareReferences(images, 'model3d', { name: '3D generation', infos, limits, raw });
      for (const { size, byteLength } of prepared) {
        if (!size) throw new NanoError('bad_request', 'Could not read the size of an image to turn into 3D.');
        if (byteLength > 8 * 1024 * 1024 || (resolved.modeler === 'hunyuan' && Math.min(size.width, size.height) < 128)) throw new NanoError('bad_request', 'Use an image at least 128 px on each side and at most 8 MB for 3D generation.');
      }
      signal.throwIfAborted();
      return prepared;
    };
    const started = () => this.startedModelCall(job, index, signal);
    let model, getFile = model3dFile;
    if (resolved.provider === 'tripo') {
      const tripo = tripoClient({ key: this.env.TRIPO_API_KEY, endpoint: this.env.TRIPO_ENDPOINT, signal });
      // Repetitions share uploads for the same input group. Separate image calls have distinct groups.
      const uploads = job.tripoTokens ??= new Map();
      if (!uploads.has(image.nodeId)) uploads.set(image.nodeId, this.withModel3dLane(signal, model3dMemoryBytes(bytes), async () => {
        const tokens = [];
        for (const view of await prepare(true)) tokens.push(await tripo.upload(view.bytes, view.mimeType));
        return tokens;
      }));
      const tokens = await uploads.get(image.nodeId);
      started();
      const id = await tripo.create(model3dInput(resolved, tokens, seed));
      result.usd = job.estimates[index];
      model = await tripo.wait(id, usd => { result.usd = usd; });
      getFile = tripo.file;
    } else if (resolved.provider === 'meshy') {
      // Meshy takes the images as data URIs. A run keeps at most four of its tasks at Meshy at once (Pro runs ten).
      const meshy = meshyClient({ key: this.env.MESHY_API_KEY, endpoint: this.env.MESHY_ENDPOINT, signal }), slot = await job.model3dWaits.acquire(1, signal);
      try {
        const id = await this.withModel3dLane(signal, model3dMemoryBytes(bytes), async () => {
          // Text to 3D sends only the node's prompt.
          const urls = resolved.text ? (begin(), []) : (await prepare()).map(item => `data:${item.mimeType};base64,${item.data}`), input = model3dInput(resolved, urls);
          started();
          return meshy.create(resolved.text ? 'text-to-3d' : resolved.views ? 'multi-image-to-3d' : 'image-to-3d', input);
        });
        result.usd = job.estimates[index];
        model = await meshy.wait(id, usd => { result.usd = usd; }, { format: resolved.applied.meshQuad ? 'fbx' : 'glb' });
      } finally { slot.release(); }
      getFile = url => meshy.file(url, { tooLarge: meshyTooLarge(resolved.applied) });
    } else {
      model = await falModel3d({ ...options, key: this.env.FAL_KEY, resolved, onQueued: () => { result.usd = job.estimates[index]; },
        waitForSlot: () => job.model3dWaits.acquire(1, signal),
        submit: send => this.withModel3dLane(signal, model3dMemoryBytes(bytes), async () => {
          const input = model3dInput(resolved, (await prepare()).map(item => `data:${item.mimeType};base64,${item.data}`), seed);
          started();
          return send(input);
        }) });
    }
    // A model made from text is named by the start of its prompt and has no source image.
    const label = (resolved.text ? resolved.prompt.slice(0, 60).trim() : image.label || 'Image').slice(0, 120), repeat = Math.floor(index / (resolved.views || resolved.text ? 1 : resolved.inputs.length)) + 1;
    const suffix = repeat === 1 ? ' 3D' : ` 3D ${repeat}`;
    return this.saveModelResult(job, index, result, signal, model, url => getFile(url, options), image?.asset, {
      name: label.slice(0, 120 - suffix.length) + suffix, modeler: resolved.modeler, meshSettings: model3dOutputSettings(resolved, seed), ...(image ? { source: { nodeId: image.nodeId, name: label } } : {}),
    });
  }

  async callRetopo(job, index, result, begin) {
    const { request: { resolved }, siteOrigin, controller: { signal } } = job, [source] = resolved.calls[index];
    const model = await generateRetopo({ env: this.env, resolved, source, siteOrigin, signal,
      started: () => { this.startedModelCall(job, index, signal); begin(); },
      onQueued: () => { result.usd = job.estimates[index]; }, onCost: usd => { result.usd = usd; },
      waitForSlot: () => job.model3dWaits.acquire(1, signal),
    });
    const suffix = ' Low Poly';
    return this.saveModelResult(job, index, result, signal, model, model.getFile, source.poster, {
      name: source.label.slice(0, 120 - suffix.length) + suffix, retopoSettings: retopoOutputSettings(resolved), source: { nodeId: source.nodeId, name: source.label },
    });
  }

  // One Meshy tools operation on one model card (cloud/meshy-tools.mjs). A rig places one card: its rigged model, with the
  // walking and running clips Meshy makes with it kept on the same card (`clips`). Rigged and animated models also keep
  // Meshy's FBX, whose skin and animation the browser's FBX export would lose.
  async callMeshyTool(job, index, result, begin) {
    const { request: { resolved }, siteOrigin, controller: { signal } } = job, [source] = resolved.calls[index];
    const made = await runMeshyTool({ env: this.env, resolved, siteOrigin, signal,
      started: () => { this.startedModelCall(job, index, signal); begin(); },
      onQueued: () => { result.usd = Math.max(result.usd, job.estimates[index]); }, onCost: usd => { result.usd = usd; } });
    if (made.report) job.report = made.report;
    // An FBX or a clip that can't be stored leaves the card without it rather than failing the run.
    const keep = async (url, what) => {
      try { return (await this.withModel3dLane(signal, model3dMemoryBytes(0), async () => storeGeneratedModel(await made.getFile(url), this.env.FILES, crypto.randomUUID(), signal))).asset; }
      catch (cause) { if (signal.aborted) throw cause; console.error(`Could not store the Meshy ${what}:`, cause); }
    };
    let slot = index * resolved.outputs;
    for (const output of made.outputs) {
      if (output.split && await this.placeMeshyParts(job, index, result, signal, made, output, source)) continue;
      const fbx = output.fbx && await keep(output.fbx, 'FBX'), clips = [];
      for (const clip of output.clips || []) {
        const asset = await keep(clip.url, 'clip'), clipFbx = asset?.endsWith('.glb') && clip.fbx && await keep(clip.fbx, 'clip FBX');
        if (asset?.endsWith('.glb') && !clips.some(other => other.name === clip.name)) clips.push({ name: clip.name, asset, ...(clipFbx?.endsWith('.fbx') ? { fbx: clipFbx } : {}) });
      }
      const suffix = output.suffix, label = source.label || 'Image';
      await this.saveModelResult(job, slot++, result, signal, output, made.getFile, source.poster || (source.kind === 'model' ? undefined : source.asset), {
        name: label.slice(0, 120 - suffix.length) + suffix, toolSettings: { ...meshyToolOutputSettings(resolved), ...(output.report ? { report: output.report } : {}) },
        source: { nodeId: source.nodeId, name: label },
        ...(fbx?.endsWith('.fbx') ? { fbx } : {}), ...(output.animated ? { animated: true } : {}), ...(output.meshyRig ? { meshyRig: output.meshyRig } : {}), ...(clips.length ? { clips } : {}),
      });
    }
  }

  // Auto Split's one file of parts becomes a card per part (src/glb-parts.mjs). The file is read whole, so only one up to
  // 24 MB is cut; a larger or unsplittable one stays a single card, which the caller places.
  async placeMeshyParts(job, index, result, signal, made, output, source) {
    const limit = 24 * 1024 * 1024, parts = await this.withModel3dLane(signal, 2 * limit, async () => {
      try { return splitGlbParts(await readBody(await made.getFile(output.url), limit)); }
      catch (cause) { if (signal.aborted) throw cause; return null; }
    });
    if (!parts) return false;
    const runs = this.document.getMap('runs'), run = runs.get(job.run.id);
    if (run) this.document.transact(() => runs.set(run.id, { ...run, outputCount: parts.length }), origin);
    const { resolved } = job.request, settings = meshyToolOutputSettings(resolved);
    for (const [number, part] of parts.entries()) {
      const suffix = ` ${part.name}`, label = source.label;
      await this.saveModelResult(job, number, result, signal, { url: `part:${number}`, ...(output.thumbnail ? { thumbnail: output.thumbnail } : {}), meshyTask: output.meshyTask },
        url => url === `part:${number}` ? new Response(part.bytes) : made.getFile(url), source.poster, {
          name: label.slice(0, 120 - suffix.length) + suffix, toolSettings: { ...settings, part: number + 1 }, source: { nodeId: source.nodeId, name: label } });
    }
    return true;
  }

  async saveModelResult(job, index, result, signal, model, getFile, poster, fields) {
    return this.withModel3dLane(signal, model3dMemoryBytes(0), async () => {
      let stored;
      try { stored = await storeGeneratedModel(await getFile(model.url), this.env.FILES, crypto.randomUUID(), signal); }
      catch (cause) { if (signal.aborted || cause instanceof NanoError) throw cause; console.error('Could not store the 3D model:', model.url, cause); throw new NanoError('upstream', `The 3D generator returned a model the board can’t store: ${String(cause?.message || cause).slice(0, 200)}`); }
      if (model.thumbnail) {
        try {
          const thumbnail = await model3dPoster(model.thumbnail, undefined, getFile);
          const asset = `${crypto.randomUUID()}.${thumbnail.format}`;
          await this.env.FILES.put(`assets/${asset}`, thumbnail.bytes, { httpMetadata: { contentType: imageTypes[thumbnail.format] } });
          poster = asset;
        } catch (cause) { if (signal.aborted) throw cause; console.error('Could not save the 3D poster:', cause); }
      }
      if (job.cancelled || terminalRun(this.document.getMap('runs').get(job.run.id)?.status)) return;
      // A Meshy model keeps its task, so a Remesh can start from Meshy's own copy (src/retopo-generation.mjs).
      if (this.placeOutput(job, index, stored.asset, undefined, { ...fields, ...(poster ? { poster } : {}), ...(model.meshyTask ? { meshyTask: model.meshyTask } : {}), bytes: stored.bytes, usd: result.usd })) result.placed++;
    });
  }

  // One connected image becomes one larger image, placed beside the upscale node in the order of the connections. Once
  // Google or fal.ai has taken the call it may be billed even without an answer, so the estimate stands until one arrives.
  async callUpscale(job, index, reference, result, hold) {
    const { upscaler, scale } = job.request, source = reference.size, signal = job.controller.signal, queued = () => { result.usd = job.estimates[index]; };
    signal.throwIfAborted();
    if (!source) throw new NanoError('bad_request', 'Could not read the size of an image to upscale.');
    let image;
    if (upscaler === upscalers.nanoBanana) {
      const credentials = { key: this.env.GEMINI_API_KEY, endpoint: nanoSettings(this.env).endpoint };
      this.startedUpscale(job, index);
      let input = reference, padded;
      for (const tier of nanoUpscaleTiers(scale, source)) {
        signal.throwIfAborted();
        const { url, init } = nanoRequest('', [input], credentials, nanoModel, { task: 'upscale', imageSize: tier });
        const estimate = nanoUpscaleEstimate(tier);
        result.usd += estimate;
        const response = await fetch(url, { ...init, signal: AbortSignal.any([signal, AbortSignal.timeout(nanoTimeout)]) });
        if (!response.ok) result.usd -= estimate;
        const { images, usage } = nanoResult(response.status, await readImageResponse(response, this.answerLimits(job, hold)), { limit: 1 });
        if (usage) result.usd += nanoCost(usage, { references: 1, imageSize: tier, thinking: false }) - estimate;
        image = images[0];
        if (tier === '8K' && image.format !== 'jpg') throw new NanoError('upstream', 'Nano Banana returned a non-JPEG 8K image. Try a smaller size.');
        if (tier === '2K' && scale === 8) {
          const intermediate = imageSize(image.bytes);
          if (!intermediate) throw new NanoError('upstream', 'Could not read the 2K upscale needed for 8K.');
          if (nanoNeeds2K(intermediate)) {
            const { sheet } = await pngSheet(this.env, image.bytes);
            padded = nanoUpscaleFrame(intermediate);
            const bytes = await reframePng(sheet, { ...padded.frame, left: -padded.left, top: -padded.top, scale: padded.scale });
            if (!bytes) throw new NanoError('upstream', 'Could not frame the 2K upscale for 8K.');
            input = { mimeType: 'image/png', data: base64(bytes) };
          } else input = { mimeType: image.contentType, data: base64(image.bytes) };
        }
      }
      if (padded) image = await this.cutBack(image, padded, padded.size, true);
      const size = imageSize(image.bytes);
      if (size && Math.abs(size.width * source.height - size.height * source.width) > Math.max(source.width, source.height)) {
        const scale = Math.min(size.width / source.width, size.height / source.height);
        const frame = { width: Math.round(size.width / scale), height: Math.round(size.height / scale) };
        const plan = { frame, left: (frame.width - source.width) / 2, top: (frame.height - source.height) / 2 };
        image = await this.cutBack(image, plan, source);
      }
    } else {
      const settings = upscaleSettings(this.env), input = falInput(upscaler, upscaleFactor(source, scale), `data:${reference.mimeType};base64,${reference.data}`);
      this.startedUpscale(job, index);
      image = await falUpscale({ key: this.env.FAL_KEY, endpoint: settings.endpoint, model: upscaleModels[upscaler], input, signal, onQueued: queued });
    }
    const size = imageSize(image.bytes);
    if (upscaler !== upscalers.nanoBanana) result.usd = upscaleCost(upscaler, scale, size);
    if (job.cancelled || terminalRun(this.document.getMap('runs').get(job.run.id)?.status)) return;
    const asset = `${crypto.randomUUID()}.${image.format}`;
    await this.env.FILES.put(`assets/${asset}`, image.bytes, { httpMetadata: { contentType: image.contentType } });
    if (this.placeOutput(job, index, asset, size)) result.placed++;
  }

  async callLayers(job, index, reference, result) {
    const { request } = job, source = reference.size, signal = job.controller.signal;
    if (!source) throw new NanoError('bad_request', 'Could not read the image to separate into layers.');
    const plan = nanoFrame(source), input = { mimeType: reference.mimeType };
    if (plan.padded) {
      const { sheet } = await pngSheet(this.env, reference.bytes);
      const bytes = await reframePng(sheet, { ...plan.frame, left: -plan.left, top: -plan.top }, referenceLimits.nanoBanana.totalBytes)
        .catch(cause => { if (cause instanceof PngFrameLimitError) throw new NanoError('bad_request', 'The framed image is too large for Layers.'); throw cause; });
      if (!bytes) throw new NanoError('bad_request', 'Could not frame the image for Layers.');
      input.mimeType = 'image/png'; input.data = base64(bytes);
    } else input.data = base64(reference.bytes);
    if (input.data.length > base64Bytes(referenceLimits.nanoBanana.totalBytes)) throw new NanoError('bad_request', 'The framed image is too large for Layers.');
    signal.throwIfAborted();
    const imageSizeTier = request.tiers[index], credentials = { key: this.env.GEMINI_API_KEY, endpoint: nanoSettings(this.env).endpoint };
    const call = nanoRequest(request.prompt, [input], credentials, nanoModel, { task: 'layers', aspectRatio: plan.aspect, imageSize: imageSizeTier, nanoThinking: 'high' });
    this.startedUpscale(job, index);
    result.usd = job.estimates[index];
    delete input.data;
    delete reference.bytes;
    const maxBytes = Math.min(job.responseCap, maxImageResponseBytes - requestBytes(call.init.body));
    let { response, body, failure } = await this.providerCall(call.url, call.init, AbortSignal.any([signal, AbortSignal.timeout(nanoTimeout)]), false, { maxBytes });
    if (!response.ok) result.usd = 0;
    const { images, usage } = withFailure(() => nanoResult(response.status, body, { limit: 6, deferDecode: true }), failure);
    body = null;
    result.usd = nanoCost(usage, { promptLength: request.prompt.length, references: 1, imageSize: imageSizeTier, thinking: 'high', images: images.length });
    const count = images.length;
    const malformed = () => new NanoError('upstream', 'Nano Banana returned incomplete or mismatched layers. Try again.');
    if (count < 3) throw malformed();
    // Layers of an answer this room had placed before it stopped, brought back by a tab since the call was made again: two
    // answers never share a stack.
    if (images.some((_, layer) => this.document.getMap('nodes').has(runOutputId(job.run.id, index * 6 + layer)))) throw new NanoError('interrupted', interruptedError);
    // Drop each original layer as soon as its aligned copy has been placed.
    let dimensions;
    for (let layer = 0; layer < count; layer++) {
      if (signal.aborted || terminalRun(this.document.getMap('runs').get(job.run.id)?.status)) break;
      const decoded = images.shift()(), size = imageSize(decoded.bytes);
      dimensions ||= size;
      if (decoded.format !== 'png' || !size || size.width !== dimensions.width || size.height !== dimensions.height) throw malformed();
      const image = await this.cutBack(decoded, plan, source, true), slot = index * 6 + layer;
      const asset = `${crypto.randomUUID()}.png`;
      await this.env.FILES.put(`assets/${asset}`, image.bytes, { httpMetadata: { contentType: image.contentType } });
      job.outputLabels.set(slot, { caption: `${(request.images[index].label || 'Image').slice(0, 90)} layer ${layer + 1}${layer === 0 ? ' (background)' : ''}`, layerGroup: index });
      if (this.placeOutput(job, slot, asset, imageSize(image.bytes))) result.placed++;
    }
  }

  // One connected image goes to SAM 3 once; every thing it finds there is cut out of the original and placed beside the
  // node as soon as it is ready, in reading order (cloud/extract.mjs). fal.ai bills the request once it is queued.
  async callExtract(job, index, reference, result) {
    const { request } = job, image = request.images[index], signal = job.controller.signal, settings = upscaleSettings(this.env);
    signal.throwIfAborted();
    this.startedUpscale(job, index);
    // Every image of one run looks for the same thing, so the request is turned into SAM 3's phrase once.
    job.concept ||= extractConcept(request.prompt, { key: this.env.GEMINI_API_KEY, endpoint: nanoSettings(this.env).endpoint, signal });
    const concept = await job.concept;
    const elements = await falExtract({ key: this.env.FAL_KEY, endpoint: settings.endpoint, prompt: concept, imageUrl: `data:${reference.mimeType};base64,${reference.data}`, signal, onQueued: () => { result.usd = extractUsd; } });
    result.usd = extractUsd;
    const none = () => new NanoError('bad_request', `Found no “${concept}”${concept === request.prompt ? '' : ` (from “${request.prompt}”)`} in “${image.label || 'the image'}”.`);
    if (!elements.length) throw none();
    const stopped = () => job.cancelled || terminalRun(this.document.getMap('runs').get(job.run.id)?.status);
    let number = 0;
    const fetchMask = async url => {
      const file = await fetch(url, { signal });
      if (!file.ok) throw new NanoError('upstream', 'Could not download a mask from the extractor. Try again.');
      return new Uint8Array(await file.arrayBuffer());
    };
    const place = async output => {
      if (stopped()) return;
      const asset = `${crypto.randomUUID()}.${output.format}`, caption = `${request.prompt.slice(0, 80)} ${++number}`;
      await this.env.FILES.put(`assets/${asset}`, output.bytes, { httpMetadata: { contentType: output.contentType } });
      const slot = this.nextOutput(job);
      job.outputLabels.set(slot, { caption });
      if (this.placeOutput(job, slot, asset, output.pixels)) { result.placed++; job.next++; }
    };
    if (!await cutElements(this.env, image.asset, elements, request.mode, { fetchMask, place, signal })) throw none();
  }

  async callVectorize(job, index, info, result, begin) {
    const { request } = job, image = request.images[index], signal = job.controller.signal;
    const purpose = vectorizePurpose(request), limits = referenceLimits[purpose], linked = request.vectorizer === 'ideogram';
    const prepBytes = info && this.env.IMAGES && !sendsAsIs(info, limits) ? Math.min(limits.maxBytes, MAX_IMAGE_BYTES) : 0;
    const prepare = async () => {
      begin();
      const [reference] = await this.prepareReferences([image], purpose, { name: 'Vectorize', infos: [info], stream: !linked, stored: linked });
      return reference;
    };
    const url = await falVectorize({ key: this.env.FAL_KEY, endpoint: upscaleSettings(this.env).endpoint, request, signal,
      submit: async send => {
        const start = input => {
          signal.throwIfAborted();
          this.startedUpscale(job, index);
          return send(input);
        };
        const weight = vectorizeTransferBytes(prepBytes);
        if (!linked) return this.memory.use(weight, signal, async () => start(await prepare()));
        // Only a conversion needs a lease. fal reads the stored original or copy from the Worker.
        const { key } = prepBytes ? await this.memory.use(weight, signal, prepare) : await prepare();
        const token = await signVectorizeInput(key, this.env.SESSION_SECRET);
        return start(`${request.inputOrigin}/api/vectorize-inputs/${key}?token=${token}`);
      },
      onQueued: () => { result.usd = request.model.usd; }, onResult: usd => { result.usd = usd; } });

    const svgAsset = `${crypto.randomUUID()}.svg`, key = `assets/${svgAsset}`;
    const { response, limit } = await openVectorSvg(url, signal);
    const svgBytes = await this.memory.use(vectorizeTransferBytes(limit), signal, async () => {
      const bytes = await readVectorSvg(response, limit);
      await this.env.FILES.put(key, bytes, { httpMetadata: { contentType: 'image/svg+xml' } });
      return bytes.length;
    }).finally(() => response.body?.cancel().catch(() => {}));

    // Commit the paid SVG before rasterizing, so a failed preview or a room restart leaves a downloadable result.
    job.outputLabels.set(index, { caption: `${(image.label || 'Image').slice(0, 110)} vector`, svg: { asset: svgAsset, bytes: svgBytes } });
    if (!this.placeOutput(job, index, image.asset, info?.size)) return;
    result.placed++;
    await this.onSave();

    const maxSide = info?.size ? Math.max(info.size.width, info.size.height) : svgPreviewSide;
    const sides = new Set([svgPreviewSide, 1024, 512].map(side => Math.min(side, maxSide)));
    let lastError;
    for (const side of sides) {
      const weight = vectorizeRenderBytes(svgBytes, info?.size, side);
      if (weight > Math.min(this.memory.limit, roomMemoryBudget)) continue;
      try {
        const { asset, pixels } = await this.memory.use(weight, signal, async lease => {
          const object = await this.env.FILES.get(key);
          const svg = new Uint8Array(await object.arrayBuffer());
          const preview = await rasterSvg(svg, info?.size, { maxSide: side });
          signal.throwIfAborted();
          const asset = `${crypto.randomUUID()}.png`;
          lease.resize(vectorizeTransferBytes(preview.bytes.length) + svgBytes);
          await this.env.FILES.put(`assets/${asset}`, preview.bytes, { httpMetadata: { contentType: 'image/png' } });
          return { asset, pixels: preview.pixels };
        });
        signal.throwIfAborted();
        this.document.transact(() => {
          const before = this.board();
          const next = replaceRunPreview(before, runOutputId(job.run.id, index), image.asset, asset, pixels);
          if (next) applyLocalGraph(this.document, next, before, origin);
        }, origin);
        return;
      } catch (cause) {
        signal.throwIfAborted();
        lastError = cause;
      }
    }
    if (lastError) console.error('Could not rasterize a vector preview:', lastError);
    throw new NanoError('upstream', 'The SVG could not be drawn. Download it from the result.');
  }

  startedUpscale(job, index, count = 1) {
    this.trackStarted(job.run.id, index);
    const runs = this.document.getMap('runs'), run = runs.get(job.run.id);
    if (run) this.document.transact(() => runs.set(run.id, { ...run, variantsStarted: (run.variantsStarted || 0) + count }), origin);
  }

  async callImageControl(job, index, reference, result) {
    const { request } = job, signal = job.controller.signal;
    signal.throwIfAborted();
    this.startedUpscale(job, index, request.count);
    result.seed = await falImageControl(request, index, reference, {
      key: this.env.FAL_KEY, endpoint: upscaleSettings(this.env).endpoint, signal,
      onCost: usd => { result.usd = usd; },
      place: async image => {
        signal.throwIfAborted();
        if (job.cancelled || terminalRun(this.document.getMap('runs').get(job.run.id)?.status)) return;
        const asset = `${crypto.randomUUID()}.${image.format}`;
        await this.env.FILES.put(`assets/${asset}`, image.bytes, { httpMetadata: { contentType: image.contentType } });
        const slot = this.nextOutput(job);
        job.outputLabels.set(slot, { caption: `${request.prompt.slice(0, 80)} ${slot + 1}` });
        if (this.placeOutput(job, slot, asset, image.pixels)) { result.placed++; job.next++; }
      },
    });
  }

  // A billing or key error pauses that key for everyone for a while (cloud/directory.mjs pauseKey), so the next
  // Generates are refused at once instead of each calling the provider to find out.
  pauseKeyAfter(job, causes) {
    const cause = causes.find(stopsKey);
    if (cause && job.payer) this.ctx.waitUntil(Promise.resolve().then(() => this.directory().pauseKey(job.payer, unavailable)).catch(error => console.error('Could not pause the key:', error)));
  }

  // What a call may read of its answer: what it reserved, and past that (a noisy image, an unasked-for PNG) only what
  // the room can still give (room-memory.mjs). `hold` is the call's memory lease and what it holds between answers.
  answerLimits(job, hold) {
    const reserved = job.responseCap, image = job.imageCap ? { imageLimit: job.imageCap } : {};
    if (!hold || !(job.responseLimit > reserved)) return { maxBytes: reserved, ...image };
    return { maxBytes: job.responseLimit, reserved, take: bytes => hold.lease.grow(hold.base + bytes - reserved), ...image };
  }

  // One provider call. A GPT call refused for where it came from is sent again (gpt-image.mjs). If `watch.relay` allows
  // it, the site then sends the call itself through a relay (relay.mjs): at once, and by turns with the room after each
  // pause; 'first' there starts with the relay. A failed answer leaves its status, codes and this room's data centre on
  // the error as `failure`, for the owner's alert and the run's record.
  //
  // A 524 is not the provider's answer: Cloudflare's network stops waiting for one after about two minutes ("the origin
  // did not provide an HTTP response before the default 125 seconds",
  // https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-524/, read
  // 2026-12-20), whatever limit the room sets itself. On the busiest board all 16 such failures ended 125–127 s after
  // they began and no single Nano Banana call ever answered later; about 1 in 100 calls with high thinking ran that long
  // in December 2026, the rest in a minute or less. So such a call is sent once more.
  //
  // Sent the same way again, it meets the same limit: on Dec 21 2026 a run of three variants at 2K with high thinking
  // had all three calls cut off at 125 s twice over, and failed after 251 s. The limit is on one wait for an answer
  // (Cloudflare's own advice there: "Implement status polling of large HTTP processes to avoid hitting this error"),
  // so the second time a Nano Banana call is asked to run in the background (backgroundCall) and no wait is long. A
  // call Google will not run that way is sent once more as it was. `watch.first` asks for the background from the
  // start, `watch.slow` is told when a call starts over there, and `watch.facts` is how far it has got.
  // `watch.images` holds the references left out of the request's text (request-body.mjs).
  //
  // The other codes of Cloudflare's network (520–523: the connection to the provider broke or gave "an empty, unknown, or
  // unexpected response", https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-520/,
  // read 2026-12-28) are no answer of the provider's either, and say nothing of how long the call takes: after a short
  // pause it is sent once more as it was. On Dec 28 2026 a Layers call failed with a 520 after 33 s. One resend in all,
  // whichever of these codes came first: the provider may have done, and billed, the work of the call that was lost.
  async providerCall(url, init, signal, gpt, limits, watch = {}) {
    const read = response => readImageResponse(response, { ...limits, name: gpt ? 'GPT Image' : 'Nano Banana' });
    // Only Google's calls: an OpenAI request can end with the same field and means something else by it.
    const can = !gpt && nanoCanBackground(init);
    let background = can && !!watch.first, facts = {};
    // The relays this call may still use, where the last one's call was placed, and whether the next call goes that way.
    let relays = watch.relay ? this.env.Relay : undefined, relayed, byRelay = !!relays && watch.relay === 'first';
    for (let attempt = 1, pauses = 0, gaveUp = false; ; attempt++) {
      let response, body;
      if (background) {
        ({ response, body, facts } = await this.backgroundCall(url, init, signal, read, watch));
        background = false;
      }
      if (byRelay) {
        try {
          const sent = await relayCall(relays, url, () => requestInit(init, watch.images, signal), signal);
          if (sent.response) { ({ response, place: relayed } = sent); body = await read(response); }
        } catch (cause) {
          // A relay that breaks may have sent the call already, so it is not sent again.
          cause.failure = watch.facts = { ...cause.failure, attempts: attempt, relay: true };
          throw cause;
        }
        // One that could not start sent nothing, and the rest goes on as it would without a relay.
        if (!response) {
          relays = null; byRelay = false;
          signal.throwIfAborted();
          if (attempt > 1) await abortableDelay(this.retryDelays[pauses++] ?? 0, signal);
        }
      }
      if (!response) { response = await fetch(url, requestInit(init, watch.images, signal)); body = await read(response); }
      signal.throwIfAborted();
      // What a background call went through travels with its answer, in case the answer holds no image after all.
      if (response.ok) return { response, body, ...(facts.background ? { background: facts, failure: { status: response.status, ...facts } } : {}), ...(byRelay ? { relay: relayed } : {}) };
      // A call that did run in the background is never sent again: it may still be running, and would be billed twice.
      if (response.status === 524 && !gaveUp && (!facts.background || facts.background === 'refused')) {
        gaveUp = true;
        background = can && !facts.background;
        if (background) watch.slow?.();
        continue;
      }
      if (response.status >= 520 && response.status <= 523 && !gaveUp && (!facts.background || facts.background === 'refused')) {
        gaveUp = true;
        await abortableDelay(this.resendDelay, signal);
        continue;
      }
      const misplaced = gpt && retriesForbidden(response.status, body);
      if (misplaced) {
        const pause = relays && !relayed ? 0 : this.retryDelays[pauses++];
        byRelay = !!relays && !byRelay;
        if (pause !== undefined) { await abortableDelay(pause, signal); continue; }
      }
      // Of its own place the room names only the data centre: the country is that of whoever last touched the board.
      const relay = relayed ? true : relays === null ? 'not started' : misplaced ? false : undefined;
      const failure = providerFailure(response, body, { attempts: attempt, ...facts, relay, relayLoc: relayed?.loc, ...(response.status === 403 ? { colo: (await serverPlace()).colo } : {}) });
      return { response, body, failure };
    }
  }

  // One Nano Banana call run in the background (https://aistudio.google.com/docs/background-execution): the request
  // is answered at once with an id, and the result is read by that id every few seconds, so no single wait comes near
  // Cloudflare's limit. Returns the answer of the last look, or no answer at all when Google would not take the call
  // this way, and `facts` for the run's record either way. Whatever happens, the stored call is removed from Google
  // afterwards, and stopped first if it is still running.
  //
  // The request is the one in `init` with its last field changed.
  async backgroundCall(url, init, signal, read, watch = {}) {
    const began = Date.now(), tell = facts => (watch.facts = facts);
    const created = await fetch(url, requestInit(nanoBackground(init), watch.images, signal)), first = await read(created);
    const id = typeof first?.id === 'string' && first.id.length <= 512 ? first.id : '';
    if (!created.ok || !id) return { facts: tell({ background: 'refused', created: created.status }) };
    const headers = Object.fromEntries(Object.entries(init.headers).filter(([name]) => name.toLowerCase() !== 'content-type')), at = `${url}/${encodeURIComponent(id)}`;
    let response = created, body = first, polls = 0, misses = 0, running = true, unreachable;
    const word = (value, shape) => typeof value === 'string' && shape.test(value) ? value : undefined;
    const facts = (state, code) => tell({ background: state, polls, waited: Math.round((Date.now() - began) / 1000), ...(code ? { code } : {}) });
    try {
      for (;;) {
        // A look that fails is not the call failing: it is asked again, three times at most, unless the call is gone.
        if (unreachable) { if (++misses > 3) throw unreachable; }
        else if (response.ok && body && body.status !== 'in_progress') {
          running = false;
          return { response, body, facts: facts(word(body.status, /^[a-z_]{1,40}$/) || 'unknown', word(body.errors?.[0]?.code, /^[\w.:/-]{1,100}$/)) };
        } else if (!response.ok || !body) { if (response.status === 404 || ++misses > 3) return { response, body, facts: facts('lost') }; }
        else misses = 0;
        await abortableDelay(this.pollDelays[Math.min(polls, this.pollDelays.length - 1)], signal);
        polls++;
        unreachable = undefined;
        try { response = await fetch(at, { headers, signal }); body = await read(response); }
        catch (cause) { if (signal.aborted || cause instanceof NanoError) throw cause; unreachable = cause; }
      }
    } catch (cause) {
      // Cut off or cancelled while it waited: how far it had got goes with the run's record.
      facts('in_progress');
      throw cause;
    } finally {
      this.ctx.waitUntil(this.forgetCall(at, headers, running));
    }
  }

  async forgetCall(at, headers, running) {
    try {
      const send = async (url, method) => { const response = await fetch(url, { method, headers, signal: AbortSignal.timeout(15000) }); await response.body?.cancel(); return response; };
      if (running) await send(`${at}/cancel`, 'POST');
      const removed = await send(at, 'DELETE');
      if (!removed.ok && removed.status !== 404) console.error('Google kept a finished Nano Banana call:', removed.status);
    } catch (cause) { console.error('Could not remove a finished Nano Banana call from Google:', cause?.name || cause); }
  }

  // The description lands as a text prompt beside the describe node, as with Codex; it holds no images to count.
  async callDescribe(job, { url, init }, fallback, result) {
    result.usd = job.estimateUsd;
    const gpt = job.run.provider === generators.gptImage;
    const { response, body, failure, relay } = await this.providerCall(url, init, job.controller.signal, gpt, { maxBytes: job.responseCap }, { relay: job.relay, images: job.images });
    result.usd = response.ok ? (gpt ? gptDescribeCost : describeCost)(body?.usage, fallback) : 0;
    const { text } = withFailure(() => (gpt ? gptDescribeResult : describeResult)(response.status, body), failure);
    if (relay && job.relay === 'refused') this.tellOfRelay(relay);
    if (job.cancelled || terminalRun(this.document.getMap('runs').get(job.run.id)?.status)) return;
    this.document.transact(() => {
      const before = this.board();
      const graph = placeRunText(before, { runId: job.run.id, nodeId: job.run.nodeId, run: this.document.getMap('runs').get(job.run.id), author: job.run.by, fields: { task: 'describe' }, text });
      if (graph) applyLocalGraph(this.document, graph, before, origin);
    }, origin);
  }

  // The primary lane never queues behind other runs: its call is already reserved. Extra lanes acquire before claiming
  // work, and stop waiting when the primary has claimed the last call, otherwise a full budget could deadlock a run.
  async runLanes(job, results, weights, invoke) {
    // After a restart only the calls that are missing are made; the others count with what they gave.
    const outcomes = results.map(callOutcome), order = job.order || results.map((_, index) => index), earlier = results.length - order.length;
    const runs = this.document.getMap('runs'), lanes = job.lanes || variantLanes, stopped = () => job.cancelled || job.controller.signal.aborted || terminalRun(runs.get(job.run.id)?.status);
    const waiting = new AbortController(), stop = () => waiting.abort(), signal = job.controller.signal;
    signal.addEventListener('abort', stop, { once: true });
    let next = 0;
    const lane = async primary => {
      while (next < order.length && !stopped()) {
        let lease;
        try {
          // For upscales the next image may change while waiting; reserve the largest remaining call, then shrink.
          if (!primary) lease = await this.memory.acquire(Math.max(...order.slice(next).map(index => weights[index])), waiting.signal);
          if (next >= order.length || stopped()) return;
          const index = order[next++], run = runs.get(job.run.id);
          lease?.resize(weights[index]);
          if (next === order.length) waiting.abort();
          // The rest count a call as sent once it is ready to go (startedUpscale).
          if (variantRun(job.request) || job.request.describe) this.trackStarted(job.run.id, index);
          if (run && !job.request.upscale && !job.request.extract && !job.request.vectorize && !job.request.imageControl) this.document.transact(() => runs.set(job.run.id, { ...run, variantsStarted: earlier + next }), origin);
          try { await invoke(index, results[index], lease ? { lease, base: weights[index] } : job.hold); outcomes[index] = { status: 'fulfilled' }; endCall(results[index]); }
          catch (reason) { outcomes[index] = { status: 'rejected', reason }; endCall(results[index], reason ?? new Error()); }
          // The primary lease lives on: whatever a heavy answer took goes back once that answer is stored.
          finally { if (!lease) job.hold?.lease.resize(job.hold.base); }
        } catch (cause) { if (!waiting.signal.aborted) throw cause; }
        finally { lease?.release(); }
      }
    };
    try { await Promise.all(Array.from({ length: Math.min(lanes, order.length) }, (_, index) => lane(index === 0))); }
    finally { signal.removeEventListener('abort', stop); waiting.abort(); }
    return outcomes;
  }

  async callNano(job, { url, init }, fallback, result, hold) {
    const gpt = job.run.provider === generators.gptImage, cost = gpt ? gptImageCost : nanoCost, parse = gpt ? gptImageResult : nanoResult;
    // Each call also has its own limit, so one slow answer cannot hold a lane until the whole run times out.
    const controller = new AbortController(), stop = () => controller.abort(), parent = job.controller.signal, began = Date.now();
    const late = () => { result.late = true; controller.abort(); };
    let timer = setTimeout(late, nanoTimeout), allowed = nanoTimeout;
    // A call that starts over in the background has its wait start over too, and its run waits with it.
    const watch = { first: !gpt && nanoBackgroundFirst(this.env, this.name, job.run.settings?.applied), relay: job.relay, images: job.images,
      slow: () => { clearTimeout(timer); timer = setTimeout(late, nanoTimeout); allowed = Date.now() - began + nanoTimeout; job.moreTime?.(nanoTimeout); } };
    parent.addEventListener('abort', stop);
    try {
      // The provider may bill even without an answer, so the estimate stands until the answer says otherwise.
      result.usd = job.estimateUsd;
      let { response, body, failure, background, relay } = await this.providerCall(url, init, controller.signal, gpt, { ...this.answerLimits(job, hold), ...(gpt ? { stringLimit: gptAnswerStringLimit } : {}) }, watch);
      // An answer carrying something long the board does not read still lands; the run's record names what was left out.
      if (answerDropped(body).length) job.answerNote = { ...job.answerNote, dropped: answerDropped(body) };
      // So does how an answer that came the long way round was fetched.
      if (background) job.answerNote = { ...job.answerNote, ...background };
      // A background call that ended without an answer is read with a 200; it counts like any other failed call.
      result.usd = response.ok && (!background || body?.status === 'completed' || body?.usage) ? cost(body?.usage, { ...fallback, images: gpt ? 1 : 0 }) : 0;
      const output = job.run.settings?.applied.nanoOutput;
      const { images, usage, svg } = withFailure(() => parse(response.status, body, { output, limit: output === 'svg' ? 1 : Infinity }), failure);
      // An answer without an image is no rescue, so the owner hears of one only now.
      if (background?.background === 'completed' && !watch.first) this.tellOfRescue(background);
      if (relay && job.relay === 'refused') this.tellOfRelay(relay);
      // Only the decoded bytes are needed after parsing.
      body = null;
      result.usd = cost(usage, { ...fallback, images: images.length });
      for (const image of images) {
        if (job.cancelled || terminalRun(this.document.getMap('runs').get(job.run.id)?.status)) break;
        if (fallback.imageSize === '8K' && image.format !== 'jpg') throw new NanoError('upstream', 'Nano Banana returned a non-JPEG 8K image. Try a smaller size.');
        const asset = `${crypto.randomUUID()}.${image.format}`;
        await this.env.FILES.put(`assets/${asset}`, image.bytes, { httpMetadata: { contentType: image.contentType } });
        const svgAsset = svg && `${crypto.randomUUID()}.svg`;
        if (svg) await this.env.FILES.put(`assets/${svgAsset}`, svg, { httpMetadata: { contentType: 'image/svg+xml' } });
        // Calls answer in any order; each image takes the next free output number.
        const slot = this.nextOutput(job);
        if (svg) job.outputLabels.set(slot, { svg: { asset: svgAsset, bytes: svg.length } });
        if (!this.placeOutput(job, slot, asset, imageSize(image.bytes))) break;
        job.next++; result.placed++;
      }
    } catch (cause) {
      // A call cut off while it waited in the background says how far it had got.
      if (!(result.late && !parent.aborted) && !(job.timedOut && watch.facts)) throw cause;
      const error = new NanoError('timeout', `${gpt ? 'GPT Image' : 'Nano Banana'} took longer than ${Math.round(allowed / 60000)} minutes. Try again.`);
      if (watch.facts) error.failure = { ...watch.facts };
      throw error;
    } finally { clearTimeout(timer); parent.removeEventListener('abort', stop); }
  }

  // The number of the run's next image. A tab that comes back late may bring images this room had placed before it
  // stopped, and their group: they stay, as the run's own, and the next one takes a number that is free.
  nextOutput(job) {
    const nodes = this.document.getMap('nodes'), runs = this.document.getMap('runs'), run = runs.get(job.run.id), group = `${job.run.id}-group`;
    const outputIds = [...(run?.outputIds || [])], listed = outputIds.length;
    for (let id; outputIds.includes(id = runOutputId(job.run.id, job.next)) || nodes.has(id); job.next++) if (!outputIds.includes(id)) outputIds.push(id);
    if (run && outputIds.length > listed) this.document.transact(() => runs.set(run.id, { ...run, outputIds, count: outputIds.length, ...(this.document.getMap('groups').has(group) ? { autoGroupId: group } : {}) }), origin);
    return job.next;
  }

  placeOutput(job, index, asset, dimensions, model, video) {
    let placed = false;
    this.document.transact(() => {
      const before = this.board();
      const graph = placeRunOutput(before, { runId: job.run.id, nodeId: job.run.nodeId, run: this.document.getMap('runs').get(job.run.id), author: job.run.by, output: { index, ...(job.request.upscale ? { caption: `${job.request.images[index]?.label || 'Image'} upscaled` } : job.outputLabels?.get(index)) }, asset, dimensions, model, video });
      if (graph) { applyLocalGraph(this.document, graph, before, origin); placed = true; }
    }, origin);
    return placed;
  }

  // Reserve the unknown-length download's multipart buffer, including while the queue is pending.
  async runVideo(job) {
    const { run, request, controller } = job, signal = controller.signal;
    let timer, lease, placed = 0, usd = 0, outcome = { status: 'completed' }, problem;
    try {
      timer = setTimeout(() => { job.queueTimedOut = true; controller.abort(); }, 60000);
      lease = await this.memory.acquire(videoMemoryBytes, signal);
      clearTimeout(timer); signal.throwIfAborted();
      const current = this.document.getMap('runs').get(run.id);
      if (current && active(current)) this.document.transact(() => this.document.getMap('runs').set(run.id, { ...current, status: 'running', variantsStarted: 1, startedAt: timestamp() }), origin);
      timer = setTimeout(() => { job.timedOut = true; controller.abort(); }, 14 * 60 * 1000);
      if (!job.siteOrigin) throw new NanoError('config', 'The video input origin is missing. Reload the site and try again.');
      const urls = await Promise.all(request.images.map(async image => `${job.siteOrigin}/api/video-inputs/${image.asset}?token=${await signVideoInput(image.asset, this.env.SESSION_SECRET)}`));
      const input = videoInput(request.generation, request.prompt, urls), options = { endpoint: upscaleSettings(this.env).endpoint, signal };
      const video = await falVideo({ ...options, key: this.env.FAL_KEY, model: request.generation.endpoint, images: request.images.length, input, onQueued: () => { usd = job.estimates[0]; } });
      signal.throwIfAborted();
      const asset = `${crypto.randomUUID()}.mp4`;
      let bytes;
      try { bytes = await storeVideoMp4(await videoFile(video.url, options), this.env.FILES, asset, signal); }
      catch (cause) { if (signal.aborted || cause instanceof NanoError) throw cause; throw new NanoError('upstream', `Could not store the generated video: ${String(cause.message).slice(0, 200)}`); }
      if (job.cancelled || terminalRun(this.document.getMap('runs').get(run.id)?.status)) return;
      const a = request.generation.applied, start = request.images.find(image => image.role === 'start') || request.images.find(image => image.role === 'end');
      if (this.placeOutput(job, 0, asset, undefined, undefined, { name: request.target.data.text.trim().slice(0, 120) || videoModels[a.videoModel].name, ...a, duration: request.generation.outputSeconds, endpoint: request.generation.endpoint, usd, bytes, ...(start ? { poster: start.asset, aspect: start.aspect } : {}) })) placed = 1;
    } catch (cause) {
      problem = problemKind(cause, job);
      outcome = { status: 'failed', error: job.queueTimedOut ? roomBusy : job.timedOut ? 'Video generation took longer than 14 minutes. Try again.' : cause instanceof NanoError ? cause.message : 'Video generation failed. Try again.' };
      if (!(cause instanceof NanoError) && !signal.aborted) console.error('Video generation failed:', cause);
      this.pauseKeyAfter(job, [cause]);
    } finally {
      clearTimeout(timer); lease?.release(); this.nanoJobs.delete(run.id);
      this.writeRun(run.id, { ...(job.cancelled ? { status: 'cancelled' } : outcome), count: placed, usd }, problem);
      try { await this.directory().settleNano(job.reservations[0], { images: placed, usd }); } catch (cause) { console.error('Could not record video usage:', cause); }
      await this.onSave().catch(cause => console.error('Could not save video board:', cause));
    }
  }

  // One clip through AIMoCap (cloud/mocap.mjs). The clip streams from R2 and the results stream back into it, so the room
  // holds a download's part buffer only while storing; waiting on AIMoCap holds no memory. The limit stays under the
  // 15 minutes the room is kept alive for a run. AIMoCap documents no cancel: Cancel stops polling and placement, and a clip
  // it already admitted stays charged at its estimate.
  async runMocap(job) {
    const { run, request, controller } = job, signal = controller.signal, { resolved } = request, runs = this.document.getMap('runs');
    const update = fields => { const current = runs.get(run.id); if (current && active(current)) this.document.transact(() => runs.set(run.id, { ...current, ...fields }), origin); };
    let timer, lease, placed = 0, usd = 0, outcome = { status: 'completed' }, problem;
    try {
      update({ status: 'running', startedAt: timestamp() });
      timer = setTimeout(() => { job.timedOut = true; controller.abort(); }, mocapTimeout);
      const result = await generateMocap({ env: this.env, request, signal, ...this.mocapOptions, onStarted: () => update({ variantsStarted: 1 }), onAdmitted: () => { usd = job.estimates[0]; } });
      lease = await this.memory.acquire(videoMemoryBytes, signal);
      let fbx;
      try { fbx = await storeGeneratedModel(await result.file(result.fbxUrl), this.env.FILES, crypto.randomUUID(), signal); }
      catch (cause) { if (signal.aborted || cause instanceof NanoError) throw cause; console.error('Could not store the mocap FBX:', cause); throw new NanoError('upstream', `The mocap service returned an FBX the board can’t store: ${String(cause?.message || cause).slice(0, 200)}`); }
      if (!fbx.asset.endsWith('.fbx')) { await this.env.FILES.delete(`assets/${fbx.asset}`).catch(() => {}); throw new NanoError('upstream', 'The mocap service returned a file that is not an FBX.'); }
      // The preview only shows the tracking; a clip whose preview can't be stored still delivers its FBX.
      let preview;
      if (result.previewUrl) try { const asset = `${crypto.randomUUID()}.mp4`; preview = { preview: asset, previewBytes: await storeVideoMp4(await result.file(result.previewUrl), this.env.FILES, asset, signal, maxMocapBytes) }; }
      catch (cause) { if (signal.aborted) throw cause; console.error('Could not store the mocap preview:', cause); }
      lease.release(); lease = null;
      if (job.cancelled || terminalRun(runs.get(run.id)?.status)) return;
      const source = resolved.source, label = (source.label || 'Video').trim().slice(0, 113);
      if (this.placeOutput(job, 0, fbx.asset, undefined, { name: `${label} mocap`, animated: true, ...(preview || (source.poster ? { poster: source.poster } : {})), mocapSettings: mocapOutputSettings(resolved),
        source: { nodeId: source.nodeId, name: label }, bytes: fbx.bytes, usd })) placed = 1;
    } catch (cause) {
      if (cause?.refunded) usd = 0; // AIMoCap gave the credit back (cloud/mocap.mjs jobError).
      problem = problemKind(cause, job);
      outcome = { status: 'failed', error: job.timedOut ? `Mocap took longer than ${mocapTimeout / 60000} minutes. Try again.` : cause instanceof NanoError ? cause.message : cause?.name === 'TypeError' ? 'Could not reach the mocap service. Try again.' : 'Mocap failed. Try again.' };
      if (!(cause instanceof NanoError) && !signal.aborted) console.error('Mocap failed:', cause);
      this.pauseKeyAfter(job, [cause]);
    } finally {
      clearTimeout(timer); lease?.release(); this.nanoJobs.delete(run.id);
      this.writeRun(run.id, { ...(job.cancelled ? { status: 'cancelled' } : outcome), count: placed, usd }, problem);
      try { await this.directory().settleNano(job.reservations[0], { images: placed, usd }); } catch (cause) { console.error('Could not record mocap usage:', cause); }
      await this.onSave().catch(cause => console.error('Could not save the board after mocap:', cause));
    }
  }

  // One request per variant, a few side by side. A call that failed is not made again by itself, since it could be billed
  // twice; one lost with its room is (run-restart.mjs), and then `job` carries what the others gave.
  async runNano(job) {
    if (job.request.video) return this.runVideo(job);
    if (job.request.mocap) return this.runMocap(job);
    const { run, request, controller } = job, fallback = job.measure || { promptLength: request.prompt?.length || 0, references: request.images.length + (request.mask ? 1 : 0) };
    const name = request.retopo ? 'Retopology' : request.tool ? 'Meshy tools' : request.model3d ? '3D generation' : request.upscale ? 'The upscale' : request.extract ? 'Extract' : request.vectorize ? 'Vectorize' : request.layers ? 'Layers' : request.imageControl ? 'ControlNet' : run.provider === generators.gptImage ? request.describe ? 'GPT' : 'GPT Image' : request.describe ? 'Gemini' : 'Nano Banana';
    const variants = variantRun(request);
    let limit = request.model3d ? 14 * 60 * 1000 : request.layers || request.scale === 8 ? Math.min(14, 5 * job.reservations.length + (request.scale === 8 ? 5 : 0)) * 60000 : request.vectorize ? vectorizeTimeout(request.vectorizer, job.reservations.length) : variants || request.imageControl ? variantRunTimeout(job.reservations.length, job.lanes) : nanoTimeout;
    const tooLong = () => `${name} took longer than ${Math.round(limit / 60000)} minutes. Try again.`;
    const results = job.results ||= job.reservations.map(() => ({ placed: 0, usd: 0 }));
    let outcome = { status: 'completed' }, timer, primary, running = false, problem, began;
    const expire = () => { job.timedOut = true; controller.abort(); };
    const begin = () => {
      if (running) return;
      running = true;
      clearTimeout(timer);
      const runs = this.document.getMap('runs'), current = runs.get(run.id);
      if (current && active(current)) this.document.transact(() => runs.set(run.id, { ...current, status: 'running', startedAt: timestamp() }), origin);
      began = Date.now();
      timer = setTimeout(expire, limit);
    };
    // A call that starts over in the background (providerCall) gets its wait again; the run lasts at least as long,
    // within the longest any run may take.
    job.moreTime = ms => {
      if (!running || job.timedOut) return;
      const now = Date.now(), until = Math.min(began + longestRun, Math.max(began + limit, now + ms));
      limit = until - began;
      clearTimeout(timer);
      timer = setTimeout(expire, until - now);
    };
    try {
      const gpt = run.provider === generators.gptImage, purpose = referencePurpose(request, gpt);
      const infos = request.retopo || request.tool ? [] : (request.inspected ||= await this.inspectReferences(referenceInputs(request)));
      if (request.scale === 8 && infos.some(info => info?.alpha)) throw new NanoError('bad_request', generationReasons.opaque8k);
      timer = setTimeout(() => { job.queueTimedOut = true; controller.abort(); }, queueWaitTimeout(limit));
      let calls;
      if (job.order && !job.order.length) calls = results.map(callOutcome);
      else if (request.model3d) {
        // All fal jobs can be submitted while up to four waits leave two connections for a download and its R2 write.
        job.model3dWaits = new MemoryBudget(4);
        job.seeds = new Set();
        job.sent = [];
        calls = await Promise.allSettled(results.map((result, index) => request.retopo ? this.callRetopo(job, index, result, begin) : request.tool ? this.callMeshyTool(job, index, result, begin) : this.callModel3d(job, index, result, begin)));
      } else if (request.vectorize) {
        job.outputLabels = new Map();
        // The single lane acquires memory for each phase and leaves it free while fal is working.
        calls = await this.runLanes(job, results, results.map(() => 0), (index, result) => this.callVectorize(job, index, infos[index], result, begin));
      } else {
        const rawBytes = Math.min(infos.reduce((sum, info) => sum + (info?.bytes || 0), 0), referenceLimits[purpose].totalBytes ?? Infinity);
        const applied = run.settings?.applied, svg = applied?.nanoOutput === 'svg';
        const encoded = base64Bytes(rawBytes), output = expectedOutputBytes({ gpt, png: gpt || svg || applied?.background === 'transparent', svg, imageSize: applied?.imageSize || (svg ? '2K' : undefined), describe: request.describe });
        const nanoUpscale = request.upscale && request.upscaler === upscalers.nanoBanana;
        const exclusive = request.layers || applied?.imageSize === '8K' || (nanoUpscale && request.scale === 8);
        job.responseCap = exclusive ? Math.min(request.layers ? maxLayerResponseBytes : maxImageResponseBytes, maxImageResponseBytes - encoded)
          : imageResponseCap(nanoUpscale ? upscaleOutputBytes({ nano: true, scale: request.scale }) : output);
        // An 8K JPEG can pass the 30 MB a board image normally holds; such calls run alone, so one image may use the cap.
        job.imageCap = exclusive && !request.layers ? job.responseCap : undefined;
        job.responseLimit = exclusive ? job.responseCap : Math.max(job.responseCap, imageResponseLimit({ imageSize: nanoUpscale ? `${request.scale}K` : applied?.imageSize || (svg ? '2K' : undefined), describe: request.describe }));
        const imageWeight = bytes => streamImageCallBytes(bytes, job.responseCap, exclusive);
        const layerWeights = request.layers && request.tiers.map(() => imageWeight(2 * encoded));
        const upscaleWeights = request.upscale && infos.map(info => {
          const bytes = base64Bytes(info?.bytes || 0) + 4096;
          return nanoUpscale ? imageWeight(bytes) : callMemoryBytes(bytes, upscaleOutputBytes({ scale: request.scale, source: info?.size }));
        });
        // Variants and descriptions keep their references as files, written into each call as it is sent (request-body.mjs),
        // and one of them twice while it is read. The rest hold theirs as base64, and once more in the request.
        const plain = variants || !!request.describe, promptBytes = request.prompt ? requestBytes(JSON.stringify(request.prompt)) : 0;
        const largest = Math.min(rawBytes, Math.max(0, ...infos.map(info => info?.bytes || 0)));
        const callWeight = plain ? imageWeight(2 * (promptBytes + 4096 + infos.length * 512)) : request.upscale ? Math.max(...upscaleWeights) : request.layers ? Math.max(...layerWeights) : request.extract ? callMemoryBytes(encoded + 4096, extractCallBytes) : encoded + promptBytes + 4096 + imageControlDownloadBytes;
        primary = await this.memory.acquire((plain ? rawBytes + Math.max(largest, callWeight) : 2 * encoded + callWeight) + (request.hard ? 24 * 1024 * 1024 : 0), controller.signal);
        controller.signal.throwIfAborted();
        begin();
        const hard = request.hard ? await this.prepareNanoMask(request, name).catch(() => null) : null;
        const references = hard?.references || await this.prepareReferences(referenceInputs(request), purpose, { name, infos,
          raw: plain || !!request.layers, pair: request.mask ? [0, request.images.length] : [] });
        const mask = hard?.mask || (request.mask ? references.pop() : undefined);
        controller.signal.throwIfAborted();
        if (request.extract || request.layers || request.imageControl || svg) job.outputLabels = new Map();
        if (request.extract) {
          const weights = references.map(reference => callMemoryBytes(reference.data.length + 4096, extractCallBytes));
          primary.resize(references.reduce((sum, reference) => sum + reference.data.length, 0) + Math.max(...weights));
          calls = await this.runLanes(job, results, weights, (index, result) => this.callExtract(job, index, references[index], result));
        } else if (request.layers) {
          calls = await this.runLanes(job, results, layerWeights, (index, result) => this.callLayers(job, index, references[index], result));
        } else if (request.imageControl) {
          const groups = request.groups.map(group => group.map(i => references[i]));
          const weights = groups.map(group => group.reduce((sum, ref) => sum + ref.data.length, promptBytes + 4096 + imageControlDownloadBytes));
          primary.resize(references.reduce((sum, reference) => sum + reference.data.length, 0) + Math.max(...weights));
          calls = await this.runLanes(job, results, weights, (index, result) => this.callImageControl(job, index, groups[index], result));
        } else if (request.upscale) {
          const weights = references.map(reference => {
            const bytes = reference.data.length + 4096;
            return nanoUpscale ? imageWeight(bytes) : callMemoryBytes(bytes, upscaleOutputBytes({ scale: request.scale, source: reference.size }));
          });
          job.hold = { lease: primary, base: references.reduce((sum, reference) => sum + reference.data.length, 0) + Math.max(...weights) };
          primary.resize(job.hold.base);
          calls = await this.runLanes(job, results, weights, (index, result, hold) => this.callUpscale(job, index, references[index], result, hold));
        } else {
          // One text per run, and one copy of its images, which go before the run is over.
          const images = job.images = new Map(), sent = references.map(reference => leaveOut(images, reference));
          const generation = variants && resolveGeneration(request.target, gpt ? generators.gptImage : generators.nanoBanana, { referenceSize: references[0]?.size, mask: !!mask });
          if (hard && generation.unsupported.aspectRatio) {
            const runs = this.document.getMap('runs');
            this.document.transact(() => runs.set(run.id, { ...runs.get(run.id), ...runSettings(generation) }), origin);
          }
          const call = gpt && request.describe ? gptDescribeRequest(request.prompt, sent, { key: this.env.OPENAI_API_KEY, endpoint: gptImageSettings(this.env).endpoint })
            : gpt ? gptImageRequest(request.prompt, sent, { key: this.env.OPENAI_API_KEY, endpoint: gptImageSettings(this.env).endpoint, mask: mask && leaveOut(images, mask), ...generation.gpt })
            : nanoRequest(hard?.prompt || request.prompt, sent, { key: this.env.GEMINI_API_KEY, endpoint: nanoSettings(this.env).endpoint }, request.describe ? describeModel : nanoModel, { ...generation?.applied, mask: hard?.mask });
          const resident = [...images.values()].reduce((sum, bytes) => sum + bytes.length, 2 * call.init.body.length), weight = imageWeight(2 * call.init.body.length);
          job.hold = { lease: primary, base: resident + weight };
          primary.resize(job.hold.base);
          calls = await this.runLanes(job, results, results.map(() => weight), (index, result, hold) => request.describe ? this.callDescribe(job, call, fallback, result) : this.callNano(job, call, fallback, result, hold));
        }
      }
      const failures = calls.filter(call => call.status === 'rejected').map(call => call.reason);
      this.pauseKeyAfter(job, failures);
      if (failures.length === calls.length && !((request.imageControl || request.layers || request.vectorize) && results.some(result => result.placed))) throw failures[0];
      if (request.imageControl && results.length === 1 && Number.isSafeInteger(results[0].seed)) outcome.controlResultSeed = results[0].seed;
      // Some variants (or images) arrived: the run succeeds, and History says what the others ran into.
      if (failures.length) {
        const reason = job.timedOut ? tooLong() : failures[0] instanceof NanoError ? failures[0].message : `${name} failed.`;
        const partial = request.imageControl ? 'input images had errors' : `${request.model3d ? 'models' : request.upscale || request.extract || request.vectorize || request.layers ? 'images' : 'variants'} failed`;
        problem = problemKind(failures[0], job);
        outcome = { status: 'completed', error: request.vectorize && calls.length === 1 ? reason : `${failures.length} of ${calls.length} ${partial}: ${reason}`, ...failureOf(failures[0]) };
      }
    } catch (cause) {
      problem = problemKind(cause, job);
      outcome = { status: 'failed', error: job.queueTimedOut ? roomBusy : job.timedOut ? tooLong() : cause instanceof NanoError ? cause.message
        : cause?.name === 'TypeError' ? `Could not reach ${request.upscale ? 'the upscaler' : request.extract ? 'the extractor' : name}. Try again.` : `${name} failed. Try again.`, ...failureOf(cause) };
      if (!(cause instanceof NanoError) && !job.cancelled && !controller.signal.aborted) console.error(`${name} failed:`, cause);
      this.pauseKeyAfter(job, [cause]);
    } finally {
      clearTimeout(timer);
      if (job.images) dropImages(job.images);
      primary?.release();
      this.nanoJobs.delete(run.id);
      const current = this.document.getMap('runs').get(run.id);
      this.writeRun(run.id, { ...(job.cancelled ? { status: 'cancelled' } : outcome), count: current?.outputIds?.length || 0, ...(request.vectorize ? { usd: results.reduce((sum, result) => sum + result.usd, 0) } : {}), ...(job.report ? { report: job.report } : {}), ...(job.answerNote ? { answer: job.answerNote } : {}) }, problem);
      this.foldRun(run.id);
      // An extract records one image per image it cut something out of, however many things it found there.
      // A call made again after a restart also costs what the lost one may have cost.
      const settled = job.reservations.map((id, index) => ({ id, images: request.extract || request.tool ? Math.min(1, results[index].placed) : results[index].placed, usd: results[index].usd + (job.lost?.[index] || 0) }));
      let paid = true, saved = true;
      const unpaid = cause => { paid = false; console.error(`Could not record ${name} usage:`, cause); };
      if (variants || request.model3d || request.imageControl || request.layers) { try { await this.directory().settleNanoMany(settled); } catch (cause) { unpaid(cause); } }
      else for (const { id, ...usage } of settled) { try { await this.directory().settleNano(id, usage); } catch (cause) { unpaid(cause); } }
      // Paid results are saved before the room may sleep, even when nobody is connected to flush them.
      await this.onSave().catch(cause => { saved = false; console.error(`Could not save the board after ${name}:`, cause); });
      // Forgotten only once both are done: until then a room that starts again can still settle the run, or finish it.
      if (paid && saved) this.trackVariants(run.id, null);
      else if (saved && job.kept) this.trackVariants(run.id, { results: finishedCalls(results) });
    }
  }
}

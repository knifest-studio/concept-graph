import { objectEditNanoOnly, staleObjectEdit } from './object-edits.mjs';
import { PromptHeightHandle, ShowFullPrompt, hiddenBelow, textHeights } from './PromptHeight.jsx';
import { videoFile, videoMetadata, videoPoster } from './video-upload.mjs';
import { VideoPrompt, VideoNode as VideoCard } from './VideoNode.jsx';
import { Model3dPrompt } from './Model3dPrompt.jsx';
import { RetopoPrompt } from './RetopoPrompt.jsx';
import { retopoTask, isRetopo, maxRetopoModels } from './retopo-generation.mjs';
import { MocapPrompt } from './MocapPrompt.jsx';
import { MeshyToolPrompt } from './MeshyToolPrompt.jsx';
import { meshyToolTask, isMeshyTool, meshyToolDefaults, meshyToolKeys } from './meshy-tools.mjs';
import { mocapTask, isMocap, mocapDefaults } from './mocap-generation.mjs';
import { meshViews, rememberModel3d, rememberedModel3d } from './model3d-generation.mjs';
import { videoTask, isVideo, videoModels, videoRoles, clipRoles, videoSpeeds, videoSpeedOf } from './video-generation.mjs';
import { mocapState, videoState } from './generator.mjs';
import { connectionProblem, connectedSources, imageReference, imageWidths, videoConnectionInputs, videoSource } from '../graph.mjs';
import { track, analyticsView, analyticsReady, analyticsViewport, analyticsVia } from './analytics.mjs';
import { promptAnalytics } from './generation-analytics.mjs';
import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo, useContext, useId } from 'react';
import { createRoot } from 'react-dom/client';
import { createPortal, flushSync } from 'react-dom';
import { ReactFlow, ReactFlowProvider, Background, BaseEdge, getBezierPath, Handle, useUpdateNodeInternals, NodeResizer, NodeResizeControl, Position, SelectionMode, ViewportPortal, applyNodeChanges, applyEdgeChanges, useReactFlow, useNodesInitialized, useStore, useStoreApi } from '@xyflow/react';
// React Flow's own drag helper (pinned by @xyflow/react), so the selection box's inside drags a selection like React Flow does.
import { XYDrag } from '@xyflow/system';
import '@xyflow/react/dist/style.css';
import './style.css';
import { formatDuration, runElapsed } from '../timing.mjs';
import { codexGenerator, withGenerator, onePromptImages, sameGeneration, withModelGeneration, inheritedGeneration, generatorOf, takesGenerationSettings, generationReasons, generators, maxNodes, runInputList, templatePalette, templateColor, nextTemplateColor, templateSnapshot, variableRowsHeight, filledInstructions, describeTask, isDescribe, imageSize, nodeSize, captionHeight, model3dTask, modelNames, modelers, modelerOf, maxModel3dImages, upscaleTask, upscalers, upscalerOf, upscaleScale, maxUpscaleImages, resolutionLabel, imageName, uniqueImageName, nameImageConnections, uniqueModelName, modelSource, splitTask, maxSplitImages, splitGrid, extractTask, vectorizeTask, maxVectorizeImages, setVectorizeOptions, layersTask, maxLayersImages, maxExtractImages, poseTask, controlnetTask, isImageControl, poseDetectorOf, selectedMaps, mapLabels, preparedMapKind, controlRoles } from '../graph.mjs';
import { ButtonHelp } from './ButtonHelp.jsx';
import { nodeClipboardType, selectedGraph, readNodeClipboard, cloneSelection, copyImageToClipboard } from './clipboard.mjs';
import { historyPeople as peopleInHistory, runsBy } from './history-filter.mjs';
import { duplicateGesture, dropDrag, handBackSelection, handOverSelection, planDragDuplicate, positionChanges, retargetDrag } from './duplicate-drag.mjs';
import './duplicate-drag.css';
import { connectionColor, edgeDropCreatesPrompt, promptOverflows, arrowTargetAt, boardExtent, detachArrows, slideshowState, steppedSlide, slideshowOf, frameBox, foldedShift, cleanGroups, pruneGroups, ungroupTargets, canvasView, createViewCache, viewSize as measureView, visibleTitles, moveGroup, sectionContents, captureSections, moveCaptured, wrapBounds, alignSelection, freshOutputNodes, mergeAddedGroups, preserveFreshOutputGroups, mergeRemoteImageCaptions, preserveRemoteImageCaptions, stampTargetAt, attachStampAt, boxTouches, curveTouches, boxSelection, reselect, selectionBounds } from './canvas.mjs';
import { batchKinds, connectionPlan, readingOrder } from './multi-connect.mjs';
import { Port } from './port.jsx';
import { cloudHelperDownload, fetchHelperArchive, helperOutdated } from './helper-download.mjs';
import { detectPlatform, loopbackBlocked } from './platform-detection.mjs';
import { useCanvasImage, useImageButtonZoom } from './canvas-image-hooks.jsx';
import { archiveEntries, downloadAsset, downloadTargets, fileBase, zipImages } from './image-download.mjs';
import { NodeContextMenu } from './NodeContextMenu.jsx';
import { agoForms, boardFromPath, nodeFromHash, nodePath, pageFromHash, pageHash, relativeTime } from './cloud-boards.mjs';
import { agentShownMs } from './BoardPresence.jsx';
import { AnnotationTools, ArrowNode, AuthorBadge, ColorPicker, DrawingNode, TextboxNode, LaserLayer, LightAnnotation, SectionPreview, ShapeNode, StickyNode, StampNode, StrokePreview } from './BoardAnnotations.jsx';
import { laserColor, laserCursor, laserGoneMs, laserIdleMs, trimLaser } from './laser.mjs';
import { arrowPalette, arrowPosition, shiftArrow, boardAuthor, stamps, drawingFromStroke, isAnnotation, penPalette, reconcileArrows, shapeDefault, shapePalette, simplifyStroke, textboxSize, textboxWidths, stickyPalette, contrastColor, reconcileStampAttachments } from './annotations.mjs';
import { cleanSections, maxSections, mergeSections, nextSectionName, sectionDefault, sectionMinimum, sectionPalette } from './sections.mjs';
import { captureHistory, cleanEdges, cleanNodes, historySignature, snapshotSignature } from './history.mjs';
import { NodeTemplatePicker } from './NodeTemplatePicker.jsx';
import { CustomNodesCard } from './CustomNodesCard.jsx';
import { CustomNodeActions } from './CustomNodeActions.jsx';
import { CopyCustomNodes } from './CopyCustomNodes.jsx';
import { discoveryKey, plainPrompt, readDiscovery, reusableDuplicate, writeDiscovery, invitationDue } from './custom-node-discovery.mjs';
import { GeneratorButtons, VariantRow } from './GeneratorPicker.jsx';
import { DeckAnimation } from './DeckAnimation.jsx';
import { GenerationSettings } from './GenerationSettings.jsx';
import { appliedSummary, settingsSummary } from './generation-settings.mjs';
import { CompareImages } from './CompareImages.jsx';
import { ZoomableImage } from './ImageZoom.jsx';
import { RunInputs } from './RunInputs.jsx';
import { ModelNode as ModelCard, ModelDialog } from './ModelNode.jsx';
import { modelFile, modelExtension, modelInputAccept, groupModelFiles, checkModelBatch, checkModelFile, modelPoster, supportedModelFormats } from './model-upload.mjs';
import { ImageEditor } from './ImageEditor.jsx';
import { ResizeDialog } from './ResizeDialog.jsx';
import { StoryboardSplitDialog } from './StoryboardSplitDialog.jsx';
import { panelLayout } from './storyboard-split.mjs';
import { SplitNode } from './SplitNode.jsx';
import { ExtractNode, VectorizeNode, LayersNode, ImageControlNode } from './ExtractNode.jsx';
import { splitPlacement, splitSources } from './split-node.mjs';
import { cutStoredImage, rememberedSplit, rememberSplit, splitError } from './split-panels.mjs';
import { hasGenerationPrompt, imageAspect as pixelAspect, imageAssets, originalAsset, resizedImageData, restoreSizeData } from './image-edits.mjs';
import { defaultResizeSide, loadResizeImage, resizeAllTargets, resizeTarget, saveResizedImage, shrinkUpload, sizeText } from './image-resize.mjs';
import { FirstPromptHint, dismissFirstPromptHint, firstPromptHintDismissed, firstPromptStep } from './FirstPromptHint.jsx';
import { dollars, generatorKind, nanoState, extractState, vectorizeState, imageControlState, promptGenerators, readLastGenerators, rememberGenerator, startingGenerator, usesSiteGenerator, withReferenceCaps } from './generator.mjs';
import { imageInfo } from './image-info.mjs';
import { outlineSvg, svgShapeCount } from './svg-view.mjs';
import { RunDiagnostics } from './RunDiagnostics.jsx';
import { GenerationTray, trayCollapsedFor } from './GenerationTray.jsx';
import { PendingNode, useWaitingVideos } from './PendingNode.jsx';
import { ImageReveal, ImageRevealContext } from './ImageReveal.jsx';
import { runPlaceholders } from './run-placeholders.mjs';
import { PendingEdge } from './PendingEdge.jsx';
import { ConnectionNumbers, NumberedEdge } from './NumberedEdge.jsx';
import { connectionNumbers, curveOf } from './edge-numbers.mjs';
import { observePendingSpawns, pendingPulseKeyframes } from './pending-animation.mjs';
import { generationFocusNodes, runRemains } from './generation-tray.mjs';
import { switchNodeTemplate, templateFromNode, setNodeVariable } from './node-template.mjs';
import { NodeVariables } from './NodeVariables.jsx';
import { TemplateVariables } from './TemplateVariables.jsx';
import { variableDraft, variablesFromDrafts } from './template-variables.mjs';
import { GettingStarted, useGettingStarted } from './GettingStarted.jsx';
import { HelpMenu } from './HelpMenu.jsx';
import { bindingLabel, matchShortcut, platformIsMac, shortcutHint, withShortcut } from './shortcuts.mjs';
import { getShortcutOverrides, replaceShortcutOverrides, savedShortcuts, subscribeShortcutOverrides } from './shortcut-preferences.mjs';
import { useShortcutOverrides } from './useShortcutOverrides.jsx';
import { installBackdropClose } from './backdrop-close.mjs';
import { toastRoom } from './toast-room.mjs';
import { keepDialogFocus, restoreDialogFocus } from './dialog-focus.mjs';
import { NodeFeedback, useInteractionFeedback } from './InteractionFeedback.jsx';
import { useDictationLanguage, usePromptDictation } from './usePromptDictation.jsx';
import { BoardPages } from './BoardPages.jsx';
import { BoardOverview } from './BoardOverview.jsx';
import { overviewAt, overviewHit } from './board-overview.mjs';
import { useThemePreference } from './useThemePreference.jsx';
import { Preferences } from './Preferences.jsx';
import { BoardMenu } from './BoardMenu.jsx';
import { generationChip, usageRemaining } from './generation-chip.mjs';
import { popoverPosition } from './popover-position.mjs';
import { boundingBox, cardSize, revealViewport } from './node-placement.mjs';
import { plural, t } from './i18n.mjs';
import { shortWhen } from './when.mjs';
import { rich } from './i18n-rich.jsx';
import { arrangeLayers, maxLayer, nextLayer, stackOnTop } from './layers.mjs';
import { assignPage, boardPages, defaultPageId, defaultPages, maxPages, mergePages, nextPageName, nodePage, pageContent, pageName, pageResolver, openingViewport, readPagePreference, resolvePage, storedPages, writePagePreference } from './pages.mjs';
import { checklistSteps, gettingStartedKey, generationRequired, generationReadiness, generationIntent, intentUnchanged, inputLabel, freePromptPosition, freeSpot, focusViewport } from './onboarding.mjs';
import { CanvasContext, useCanvas, useCanvasValue, useDetail } from './canvas-context.jsx';
import { withArchived } from './run-archive.mjs';
import { createCanvasStore, detailLevel, inputCounts, latestCommands, outsideViewport, runAuthor, runLookups, shallowEqual, generationKey, nodeStarting } from './canvas-store.mjs';

const cloud = import.meta.env.VITE_CONCEPT_GRAPH_CLOUD === '1';
const hosted = !cloud && import.meta.env.VITE_CONCEPT_GRAPH_HOSTED === '1';
const PoseEditor = cloud ? React.lazy(() => import('./PoseEditor.jsx')) : null;
const UpdateNotice = cloud ? React.lazy(() => import('./UpdateNotice.jsx').then(module => ({ default: module.UpdateNotice }))) : null;
const CloudWorkspace = cloud ? React.lazy(() => import('./CloudWorkspace.jsx')) : null;
const helperOrigin = 'http://127.0.0.1:43170';
let helperToken = '';
const endpoint = url => hosted ? helperOrigin + url : url;
const tokenUrl = url => hosted ? `${endpoint(url)}${url.includes('?') ? '&' : '?'}token=${encodeURIComponent(helperToken)}` : url;
const assetUrl = asset => tokenUrl(`/assets/${asset}`);
if (hosted) {
  const policy = document.createElement('meta');
  policy.name = 'referrer'; policy.content = 'no-referrer'; document.head.appendChild(policy);
}
async function request(url, options = {}) {
  const { helper = false, ...init } = options;
  const localHelper = hosted || (cloud && helper);
  const headers = new Headers(init.headers || {});
  if (localHelper) headers.set('X-Concept-Graph-Token', helperToken);
  return fetch(localHelper ? helperOrigin + url : url, { ...init, headers, ...(localHelper ? { targetAddressSpace: 'loopback', credentials: 'omit', cache: 'no-store' } : {}) });
}
const id = () => crypto.randomUUID();
// Clearing a selection copies only what was selected, so unchanged cards keep their identity and do not re-render.
const deselected = item => item.selected ? { ...item, selected: false } : item;
// A card that folds or unfolds changes size; its old measurement would misplace its connections until React Flow re-measures.
const refolded = (node, collapsed) => { const { measured, ...rest } = node; return { ...rest, data: { ...node.data, collapsed } }; };
const busy = run => ['running', 'queued'].includes(run?.status);
// How long the camera waits after a model button is clicked before showing that run's first result.
const revealPause = 1500;
// Deleting this many nodes and sections at once asks first.
const bulkDeleteCount = 20;
// Only an explicit selection is aligned, so drawings and stamps around other nodes never shift by accident.
const alignIds = scoped => new Set([...scoped.nodes.filter(node => node.selected).map(node => node.id), ...scoped.groups.filter(group => group.selected).flatMap(group => group.nodeIds)]);
const finishBoardEdit = () => { const element = document.activeElement; if (element?.matches('.sticky-node textarea,.textbox-editor,.group-name-input,.section-name-input')) flushSync(() => element.blur()); };

function Icon({ name, size = 18 }) {
  const paths = {
    info: <><circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/></>,
    film: <><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m10 9.2 4.8 2.8-4.8 2.8Z"/></>,
    cube: <><path d="m12 3 9 5v8l-9 5-9-5V8Z"/><path d="m3 8 9 5 9-5m-9 5v8m-5-16 9 5"/></>,
    bone: <path d="M17 10c.7-.7 1.69 0 2.5 0a2.5 2.5 0 1 0 0-5 .5.5 0 0 1-.5-.5 2.5 2.5 0 1 0-5 0c0 .81.7 1.8 0 2.5l-7 7c-.7.7-1.69 0-2.5 0a2.5 2.5 0 0 0 0 5c.28 0 .5.22.5.5a2.5 2.5 0 1 0 5 0c0-.81-.7-1.8 0-2.5Z"/>,
    mesh: <><path d="m12 3 9 5v8l-9 5-9-5V8Z"/><path d="M12 12V3m0 9 9-4m-9 4 9 4m-9-4v9m0-9-9 4m9-4L3 8"/></>,
    compare: <><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M12 2v20m-5-12-2 2 2 2m10-4 2 2-2 2"/></>,
    split: <><rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M9 3v18m6-18v18M3 9h18M3 15h18"/></>,
    layers: <><path d="m12 3 9 5-9 5-9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 16 9 5 9-5"/></>,
    pose: <><circle cx="12" cy="4" r="2"/><path d="M5 10l7-2 7 2m-7-2v7m0 0-5 6m5-6 5 6"/></>,
    mocap: <><circle cx="14" cy="4" r="2"/><path d="m9 21 2.5-6 3 2.5V22m-3.5-7 1-6 4 2.5 3-1M12.5 9 8 11l-1.5 3M2 9h3M2 13h2.5M2 17h4"/></>,
    controlnet: <><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m6 16 4-5 3 3 2-2 3 4m-3-8h2"/></>,
    vectorize: <><path d="M5 18c0-7 12-5 12-12M5 6h12M5 18h13"/><path d="M3 16h4v4H3zm12-12h4v4h-4z"/></>,
    extract: <><path d="M4 8V5a1 1 0 0 1 1-1h3m8 0h3a1 1 0 0 1 1 1v3m0 8v3a1 1 0 0 1-1 1h-3m-8 0H5a1 1 0 0 1-1-1v-3"/><circle cx="12" cy="10" r="2.6"/><path d="M7.5 17.5c.7-2.3 2.4-3.6 4.5-3.6s3.8 1.3 4.5 3.6"/></>,
    sound: <><path d="M11 4 6 8H3v8h3l5 4Z"/><path d="M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/></>,
    muted: <><path d="M11 4 6 8H3v8h3l5 4Z"/><path d="m16 9 6 6m0-6-6 6"/></>,
    mic: <><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8"/></>,
    group: <><rect x="3" y="3" width="18" height="18" rx="3" strokeDasharray="3 3"/><rect x="7" y="7" width="4" height="4"/><rect x="13" y="13" width="4" height="4"/></>,
    align: <><rect x="2" y="9" width="6" height="6" rx="1"/><rect x="16" y="2" width="6" height="6" rx="1"/><rect x="16" y="16" width="6" height="6" rx="1"/><path d="M8 12h4m4-7h-4v14h4"/></>,
    chevron: <path d="m8 5 7 7-7 7"/>, boards: <><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/></>, eye: <><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></>, slides: <><rect x="6" y="5" width="12" height="14" rx="2"/><path d="M3 8v8m18-8v8"/></>, describe: <><rect x="3" y="4" width="9" height="9" rx="1.5"/><path d="M15 6h6M15 10h6M3 17h18M3 21h12"/></>, upscale: <><rect x="3" y="11" width="10" height="10" rx="1.5"/><path d="M14 3h7v7M21 3l-8 8M3 7V5a2 2 0 0 1 2-2h2"/></>, ungroup: <><path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/><path d="m9 9 6 6m0-6-6 6"/></>,
    sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></>,
    moon: <path d="M20 15.5A8.5 8.5 0 0 1 8.5 4 8.5 8.5 0 1 0 20 15.5Z"/>,
    upload: <><path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5"/></>,
    edit: <><path d="m15 4 5 5M4 20l5-1L20 8a2 2 0 0 0-5-5L4 14z"/></>,
    plus: <path d="M12 5v14M5 12h14"/>, copy: <><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></>, image: <><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1"/><path d="m3 16 5-5 4 4 4-6 5 8"/></>,
    text: <><path d="M4 5h16M12 5v14M8 19h8"/></>, play: <path d="m8 5 11 7-11 7z"/>, pause: <path d="M8 5v14m8-14v14"/>, arrow: <path d="M5 12h14m-6-6 6 6-6 6"/>,
    tag: <><path d="M20 13 13 20 4 11V4h7l9 9Z"/><circle cx="8" cy="8" r="1"/></>,
    expand: <path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/>, collapse: <path d="M4 9h5V4m11 5h-5V4M4 15h5v5m11-5h-5v5"/>, download: <><path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/></>,
    close: <path d="m6 6 12 12M6 18 18 6"/>, back: <path d="M19 12H5m6-6-6 6 6 6"/>, undo: <path d="m9 5-5 5 5 5M4 10h10a6 6 0 0 1 0 12"/>, redo: <path d="m15 5 5 5-5 5m5-5H10a6 6 0 0 0 0 12"/>,
    minus: <path d="M5 12h14"/>, check: <path d="m5 12 4 4L19 6"/>, clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
    trash: <><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/></>, branch: <><circle cx="6" cy="5" r="2"/><circle cx="18" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><path d="M6 7v10m12-10c0 7-12 1-12 8"/></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] || paths.plus}</svg>;
}

const noInputs = { images: 0, text: 0 };
const failedRun = run => ['error', 'failed'].includes(run?.status);
const NanoReadiness = ({ note }) => <div className="node-readiness nodrag"><span>{note}</span></div>;
const Readiness = ({ readiness, action, fix }) => <div className="node-readiness nodrag"><span>{readiness === 'helper' ? t('Helper not connected.') : readiness === 'install' ? t('Codex is not installed.') : readiness === 'signin' ? t('Sign-in needed.') : t('Codex is not ready.')}</span><button type="button" onClick={fix}>{action}</button></div>;
// What a prompt shows about its latest run; `now` counts only while that run is active, so idle cards ignore the timer.
const runView = (state, id, generator) => {
  const run = generator ? state.modelRuns.get(id)?.get(generator) : state.latestRun.get(id), active = busy(run);
  return { runId: run?.id, status: run?.status, error: run?.error, active, starting: generator ? !!state.starting?.has(generationKey(id, generator)) : nodeStarting(state.starting, id), byName: run?.by?.name, timer: active ? formatDuration(runElapsed(run, state.now)) : '' };
};

const toolType = 'application/x-concept-graph-tool';
// A prompt grows with its text up to a square, then scrolls; dragging its bottom edge stores its own height instead.
// A dragged height never hides the rows of a custom node's variables.
const textHeight = data => data.height ? { height: Math.max(data.height, textHeights.min + variableRowsHeight({ data })), maxHeight: 'none' } : undefined;
const variableRows = data => { const rows = variableRowsHeight({ data }); return rows ? { '--variable-rows': `${rows}px` } : undefined; };

// With the Stamp tool the pointer carries the chosen stamp over the board, as in FigJam; over the toolbar and panels the
// usual pointer comes back.
function StampCursor({ emoji, area, start }) {
  const ref = useRef(null);
  useEffect(() => {
    const element = area.current, cursor = ref.current;
    if (!element || !cursor) return;
    const place = (x, y, shown) => { cursor.style.transform = `translate(${x}px, ${y}px)`; cursor.style.opacity = shown ? '1' : '0'; };
    const move = event => place(event.clientX, event.clientY, !!event.target.closest?.('.react-flow__pane, .react-flow__node, .react-flow__edge'));
    const leave = () => { cursor.style.opacity = '0'; };
    if (start) { const under = document.elementFromPoint(start.x, start.y); place(start.x, start.y, !!under?.closest('.react-flow__pane, .react-flow__node, .react-flow__edge')); }
    element.addEventListener('pointermove', move); element.addEventListener('pointerleave', leave);
    return () => { element.removeEventListener('pointermove', move); element.removeEventListener('pointerleave', leave); };
  }, []);
  return createPortal(<div ref={ref} className="stamp-cursor" aria-hidden="true">{emoji}</div>, document.body);
}

function TextNode(props) {
  return useDetail(props.id) === 'full' ? <FullTextNode {...props}/> : <LightNode {...props}/>;
}

function PromptInputs({ light = false }) {
  return light ? <Port type="target" label={t('Connect input to prompt')}/> : <Handle type="target" position={Position.Left} aria-label={t('Connect input to prompt')}/>;
}

function FullTextNode(props) {
  const working = useCanvasValue(state => state.activeNodes.has(props.id) || nodeStarting(state.starting, props.id));
  return <NodeFeedback id={props.id} working={working}>{props.data.task === videoTask ? <VideoPrompt {...props} assetUrl={assetUrl} Icon={Icon}/> : props.data.task === model3dTask ? <Model3dPrompt {...props} assetUrl={assetUrl} Icon={Icon}/> : props.data.task === retopoTask ? <RetopoPrompt {...props} assetUrl={assetUrl} Icon={Icon}/> : props.data.task === mocapTask ? <MocapPrompt {...props} assetUrl={assetUrl} Icon={Icon}/> : props.data.task === meshyToolTask ? <MeshyToolPrompt {...props} assetUrl={assetUrl} Icon={Icon}/> : props.data.task === splitTask ? <SplitNode {...props} assetUrl={assetUrl} Icon={Icon}/> : props.data.task === layersTask ? <LayersNode {...props} assetUrl={assetUrl} Icon={Icon}/> : props.data.task === vectorizeTask ? <VectorizeNode {...props} assetUrl={assetUrl} Icon={Icon}/> : props.data.task === extractTask ? <ExtractNode {...props} assetUrl={assetUrl} Icon={Icon}/> : isImageControl({ type: 'text', data: props.data }) ? <ImageControlNode {...props} assetUrl={assetUrl} Icon={Icon}/> : props.data.collapsed ? <CollapsedNode {...props} kind="text"/> : props.data.task === upscaleTask ? <UpscaleNode {...props}/> : <ExpandedTextNode {...props}/>}</NodeFeedback>;
}

function ExpandedTextNode({ id, data, selected }) {
  const canvas = useCanvas();
  const view = useCanvasValue(state => ({ modelRuns: state.modelRuns.get(id), startingKeys: state.starting, now: state.activeNodes.has(id) ? state.now : null, working: state.activeNodes.has(id) || nodeStarting(state.starting, id), known: state.nanoKnown, codexReady: state.codexReady, userName: state.userName, inputs: inputLabel(state.inputs.get(id) || noInputs), readiness: state.readinessKey, readinessAction: state.readinessAction,
    focus: state.focusId === id ? state.focusControl : null, highlight: state.highlight === `${id}:generate`, templates: state.templates, images: (state.inputs.get(id) || noInputs).images, nanoSelectable: state.nanoSelectable, nanoReady: state.nanoReady, nanoNote: state.nanoNote, nanoShort: state.nanoShort, nanoRequestable: state.nanoRequestable, nanoBudget: state.nanoBudget, gptSelectable: state.gptSelectable, gptReady: state.gptReady, gptNote: state.gptNote, gptShort: state.gptShort, gptBudget: state.gptBudget, readOnly: state.readOnly }), shallowEqual);
  const pending = view.working;
  const [draft, setDraft] = useState(data.text), [more, setMore] = useState(false);
  // A describe node needs only images; its text is an optional focus for the description.
  const describe = data.task === describeTask, canRun = describe ? view.images > 0 : !!draft.trim() || !!data.template?.instructions?.trim();
  const editor = useRef(null), generateButton = useRef(null), edited = useRef(false);
  const changeText = value => { setDraft(value); if (!edited.current) { canvas.checkpoint(); edited.current = true; } canvas.editText(id, value); };
  const dictation = usePromptDictation(editor, draft, changeText, canvas.dictationLanguage, canvas);
  const nano = { selectable: view.nanoSelectable, ready: view.nanoReady, note: view.nanoNote, requestable: view.nanoRequestable, budget: view.nanoBudget }, gpt = { selectable: view.gptSelectable, ready: view.gptReady, note: view.gptNote, budget: view.gptBudget };
  const offered = promptGenerators({ cloud, describe, codexReady: view.codexReady, known: view.known, nano, gpt, objectEdit: !!data.objectEdit });
  // Keep a running model visible if access or the helper changes while another model is generating.
  const references = view.images + (data.template?.assets?.length || 0);
  const models = data.objectEdit ? [...withReferenceCaps(offered.models.slice(0, 1), references), ...offered.models.slice(1)] : withReferenceCaps(offered.models, references);
  for (const [generator, run] of view.modelRuns || []) if (busy(run) && !models.some(model => model.generator === generator)) models.push({ generator, name: generator === codexGenerator ? 'Codex' : generator === generators.gptImage ? describe ? 'GPT' : 'GPT Image' : describe ? 'Gemini' : 'Nano Banana', disabled: true });
  const modelViews = Object.fromEntries(models.map(({ generator }) => [generator, runView({ modelRuns: new Map([[id, view.modelRuns]]), starting: view.startingKeys, now: view.now }, id, generator)]));
  const failure = [...(view.modelRuns?.values() || [])].filter(failedRun).sort((a, b) => String(b.finishedAt || b.startedAt || b.createdAt || '').localeCompare(String(a.finishedAt || a.startedAt || a.createdAt || '')))[0];
  const failureName = failure?.provider === generators.gptImage ? describe ? 'GPT' : 'GPT Image' : failure?.provider === generators.nanoBanana ? describe ? 'Gemini' : 'Nano Banana' : 'Codex';
  // React Flow propagates node data through its store after the input event.
  // Keep the controlled input synchronous so React never restores an old value/caret.
  useLayoutEffect(() => {
    if (cloud || document.activeElement !== editor.current) setDraft(data.text);
  }, [data.text]);
  // The text grows the card up to a square (or the height its bottom edge was dragged to), then scrolls; only a field that
  // scrolls keeps the wheel from panning the board.
  useLayoutEffect(() => {
    const input = editor.current;
    input.style.height = '0px';
    input.style.height = `${input.scrollHeight}px`;
    input.classList.toggle('nowheel', input.scrollHeight > input.clientHeight + 1);
    setMore(hiddenBelow(input));
  }, [draft, data.height]);
  useEffect(() => {
    if (!view.focus) return;
    // Wait until the release event finishes focusing the source node.
    const timer = setTimeout(() => {
      (view.focus === 'generate' && canRun ? generateButton.current || editor.current : editor.current)?.focus({ preventScroll: true });
      canvas.clearFocus();
    }, 0);
    return () => clearTimeout(timer);
  }, [view.focus, id]);
  return <NodeContextMenu id={id} type="text" actions={canvas}><article className={`node-card text-node ${pending ? 'working' : ''} ${data.template ? 'custom-node' : ''}${describe ? ' describe-node' : ''}${data.height ? ' sized' : ''}${variableRows(data) ? ' has-variables' : ''}`} style={{ ...(data.template ? { '--template-color': templateColor(data.template) } : {}), ...variableRows(data), ...textHeight(data) }}>
    {!view.readOnly && <PromptHeightHandle minHeight={textHeights.min + variableRowsHeight({ data })}/>}
    <PromptInputs/>
    <header className="node-drag">{describe ? <span className="describe-label"><Icon name="describe" size={14}/>{t('Describe image')}</span> : <NodeTemplatePicker id={id} template={data.template} templates={view.templates} switchTemplate={canvas.switchTemplate} viewTemplate={canvas.viewTemplate} disabled={view.readOnly}/>}<button className="text-node-collapse nodrag" type="button" aria-label={t('Collapse text node')} data-tooltip={t('Collapse node')} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="collapse" size={15}/></button></header>
    {!describe && <NodeVariables id={id} data={data} change={canvas.setVariable} checkpoint={canvas.checkpoint} disabled={view.readOnly}/>}
    <div className={`prompt-editor${more ? ' has-more' : ''}`}>
      <textarea ref={editor} className="nodrag" rows={1} onScroll={event => setMore(hiddenBelow(event.currentTarget))} aria-label={describe ? t('Description focus') : t('Image prompt')} readOnly={view.readOnly} value={draft} placeholder={describe ? t('Optional: what should the description focus on?') : t('Describe the image you want, then click Generate')} onFocus={() => { edited.current = false; }} onChange={event => { if (dictation.active) dictation.cancel(); changeText(event.target.value); }} onKeyDown={event => { if (matchShortcut(event, { scopes: ['prompt'], editing: true }) === 'prompt.generate') { event.preventDefault(); dictation.cancel(); if (canRun) canvas.run(id); } }}/>
      {dictation.supported && <button type="button" className={`dictation-button nodrag ${dictation.active ? 'active' : ''} ${dictation.listening ? 'recording' : ''}`} aria-label={dictation.active ? t('Stop dictation') : t('Dictate prompt')} aria-pressed={dictation.active} disabled={dictation.stopping} data-tooltip={dictation.active ? dictation.stopping ? t('Finishing dictation…') : t('Stop dictation · Esc') : t('Dictate (speech is recognised by your browser’s service)')} onPointerDown={event => event.preventDefault()} onClick={dictation.toggle} onDoubleClick={event => event.stopPropagation()}><Icon name="mic" size={13}/>{dictation.active && <i aria-hidden="true"/>}</button>}
      {dictation.active && <button type="button" className="dictation-lang nodrag" aria-label={t('Dictation language {language}, click to switch', { language: dictation.language || '…' })} data-tooltip={t('Switch language · UK / EN / RU')} disabled={!dictation.language || dictation.stopping} onPointerDown={event => event.preventDefault()} onClick={dictation.switchLanguage}>{dictation.language || '…'}</button>}
      {more && !view.readOnly && <ShowFullPrompt editor={editor} id={id} canvas={canvas}/>}
      {dictation.interim && <div className="dictation-interim" role="status">{dictation.interim}</div>}
      {dictation.active && <span className="sr-only" role="status">{dictation.stopping ? t('Finishing dictation') : dictation.listening ? t('Recording {language}', { language: dictation.language }) : t('Starting dictation')}</span>}
    </div>
    {dictation.error && <div className="node-error nodrag" role="alert">{dictation.error}</div>}
    {/* The variant counts and the generation settings chip. Codex gets the count as a strict rule in its request. */}
    {!describe && <div className="variant-row nodrag"><VariantRow id={id} variants={data.variants || 1} choose={canvas.setVariants} disabled={view.readOnly} compact/>
      <GenerationSettings id={id} data={data} generator={cloud ? generatorOf({ data }) : codexGenerator} models={data.objectEdit ? [generators.nanoBanana] : models.map(model => model.generator)} readOnly={view.readOnly} references={view.images} cloud={cloud} change={canvas.setGenerationSettings}/></div>}
    <GeneratorButtons id={id} {...offered} models={models} settings={describe ? undefined : Object.fromEntries(models.map(({ generator }) => [generator, settingsSummary({ id, type: 'text', data }, generator)]))} runs={modelViews} canRun={canRun} readOnly={view.readOnly} userName={view.userName} cloud={cloud} describe={describe} run={canvas.run} cancel={canvas.cancel} fix={canvas.fixReadiness} request={canvas.requestAccess} nano={nano} gpt={gpt} buttonRef={generateButton} highlight={view.highlight}/>
    {view.inputs && <div className="node-inputs">{t('Inputs: {inputs}', { inputs: view.inputs })}</div>}
    {failure && <div className="node-error nodrag">{failureName} · {t(failure.error)}{!cloud && <button type="button" className="run-details-link" onClick={() => canvas.openRunDetails(failure.id)}>{t('View run details')}</button>}</div>}
    <Handle type="source" position={Position.Right} aria-label={t('Connect prompt to another node')}/>
  </article></NodeContextMenu>;
}

function ImageNode(props) {
  const full = useDetail(props.id) === 'full';
  return <ImageReveal {...props}>{full ? <FullImageNode {...props}/> : <LightNode {...props}/>}</ImageReveal>;
}

function FullImageNode(props) {
  const author = useCanvasValue(state => cloud ? runAuthor(props.data, state.runById) : undefined, shallowEqual);
  // The author sits under the card and appears only on hover or selection, so it never covers the image.
  return <NodeFeedback id={props.id}>{props.data.collapsed ? <CollapsedNode {...props} kind="image"/> : <ExpandedImageNode {...props}/>}{author && <span className={`image-author${props.data.collapsed ? ' collapsed' : ''}`}><AuthorBadge author={author}/></span>}</NodeFeedback>;
}

function ExpandedImageNode({ id, data, selected }) {
  const canvas = useCanvas(), fromModel = useCanvasValue(state => state.modelViewIds.has(id)), updateNodeInternals = useUpdateNodeInternals();
  // React Flow keeps the handles it measured; one that appears later (a model connection arriving) needs a re-measure.
  useEffect(() => { updateNodeInternals(id); }, [fromModel, data.poseMap, data.mapKind]);
  const [hovered, setHovered] = useState(false), [focused, setFocused] = useState(false);
  const [captionFocused, setCaptionFocused] = useState(false), [caption, setCaption] = useState(data.caption || '');
  const captionInput = useRef(null), captionBeforeEdit = useRef(), captionCheckpoint = useRef(null), captionEdited = useRef(false);
  useLayoutEffect(() => {
    const editing = document.activeElement === captionInput.current;
    if (cloud || !editing || !captionEdited.current) {
      setCaption(data.caption || '');
      if (editing) captionBeforeEdit.current = data.caption;
    }
  }, [data.caption]);
  const zoom = useImageButtonZoom(hovered || focused);
  const image = useCanvasImage(assetUrl(data.asset), { wide: data.width > 512 });
  const imageElement = useRef(null);
  // The 44px button keeps its screen size, but never grows past a third of the image when zoomed out. It shows only on
  // hover or focus, so other cards skip the layout read.
  const expandScale = hovered || focused ? Math.min(1 / zoom, Math.min(310, imageElement.current?.offsetHeight || 310) / 3 / 44) : 1;
  useOutputReady(imageElement, image.src, id);
  const variationButton = useRef(null);
  const view = useCanvasValue(state => ({ variation: state.focusId === id && state.focusControl === 'variation', highlight: state.highlight === `${id}:variation`, readOnly: state.readOnly }), shallowEqual);
  useEffect(() => {
    if (!view.variation) return;
    const timer = setTimeout(() => { variationButton.current?.focus({ preventScroll: true }); canvas.clearFocus(); }, 0);
    return () => clearTimeout(timer);
  }, [view.variation, id]);
  const aspectRatio = image.aspectRatio || (data.aspect ? `1 / ${data.aspect}` : undefined);
  // Hover controls sit in the card's corners; a card resized below these widths drops the ones that would overlap.
  // The card's height for its width: the stored shape, else the file's size, else the loaded picture's.
  const [shownWidth, shownHeight] = String(image.aspectRatio || '').split('/').map(Number);
  const heightRatio = data.aspect > 0 ? data.aspect : data.pixels?.width > 0 ? data.pixels.height / data.pixels.width : shownWidth > 0 ? shownHeight / shownWidth : 0;
  const cardWidth = data.width ?? 310, short = heightRatio > 0 && cardWidth * heightRatio < 120;
  return <NodeContextMenu id={id} type="image" actions={canvas} skeleton={!!data.poseMap} masked={!!data.mask} resized={!!data.unresized} widened={data.width !== undefined}><div className="image-node-wrapper" style={data.width ? { width: data.width } : undefined}>
    {selected && !view.readOnly && <ImageResize/>}
    <input ref={captionInput} className={`image-node-caption nodrag${data.caption?.trim() ? '' : ' unnamed'}`} aria-label={t('Image name')} title={view.readOnly ? undefined : t('Edit image name')} readOnly={view.readOnly} maxLength={120} value={captionFocused ? caption : imageName({ data })} onFocus={() => { setCaption(imageName({ data })); captionEdited.current = false; captionBeforeEdit.current = data.caption; setCaptionFocused(true); captionCheckpoint.current = canvas.checkpoint(); }} onBlur={() => { if (!view.readOnly && !captionEdited.current && !data.caption?.trim()) canvas.editCaption(id, imageName({ data })); setCaptionFocused(false); }} onChange={event => { captionEdited.current = true; setCaption(event.target.value); canvas.editCaption(id, event.target.value); }} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } else if (event.key === 'Escape') { event.stopPropagation(); captionEdited.current = true; setCaption(canvas.cancelCaption(id, captionBeforeEdit.current, captionCheckpoint.current) || ''); event.currentTarget.blur(); } }}/><article className={`node-card image-node${cardWidth < 200 ? ' narrow' : ''}${cardWidth < 150 ? ' tiny' : ''}${short ? ' short' : ''}`} onPointerEnter={() => setHovered(true)} onPointerLeave={() => setHovered(false)} onFocusCapture={() => setFocused(true)} onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false); }} onDoubleClick={() => canvas.view(id)}>
    {(data.runId || preparedMapKind(data) || fromModel) && <Handle type="target" position={Position.Left} isConnectable={false}/>}
    {image.src ? <img ref={imageElement} className="image-content" src={image.src} style={{ aspectRatio }} referrerPolicy="no-referrer" crossOrigin={hosted ? 'anonymous' : undefined} alt={imageName({ data })} draggable="false"/> : <span className="image-content image-placeholder" style={{ aspectRatio: aspectRatio || '1' }}/>}
    {data.mask && <ImageMask data={data} preview={hovered || focused || selected}/>}<div className="image-shade"/><ResolutionBadge pixels={data.pixels}/>
    <button className="image-collapse nodrag" type="button" aria-label={t('Collapse image node')} data-tooltip={t('Collapse node')} onClick={event => { event.stopPropagation(); canvas.toggleNodeCollapsed(id); }} onDoubleClick={event => event.stopPropagation()}><Icon name="collapse" size={15}/></button>
    {data.svg?.asset && <button className="image-download all nodrag" type="button" aria-label={t('Download SVG')} data-tooltip={t('Download SVG')} onClick={event => { event.stopPropagation(); canvas.downloadNodeSvg(id); }} onDoubleClick={event => event.stopPropagation()}>SVG</button>}
    {image.src && <button className="image-download nodrag" type="button" aria-label={t('Download image')} data-tooltip={t('Download image')} onClick={event => { event.stopPropagation(); canvas.downloadNodeImage(id); }} onDoubleClick={event => event.stopPropagation()}><Icon name="download" size={15}/></button>}
    {cloud && data.poseMap && !view.readOnly ? <button className="skeleton-edit nodrag" type="button" onClick={() => canvas.openSkeleton(id)} onDoubleClick={e => e.stopPropagation()}><Icon name="pose" size={14}/>{t('Edit skeleton')}</button> :
    <button className="image-expand nodrag" style={{ '--inverse-zoom': expandScale }} data-tooltip={t('View fullscreen')} aria-label={t('Open image fullscreen')} onClick={() => canvas.view(id)}><Icon name="expand" size={24}/></button>}
    <button ref={variationButton} type="button" className={`image-prompt-from nodrag ${view.highlight ? 'onboarding-highlight' : ''}`} data-tooltip={t('New prompt that uses this image as a reference')} onClick={event => { event.stopPropagation(); canvas.promptFrom(id); }} onDoubleClick={event => event.stopPropagation()}>{t('+ Prompt from this')}</button>
    <Handle type="source" position={Position.Right} aria-label={t('Connect image as reference')}/>
  </article></div></NodeContextMenu>;
}

// The corners of a selected image resize its card, keeping the picture's proportions; the edges stay free for connections.
function ImageResize() {
  const canvas = useCanvas();
  return ['top-left', 'top-right', 'bottom-left', 'bottom-right'].map(position => <NodeResizeControl key={position} position={position} keepAspectRatio minWidth={imageWidths.min} maxWidth={imageWidths.max}
    className="image-resize" onResizeStart={canvas.sectionResizeStart} onResizeEnd={canvas.sectionResizeEnd}/>);
}

function useOutputReady(ref, source, id) {
  const canvas = useCanvas(), reveal = useContext(ImageRevealContext), waiting = useCanvasValue(state => state.pending.has(id));
  useEffect(() => {
    const image = ref.current;
    if (!image || (!waiting && !reveal)) return;
    let active = true;
    const ready = async () => {
      try { if (image.decode) await image.decode(); } catch {}
      if (active && image.naturalWidth > 0) { if (reveal) reveal.ready(image); else canvas.outputReady(id); }
    };
    if (image.complete) ready();
    const failed = () => { if (reveal) reveal.failed(); else canvas.outputFailed(id); };
    image.addEventListener('load', ready); image.addEventListener('error', failed);
    return () => { active = false; image.removeEventListener('load', ready); image.removeEventListener('error', failed); };
  }, [source, id, waiting, reveal]);
}

function CollapsedImage({ asset, id }) {
  const ref = useRef(null), image = useCanvasImage(assetUrl(asset), { small: true });
  useOutputReady(ref, image.src, id);
  return image.src ? <img ref={ref} className="collapsed-node-image" src={image.src} alt="" draggable="false"/> : <span className="collapsed-node-image image-placeholder"/>;
}

function CollapsedNode({ id, data, kind }) {
  const canvas = useCanvas(), isImage = kind === 'image', fromModel = useCanvasValue(state => state.modelViewIds.has(id)), updateNodeInternals = useUpdateNodeInternals();
  useEffect(() => { updateNodeInternals(id); }, [fromModel, data.poseMap, data.mapKind]);
  const run = useCanvasValue(state => { const run = !isImage && state.latestRun.get(id); return !isImage ? { status: state.activeNodes.has(id) || nodeStarting(state.starting, id) ? 'running' : run?.status, error: run?.error } : null; }, shallowEqual);
  return <NodeContextMenu id={id} type={kind} actions={canvas} skeleton={!!data.poseMap} masked={!!data.mask} resized={!!data.unresized}>
    <article className={`collapsed-node ${isImage ? 'collapsed-node-image-card' : 'collapsed-node-text-card'} ${!isImage && data.template ? 'custom-node' : ''}`} style={!isImage && data.template ? { '--template-color': templateColor(data.template) } : undefined}>
      {isImage ? (data.runId || preparedMapKind(data) || fromModel) && <Handle type="target" position={Position.Left} isConnectable={false} aria-label={t('Image input')}/> : <PromptInputs/>}
      {isImage ? <><CollapsedImage asset={data.asset} id={id}/>{data.mask && <ImageMask data={data}/>}</> : <Icon name="text" size={26}/>}
      {busy(run) && <span className="collapsed-run-dot" aria-label={t('Generating')} title={t('Generating…')}/>}
      {['failed', 'error'].includes(run?.status) && <span className="collapsed-run-dot failed" aria-label={t(run.error)} title={t(run.error)}/>}
      <button className="collapsed-node-expand nodrag" type="button" aria-label={isImage ? t('Expand image node') : t('Expand text node')} data-tooltip={t('Expand node')} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="expand" size={15}/></button>
      {isImage && <button className="collapsed-prompt-from nodrag" type="button" aria-label={t('+ Prompt from this')} data-tooltip={t('New prompt that uses this image as a reference')} onClick={() => canvas.promptFrom(id)}><Icon name="plus" size={15}/></button>}
      <Handle type="source" position={Position.Right} aria-label={isImage ? t('Connect image as reference') : t('Connect prompt to another node')}/>
    </article>
  </NodeContextMenu>;
}

// Zoomed-out cards keep their size, colour and connection points but drop controls, menus, badges and effects.
// A prompt takes the height React Flow knows (measured, or estimated if never drawn), so crossing the zoom threshold moves nothing.
// An upscale node makes a larger copy of each connected image on the site: Topaz or SeedVR2 through fal.ai, or Nano Banana
// at 2K, 4K or 8K. It needs no prompt, only images and the person's place on the site's allowed list.
const upscaleOptions = [[upscalers.topaz, 'Topaz'], [upscalers.seedvr, 'SeedVR2'], [upscalers.nanoBanana, 'Nano Banana']];
// Topaz and SeedVR2 are offered only while the site's fal.ai upscalers are on.
const offeredUpscalers = fal => fal ? upscaleOptions : upscaleOptions.filter(([value]) => value === upscalers.nanoBanana);
const upscaleHints = { [upscalers.topaz]: 'Keeps the image as it is, as in Krea · about $0.08 an image', [upscalers.seedvr]: 'Restores fine detail · about $0.02 an image', [upscalers.nanoBanana]: '≈ $0.05 (2K) · $0.11 (4K) · $0.34 (8K)' };
// The Worker reads the original header for older images too. The asset ID changes when the image does.
function useUpscaleAlpha(assets) {
  const [checked, setChecked] = React.useState(null);
  useEffect(() => {
    if (!assets) return;
    let active = true;
    Promise.all(assets.split(' ').map(async asset => {
      if (asset.endsWith('.gif')) return true;
      try {
        const response = await fetch(tokenUrl(`/assets/${asset}?inspect=alpha`));
        return response.ok && (await response.json()).alpha === true;
      } catch { return false; }
    })).then(values => { if (active) setChecked({ assets, alpha: values.some(Boolean) }); });
    return () => { active = false; };
  }, [assets]);
  return !!checked && checked.assets === assets && checked.alpha;
}

function UpscaleNode({ id, data, selected }) {
  const canvas = useCanvas();
  const view = useCanvasValue(state => ({ ...runView(state, id), userName: state.userName, sources: state.upscaleSources?.get(id), images: (state.inputs.get(id) || noInputs).images, nanoReady: state.nanoReady, nanoNote: state.nanoNote, falReady: state.falReady, readOnly: state.readOnly, focus: state.focusId === id }), shallowEqual);
  const pending = view.active || view.starting, canCancel = view.starting || view.byName === view.userName;
  // A new node has no text to type into, so the focus request just ends.
  useEffect(() => { if (view.focus) canvas.clearFocus(); }, [view.focus]);
  const upscaler = upscalerOf({ data }), scale = upscaleScale({ data }), redraw = upscaler === upscalers.nanoBanana, unset = !redraw && !view.falReady;
  const sourceHasAlpha = useUpscaleAlpha(redraw && view.sources), blocked8k = redraw && scale === 8 && sourceHasAlpha;
  const opaqueReason = sourceHasAlpha ? t(generationReasons.opaque8k) : undefined;
  const blocked = unset || !view.nanoReady, canRun = view.images > 0 && view.images <= maxUpscaleImages, note = unset ? t('Topaz and SeedVR2 are off on this site for now. Choose Nano Banana.') : view.nanoNote;
  const sizes = redraw ? [[2, '2K'], [4, '4K'], [8, '8K']] : [[2, '×2'], [4, '×4']];
  return <NodeContextMenu id={id} type="text" actions={canvas}><article className={`node-card text-node describe-node upscale-node ${pending ? 'working' : ''}`}>
    <Handle type="target" position={Position.Left} aria-label={t('Connect images to upscale')}/>
    <header className="node-drag"><span className="describe-label"><Icon name="upscale" size={14}/>{t('Upscale image')}</span><button className="text-node-collapse nodrag" type="button" aria-label={t('Collapse text node')} data-tooltip={t('Collapse node')} onClick={() => canvas.toggleNodeCollapsed(id)}><Icon name="collapse" size={15}/></button>
      <div className="run-controls nodrag"><div className="generate-slot">{pending && <span className="generation-label" role="status">{view.starting && !view.active ? t('Starting…') : canCancel ? `${t('Upscaling')}… ${view.timer}` : `${t('Upscaling')}… (${view.byName})`}</span>}
        <button className={`run-button nano${pending ? ' run-pending' : ''}`} type="button" aria-label={t('Upscale connected images')} onClick={event => canvas.run(id, null, event)} disabled={pending || !canRun || view.readOnly || blocked8k}
          data-tooltip={!view.images ? t('Connect an image first') : !canRun ? t('Connect at most {count} images', { count: maxUpscaleImages }) : blocked8k ? opaqueReason : blocked ? note : t('Upscale connected images')}><Icon name="play" size={12}/><span>{t('Upscale')}</span></button></div>
        {pending && canCancel && view.active && <button className="run-cancel" type="button" disabled={view.starting} onClick={() => canvas.cancel(view.runId)}>{t('Cancel')}</button>}</div></header>
    <div className="upscale-settings nodrag">
      <div className="upscale-options" role={unset || view.falReady ? 'radiogroup' : undefined} aria-label={t('Upscaler')}>{!view.falReady && !unset ? <span data-on>Nano Banana</span> : offeredUpscalers(view.falReady).map(([value, label]) => <button type="button" role="radio" key={value} data-analytics-name={`Upscaler: ${label}`} aria-checked={upscaler === value} disabled={view.readOnly || pending} onClick={() => canvas.setUpscale(id, { upscaler: value })}>{label}</button>)}</div>
      <div className="upscale-sizes" role="radiogroup" aria-label={t('Size')}>{sizes.map(([value, label]) => <button type="button" role="radio" key={value} data-analytics-name={`Upscale size: ${label}`} aria-checked={scale === value} disabled={view.readOnly || pending || value === 8 && sourceHasAlpha} data-tooltip={value === 8 ? opaqueReason : undefined} onClick={() => canvas.setUpscale(id, { scale: value })}>{label}</button>)}</div>
      <small>{unset ? note : t(upscaleHints[upscaler])}</small>
    </div>
    <div className="node-inputs">{view.images ? plural(view.images, '{count} image to upscale', '{count} images to upscale') : t('Connect images, then click Upscale')}</div>
    {selected && blocked && !unset && !pending && <NanoReadiness note={note}/>}
    {failedRun(view) && <div className="node-error nodrag">{t(view.error)}</div>}
    <Handle type="source" position={Position.Right} aria-label={t('Connect prompt to another node')}/>
  </article></NodeContextMenu>;
}

const ModelNode = props => <ModelCard {...props} assetUrl={assetUrl} Icon={Icon}/>;

// How large an image is, once known: generated and upscaled images record their pixel size. The badge keeps a readable
// size on screen when the board is zoomed out; the zoom is read in tenths, so panning never re-renders it.
const ResolutionBadge = ({ pixels }) => { const label = resolutionLabel(pixels); return label ? <ScaledBadge label={label} title={`${pixels.width} × ${pixels.height}`}/> : null; };
function ScaledBadge({ label, title }) {
  const zoom = useStore(state => Math.max(.1, Math.round(state.transform[2] * 10) / 10));
  return <span className="resolution-badge" title={title} style={{ '--badge-scale': Math.min(3, Math.max(1, 1 / zoom)) }}>{label}</span>;
}

function ImageMask({ data, preview = true }) {
  return <>{preview && data.mask.source === data.asset && <img className="image-mask-preview" src={assetUrl(data.mask.marked)} alt="" draggable="false" loading="lazy"/>}<span className="image-mask-badge">{t('Mask')}</span></>;
}

function LightNode({ id, type, data, selected }) {
  const isImage = type === 'image', canvas = useCanvas(), fromModel = useCanvasValue(state => state.modelViewIds.has(id));
  const view = useCanvasValue(state => {
    const run = !isImage && state.latestRun.get(id);
    return { working: state.activeNodes.has(id) || nodeStarting(state.starting, id), failed: failedRun(run), error: run?.error, runId: run?.id, inputs: isImage ? '' : inputLabel(state.inputs.get(id) || noInputs), images: isImage ? 0 : (state.inputs.get(id) || noInputs).images, falReady: state.falReady, create: state.detail !== 'tiny' || !state.crowded,
      readiness: state.readinessKey, readinessAction: state.readinessAction, known: state.nanoKnown, codexReady: state.codexReady, nanoSelectable: state.nanoSelectable, gptSelectable: state.gptSelectable, nanoReady: state.nanoReady, nanoNote: state.nanoNote, gptReady: state.gptReady, gptNote: state.gptNote };
  }, shallowEqual);
  const template = !isImage && data.template ? { '--template-color': templateColor(data.template) } : undefined, text = String(data.text || ''), sized = textHeight(data);
  if (data.task === videoTask) return <VideoPrompt id={id} data={data} assetUrl={assetUrl} Icon={Icon}/>;
  if (data.task === model3dTask) return <Model3dPrompt id={id} data={data} assetUrl={assetUrl} Icon={Icon}/>;
  if (data.task === retopoTask) return <RetopoPrompt id={id} data={data} assetUrl={assetUrl} Icon={Icon}/>;
  if (data.task === mocapTask) return <MocapPrompt id={id} data={data} assetUrl={assetUrl} Icon={Icon}/>;
  if (data.task === meshyToolTask) return <MeshyToolPrompt id={id} data={data} assetUrl={assetUrl} Icon={Icon}/>;
  if (data.task === splitTask) return <SplitNode id={id} data={data} assetUrl={assetUrl} Icon={Icon}/>;
  if (data.task === layersTask) return <LayersNode id={id} data={data} assetUrl={assetUrl} Icon={Icon}/>;
  if (data.task === vectorizeTask) return <VectorizeNode id={id} data={data} assetUrl={assetUrl} Icon={Icon}/>;
  if (data.task === extractTask) return <ExtractNode id={id} data={data} assetUrl={assetUrl} Icon={Icon}/>;
  if (!isImage && isImageControl({ type, data })) return <ImageControlNode id={id} data={data} assetUrl={assetUrl} Icon={Icon}/>;
  if (data.collapsed) return <article data-feel-node={id} className={`collapsed-node lod-node ${isImage ? 'collapsed-node-image-card' : 'collapsed-node-text-card'}${template ? ' custom-node' : ''}`} style={template}>
    {isImage ? (data.runId || preparedMapKind(data) || fromModel) && <Port type="target" connectable={false}/> : <PromptInputs light/>}{isImage ? <LightImage id={id} asset={data.asset} create={view.create} collapsed/> : <Icon name="text" size={26}/>}
    {isImage && data.mask && <ImageMask data={data} preview={false}/>} {view.working && <span className="collapsed-run-dot"/>}{view.error && <span className="collapsed-run-dot failed"/>}<Port type="source" label={isImage ? t('Connect image as reference') : t('Connect prompt to another node')}/>
  </article>;
  // Captions are left out zoomed out: at this size they would only be specks of text over the board.
  if (isImage) return <div data-feel-node={id} onDoubleClick={data.poseMap ? () => canvas.view(id) : undefined} className="image-node-wrapper lod-node" style={data.width ? { width: data.width } : undefined}><article className="node-card image-node">{(data.runId || preparedMapKind(data) || fromModel) && <Port type="target" connectable={false}/>}<LightImage id={id} asset={data.asset} aspect={data.aspect} create={view.create}/>{data.mask && <ImageMask data={data} preview={false}/>}<ResolutionBadge pixels={data.pixels}/><Port type="source" label={t('Connect image as reference')}/></article></div>;
  // Same rows as the full card, so the card keeps its height (and its links stay put) when zooming in or out.
  if (data.task === videoTask) return <VideoPrompt id={id} data={data} assetUrl={assetUrl} Icon={Icon}/>;
  if (data.task === upscaleTask) {
    const upscaler = upscalerOf({ data }), scale = upscaleScale({ data }), sizes = upscaler === upscalers.nanoBanana ? [[2, '2K'], [4, '4K'], [8, '8K']] : [[2, '×2'], [4, '×4']], unset = upscaler !== upscalers.nanoBanana && !view.falReady;
    return <article data-feel-node={id} className={`node-card text-node lod-node describe-node upscale-node${view.working ? ' working' : ''}`}>
      <Port type="target" label={t('Connect images to upscale')}/><header><span className="describe-label"><Icon name="upscale" size={14}/>{t('Upscale image')}</span></header>
      <div className="upscale-settings" aria-hidden="true"><div className="upscale-options">{offeredUpscalers(view.falReady).map(([value, label]) => <span key={value} data-on={upscaler === value || undefined}>{label}</span>)}</div>
        <div className="upscale-sizes">{sizes.map(([value, label]) => <span key={value} data-on={scale === value || undefined}>{label}</span>)}</div><small>{unset ? t('Topaz and SeedVR2 are off on this site for now. Choose Nano Banana.') : t(upscaleHints[upscaler])}</small></div>
      <div className="node-inputs">{view.images ? plural(view.images, '{count} image to upscale', '{count} images to upscale') : t('Connect images, then click Upscale')}</div>
      {view.failed && <div className="node-error nodrag">{t(view.error)}</div>}<Port type="source" label={t('Connect prompt to another node')}/>
    </article>;
  }
  const describe = data.task === describeTask;
  return <article data-feel-node={id} className={`node-card text-node lod-node${view.working ? ' working' : ''}${template ? ' custom-node' : ''}${describe ? ' describe-node' : ''}${sized ? ' sized' : ''}${variableRows(data) ? ' has-variables' : ''}`} style={{ ...template, ...variableRows(data), ...sized }}>
    <PromptInputs light/><header/>{!describe && <NodeVariables id={id} data={data} light/>}<div className={`lod-text${text ? '' : ' empty'}${text && promptOverflows({ data }) ? ' has-more' : ''}`}>{text || (describe ? t('Connect images, then click Describe') : t('Describe the image you want, then click Generate'))}</div>
    {!describe && <div className="variant-row" aria-hidden="true"/>}
    {/* From afar the model buttons are hidden, like the variants above; the empty row keeps the card the height it has up close. */}
    <div className="generator-buttons generator-chips" aria-hidden="true"/>
    {view.inputs && <div className="node-inputs">{t('Inputs: {inputs}', { inputs: view.inputs })}</div>}
    {view.failed && <div className="node-error nodrag">{t(view.error)}{!cloud && <button type="button" className="run-details-link" onClick={() => canvas.openRunDetails(view.runId)}>{t('View run details')}</button>}</div>}<Port type="source" label={t('Connect prompt to another node')}/>
  </article>;
}


function LightImage({ id, asset, aspect, create, collapsed = false, slide }) {
  const ref = useRef(null), image = useCanvasImage(assetUrl(asset), { small: true, create });
  useOutputReady(ref, image.src, id);
  useLearnedAspect(slide, image.aspectRatio);
  const className = collapsed ? 'collapsed-node-image' : 'image-content', aspectRatio = collapsed ? undefined : image.aspectRatio || (aspect ? `1 / ${aspect}` : undefined);
  return image.src ? <img ref={ref} className={className} src={image.src} style={aspectRatio ? { aspectRatio } : undefined} referrerPolicy="no-referrer" crossOrigin={hosted ? 'anonymous' : undefined} alt="" draggable="false"/>
    : <span className={`${className} image-placeholder`} style={collapsed ? undefined : { aspectRatio: aspectRatio || '1' }}/>;
}

function GroupNode(props) {
  return useDetail(props.id) === 'full' ? <FullGroupNode {...props}/> : <LightGroupNode {...props}/>;
}

// A name that is a text field while it is being renamed: Enter saves, Escape cancels.
function RenameField({ name, label, className, onSave, onDone }) {
  const [value, setValue] = useState(name), cancelled = useRef(false), input = useRef(null);
  useLayoutEffect(() => { input.current?.focus({ preventScroll: true }); input.current?.select(); }, []);
  const save = () => { if (!cancelled.current && value.trim()) onSave(value.trim()); onDone(); };
  return <input ref={input} className={`${className} nodrag`} aria-label={label} maxLength={80} value={value} onChange={event => setValue(event.target.value)} onBlur={save} onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.blur(); } else if (event.key === 'Escape') { cancelled.current = true; onDone(); } }}/>;
}

// Groups bundle nodes and fold them into one compact card; their small name sits in the frame's header. A folded
// slideshow (one run's images) shows one image instead, and its output dot connects that image.
function FullGroupNode({ id, data }) {
  const canvas = useCanvas(), editing = useCanvasValue(state => state.renaming === id), slideshow = data.collapsed && data.slide, kind = data.slideshow ? 'slideshow' : 'group', shortcuts = useShortcutOverrides();
  return <NodeContextMenu id={id} type="group" actions={canvas} slideshow={data.images ? !!data.slideshow : undefined}><article data-feel-node={id} data-stack={slideshowStack(slideshow, data.images)} className={`group-frame ${data.collapsed ? 'collapsed' : ''}${slideshow ? ' slideshow' : ''}`}>
    <header><button className={`group-toggle nodrag ${data.collapsed ? '' : 'expanded'}`} aria-label={data.collapsed ? t('Expand group') : t('Collapse group')} data-tooltip={data.collapsed ? kind === 'slideshow' ? t('Expand slideshow') : t('Expand group') : data.slideshow ? t('Fold into slideshow') : t('Collapse group')} onClick={() => canvas.toggleGroup(id)}><Icon name="chevron" size={16}/></button>{data.slideshow && <i className="group-kind" title={t('Slideshow')}><Icon name="slides" size={14}/></i>}{editing ? <RenameField name={data.name} label={t('Group name')} className="group-name-input" onSave={name => canvas.editGroup(id, { name })} onDone={() => canvas.renameGroup(null)}/> : <strong tabIndex={0} role="button" aria-label={t('Rename group')} title={t('Double-click to rename group')} onDoubleClick={() => canvas.renameGroup(id)} onKeyDown={event => { if (event.key === 'Enter') { event.stopPropagation(); canvas.renameGroup(id); } }}>{data.name}</strong>}<span>{slideshow ? `${data.index + 1} / ${data.images}` : data.slideshow ? plural(data.images, '{count} image', '{count} images') : plural(data.count, '{count} node', '{count} nodes')}</span><button className="icon-button nodrag" aria-label={t('Ungroup; keep nodes')} data-tooltip={withShortcut(t('Ungroup; keep nodes'), 'group.remove', shortcuts)} onClick={() => canvas.ungroup(id)}><Icon name="ungroup" size={16}/></button></header>
    {slideshow && <SlideshowStage id={id} slide={data.slide} count={data.images}/>}
    {data.collapsed && <><Handle type="target" position={Position.Left} isConnectable={false}/><Handle type="source" position={Position.Right} isConnectable={!!slideshow} aria-label={slideshow ? t('Connect the shown image as reference') : undefined}/></>}
  </article></NodeContextMenu>;
}

// An image with no stored proportions (older or imported ones) gets them from the loaded picture, so a folded
// slideshow takes the shown image's shape instead of a square.
const imageAspect = ratio => { const [width, height] = String(ratio || '').split('/').map(Number); return width > 0 && height > 0 ? height / width : undefined; };
function useLearnedAspect(slide, ratio) {
  const canvas = useCanvas(), aspect = imageAspect(ratio);
  useEffect(() => { if (slide && !slide.aspect && aspect) canvas.learnAspect(slide.asset, aspect); }, [slide?.asset, slide?.aspect, aspect]);
}

function SlideshowStage({ id, slide, count }) {
  const canvas = useCanvas(), image = useCanvasImage(assetUrl(slide.asset)), ref = useRef(null);
  useOutputReady(ref, image.src, slide.id);
  useLearnedAspect(slide, image.aspectRatio);
  const press = action => ({ onClick: event => { event.stopPropagation(); action(); }, onDoubleClick: event => event.stopPropagation() });
  // The stage is 310 wide and as tall as the slide's shape: a wide panorama leaves no room for a bottom row (see .image-node.short).
  const [shownWidth, shownHeight] = String(image.aspectRatio || '').split('/').map(Number);
  const heightRatio = slide.aspect > 0 ? slide.aspect : shownWidth > 0 ? shownHeight / shownWidth : 0, stageHeight = heightRatio > 0 ? 310 * heightRatio : Infinity;
  return <div className={`slideshow-stage${stageHeight < 120 ? ' short' : ''}${stageHeight < 72 ? ' flat' : ''}`}>
    {image.src ? <img ref={ref} key={slide.id} className="slideshow-image" src={image.src} referrerPolicy="no-referrer" crossOrigin={hosted ? 'anonymous' : undefined} alt="" draggable="false"/> : <span className="slideshow-image image-placeholder"/>}
    <div className="image-shade"/>
    <button className="image-expand nodrag" data-tooltip={t('View fullscreen')} aria-label={t('Open image fullscreen')} {...press(() => canvas.view(slide.id))}><Icon name="expand" size={24}/></button>
    {image.src && <button type="button" className="image-download nodrag" aria-label={t('Download image')} data-tooltip={t('Download image')} {...press(() => canvas.downloadNodeImage(slide.id))}><Icon name="download" size={15}/></button>}
    {/* People flipped through a run's slideshow to download its images one at a time; this takes them all as one zip. */}
    {image.src && count > 1 && <button type="button" className="image-download all nodrag" data-analytics-name="Download all images" aria-label={plural(count, 'Download all {count} image', 'Download all {count} images')} data-tooltip={plural(count, 'Download all {count} image', 'Download all {count} images')} {...press(() => canvas.downloadImages(id))}><Icon name="download" size={14}/><span aria-hidden="true">{count}</span></button>}
    {count > 1 && <><button type="button" className="slideshow-step previous nodrag" data-analytics-repeat aria-label={t('Previous image')} data-tooltip={t('Previous image')} {...press(() => canvas.showSlide(id, -1))}><Icon name="chevron" size={18}/></button>
      <button type="button" className="slideshow-step next nodrag" data-analytics-repeat aria-label={t('Next image')} data-tooltip={t('Next image')} {...press(() => canvas.showSlide(id, 1))}><Icon name="chevron" size={18}/></button></>}
    <button type="button" className="image-prompt-from nodrag" data-tooltip={t('New prompt that uses this image as a reference')} {...press(() => canvas.promptFrom(slide.id))}>{t('+ Prompt from this')}</button>
  </div>;
}

// From afar a folded slideshow must not pass for one image: it is drawn as a stack, one sheet behind it for two images and
// two for more, and shows its count, as photo apps mark their stacks. Both stay the same size on screen at any zoom.
const slideshowStack = (slideshow, count) => slideshow && count > 1 ? Math.min(3, count) : undefined;

function LightGroupNode({ id, data }) {
  const slideshow = data.collapsed && data.slide, create = useCanvasValue(state => state.detail !== 'tiny' || !state.crowded), stack = slideshowStack(slideshow, data.images);
  return <article data-feel-node={id} data-stack={stack} className={`group-frame lod-node ${data.collapsed ? 'collapsed' : ''}${slideshow ? ' slideshow' : ''}`}>
    <header/>{slideshow && <div className="slideshow-stage"><LightImage id={data.slide.id} asset={data.slide.asset} create={create} collapsed slide={data.slide}/></div>}
    {stack && <span className="slideshow-count" aria-label={plural(data.images, '{count} image', '{count} images')}><Icon name="slides" size={13}/>{data.images}</span>}{data.collapsed && <><Port type="target" connectable={false}/><Port type="source" connectable={!!slideshow} label={slideshow ? t('Connect the shown image as reference') : undefined}/></>}
  </article>;
}

const sectionStyle = color => color ? { '--section-color': color, '--section-ink': contrastColor(color) } : undefined;
const sectionEdges = ['top', 'right', 'bottom', 'left'];
// A section is a named background frame, as in FigJam. Its title pill and edges pick it up (dragging takes along what
// lies inside); its empty inside passes the pointer to the canvas, so a drag there selects or pans.
function SectionNode({ id, data, selected }) {
  const canvas = useCanvas(), full = useDetail(id) === 'full', editing = useCanvasValue(state => state.renaming === id);
  return <NodeContextMenu id={id} type="section" actions={canvas}><div className={`section-frame${data.color ? ' colored' : ''}`} style={sectionStyle(data.color)}>
    {sectionEdges.map(side => <i key={side} className={`section-edge ${side} section-handle`}/>)}
    {/* Zoomed out the visible title is drawn on top (SectionTitles); this copy stays under it, invisible, so the title still drags and renames. */}
    <div className={`section-label section-handle${full || editing ? '' : ' ghost'}`}>{editing ? <RenameField name={data.name} label={t('Section name')} className="section-name-input" onSave={name => canvas.editSection(id, { name })} onDone={() => canvas.renameSection(null)}/> : <strong tabIndex={0} role="button" aria-label={t('Rename section')} title={t('Drag to move the section with its contents · double-click to rename')} onDoubleClick={() => canvas.renameSection(id)} onKeyDown={event => { if (event.key === 'Enter') { event.stopPropagation(); canvas.renameSection(id); } }}>{data.name}</strong>}{selected && !editing && <ColorPicker color={data.color} colors={sectionPalette} label={t('Section color')} allowDefault custom onChange={color => canvas.editSection(id, { color })}/>}</div>
    {/* Zoomed out a large section is easiest to resize, so a selected one keeps its handles at every level of detail. */}
    {(full || selected) && <NodeResizer isVisible={selected && !editing} minWidth={sectionMinimum.width} minHeight={sectionMinimum.height} handleClassName="section-resize-handle" lineClassName="section-resize-line" onResizeStart={canvas.sectionResizeStart} onResizeEnd={canvas.sectionResizeEnd}/>}
  </div></NodeContextMenu>;
}

// Zoomed out, section titles are drawn above every card and connection at a steady size, so each section is still named
// from afar. A section being renamed keeps its own editable title.
// FigJam's selection box: one frame with corner squares around everything selected, however the selection was made.
// Items inside it take their own clicks and Shift-clicks. Its empty inside (`.selection-grip`, under every card and
// section) moves the whole selection when dragged and clears it when clicked, as in FigJam; Shift keeps it.
function SelectionBounds({ nodes }) {
  const store = useStoreApi(), grip = useRef(null), boxing = useStore(state => state.userSelectionActive), box = useMemo(() => selectionBounds(nodes), [nodes]), shown = !!box && !boxing;
  useEffect(() => {
    if (!shown) return;
    const drag = XYDrag({ getStoreItems: () => store.getState() });
    drag.update({ domNode: grip.current, isSelectable: true, nodeClickDistance: 0 });
    return () => drag.destroy();
  }, [shown]);
  if (!shown) return null;
  const place = { transform: `translate(${box.x}px, ${box.y}px)`, width: box.width, height: box.height };
  const click = event => { if (!event.shiftKey) { store.getState().resetSelectedElements(); store.setState({ nodesSelectionActive: false }); } };
  return <ViewportPortal><div ref={grip} className="selection-grip" style={place} onClick={click} onContextMenu={event => event.preventDefault()}/><div className="selection-bounds" style={place} aria-hidden="true">{['nw', 'ne', 'sw', 'se'].map(corner => <i key={corner} className={corner}/>)}</div></ViewportPortal>;
}

// Zoomed out, the title people see is this copy on top, while the section's own title lies under any card that covers
// it, so a press there picked the card (Nov 18: a section could not be selected or resized). Presses on the copy go to
// the section's own title, as if it had been pressed: a click selects, a drag moves, a double-click renames.
const forwardToSection = id => {
  const target = () => document.querySelector(`.react-flow__node-section[data-id="${CSS.escape(id)}"] .section-label strong`);
  const forward = event => {
    const element = target();
    if (!element) return;
    event.preventDefault(); event.stopPropagation();
    element.dispatchEvent(new MouseEvent(event.type, { bubbles: true, cancelable: true, view: window, detail: event.detail, button: event.button, buttons: event.buttons,
      clientX: event.clientX, clientY: event.clientY, screenX: event.screenX, screenY: event.screenY, shiftKey: event.shiftKey, metaKey: event.metaKey, ctrlKey: event.ctrlKey, altKey: event.altKey }));
  };
  return { onMouseDown: forward, onClick: forward, onDoubleClick: forward, onContextMenu: forward };
};
function SectionTitles({ sections }) {
  const { detail, renaming } = useCanvasValue(state => ({ detail: state.detail, renaming: state.renaming }), shallowEqual);
  const zoom = useStore(state => detail === 'full' ? 1 : state.transform[2]), shown = useMemo(() => detail === 'full' ? null : visibleTitles(sections, zoom), [sections, zoom, detail]);
  if (detail === 'full' || !sections.length) return null;
  return <ViewportPortal>{sections.map(frame => frame.id === renaming || !shown.has(frame.id) ? null : <div key={frame.id} className={`section-title${frame.selected ? ' selected' : ''}${frame.data.color ? ' colored' : ''}`} style={{ transform: `translate(${frame.position.x}px, ${frame.position.y}px)`, '--frame-width': `${frame.width}px`, ...sectionStyle(frame.data.color) }} aria-hidden="true"><span {...forwardToSection(frame.id)}>{frame.data.name}</span></div>)}</ViewportPortal>;
}

function AnnotationNode(props) {
  const canvas = useCanvas(), Component = useDetail(props.id) === 'full' ? { drawing: DrawingNode, sticky: StickyNode, stamp: StampNode, shape: ShapeNode, arrow: ArrowNode, textbox: TextboxNode }[props.type] : LightAnnotation;
  return <Component {...props} actions={canvas}/>;
}
const nodeTypes = { text: TextNode, image: ImageNode, model: ModelNode, video: props => <VideoCard {...props} assetUrl={assetUrl}/>, pending: PendingNode, group: GroupNode, section: SectionNode, drawing: AnnotationNode, sticky: AnnotationNode, stamp: AnnotationNode, shape: AnnotationNode, arrow: AnnotationNode, textbox: AnnotationNode };
function FeedbackEdge(props) {
  const [path] = getBezierPath(props);
  return <BaseEdge id={props.id} path={path} pathLength="1" style={props.style} markerStart={props.markerStart} markerEnd={props.markerEnd}/>;
}
// A link's copy over a card that its own card lies on (canvas.mjs linkCopies): the same curve, cut to the covered card.
function OverEdge({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, style, data }) {
  const clip = `link-over${useId().replace(/[^\w-]/g, '')}`, [path] = getBezierPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition }), box = data.clip;
  return <><clipPath id={clip}><rect x={box.x} y={box.y} width={box.width} height={box.height} rx="10"/></clipPath><path d={path} className="react-flow__edge-path" style={style} clipPath={`url(#${clip})`}/></>;
}
// Where a card's output port is on the canvas; a card scrolled out of view and never measured uses its right edge.
const outputPoint = node => {
  const at = node?.internals.positionAbsolute, port = node?.internals.handleBounds?.source?.[0];
  if (!at) return null;
  return port ? { x: at.x + port.x + port.width / 2, y: at.y + port.y + port.height / 2 } : { x: at.x + (node.measured?.width ?? node.width ?? 0), y: at.y + (node.measured?.height ?? node.height ?? 0) / 2 };
};
// The line being dragged, plus one from every other selected input that the drop will connect (multi-connect.mjs).
function ConnectionLine({ fromNode, toNode, fromHandle, connectionStatus, fromX, fromY, fromPosition, toX, toY, toPosition, connectionLineStyle }) {
  const canvas = useCanvas(), lookup = useStoreApi().getState().nodeLookup;
  const [source, target] = fromHandle.type === 'source' ? [fromNode, toNode] : [toNode, fromNode];
  // The only group with a draggable output is a folded image slideshow.
  const invalid = toNode && (connectionStatus === 'invalid' || connectionProblem(source.type === 'group' ? { id: source.id, type: 'image' } : source, target));
  const curve = (x, y, position) => getBezierPath({ sourceX: x, sourceY: y, sourcePosition: position, targetX: toX, targetY: toY, targetPosition: toPosition })[0];
  return <g>
    {canvas.connectionLines(fromNode.id, toNode?.id).map(flowId => { const start = outputPoint(lookup.get(flowId)); return start && <path key={flowId} d={curve(start.x, start.y, Position.Right)} fill="none" className="react-flow__connection-path" style={connectionLineStyle}/>; })}
    <path d={curve(fromX, fromY, fromPosition)} fill="none" className="react-flow__connection-path" style={invalid ? { ...connectionLineStyle, stroke: 'var(--error)', strokeDasharray: '5 4' } : connectionLineStyle}/>
  </g>;
}
// Ports snap a dragged connection from this far, in canvas units (React Flow's default is 20).
const connectionRadius = 32;
const edgeTypes = { feedback: FeedbackEdge, pending: PendingEdge, numbered: NumberedEdge, over: OverEdge };
// Constant props: React Flow copies changed props into its store, and every copy re-runs every card's and edge's selector.
// As in FigJam, Shift (or ⌘) toggles a card in or out of the selection, and a Shift drag starts on empty canvas like any box.
const fitFloor = .01, noEdges = Object.freeze([]);
const defaultEdgeOptions = { type: 'default' }, panButtons = [1, 2], multiSelectKeys = ['Shift', 'Meta'], proOptions = { hideAttribution: true };
// One generation in the History tab. Memoized: a board can hold thousands, and only active runs need the 1 s timer.
const HistoryItem = React.memo(function HistoryItem({ run, now, page, canCancel, canvas, deleted = 0, nowhere = false }) {
  const gone = nowhere ? t('Deleted from the board') : deleted && deleted === run.outputIds?.length ? (deleted === 1 ? t('Result deleted') : t('All results deleted ({count})', { count: deleted })) : deleted ? t('{count} of {total} results deleted', { count: deleted, total: run.outputIds.length }) : '';
  return <div className={`history-item ${run.status}${nowhere ? ' gone' : ''}`}><button className="history-focus" aria-disabled={nowhere || undefined} data-tooltip={nowhere ? t('Its prompt and results were deleted, so there is nothing to show') : t('Show this generation')} onClick={() => { if (!nowhere) canvas.showRun(run); }}><span className="history-status"><Icon name={run.status === 'completed' ? 'check' : 'clock'} size={14}/> {busy(run) ? formatDuration(runElapsed(run, now)) : t(run.status)}</span><strong>{run.label}</strong><small>{shortWhen(run.createdAt)} · {run.task === 'describe' ? t('description') : run.task === videoTask ? t('Video') : run.task === model3dTask || run.task === mocapTask ? `${modelNames[run.model] || t('3D model')} · ${plural(run.outputIds.length, '{count} model', '{count} models')}` : plural(run.outputIds.length, '{count} image', '{count} images')}{appliedSummary(run.settings) && ` · ${appliedSummary(run.settings)}`}{page && ` · ${page}`}</small>{gone && <span className="history-deleted"><Icon name="trash" size={12}/> {gone}</span>}{run.by && <span className="history-author"><AuthorBadge author={run.by}/></span>}</button>{busy(run) && canCancel && <button className="cancel-link" data-tooltip={t('Cancel generation')} onClick={() => canvas.cancel(run.id)}>{t('Cancel run')}</button>}{run.error && <p>{t(run.error)}</p>}{!cloud && <button type="button" className="run-details-link" onClick={() => canvas.openRunDetails(run.id)}>{t('Run details')}</button>}</div>;
});
const noSections = Object.freeze([]), noNumbers = new Map();

async function api(url, options = {}) {
  const response = await request(url, options);
  const value = await response.json();
  if (!response.ok) throw Object.assign(new Error(value.error || t('Request failed.')), { status: response.status, value });
  return value;
}
const jsonOptions = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

function GenerationControl({ status, version, readiness, required = true, helperNeeded, paired, effects, onSetup, onDownloads, onFix, onDisconnect, loginBusy, onCheck, desktopMode, sharing, siteStatus, onAgentConnect }) {
  const [open, setOpen] = useState(false), container = useRef(null), trigger = useRef(null), panel = useRef(null);
  const { detection, manifest, manifestError } = useHelperDownloads(cloud, helperNeeded);
  const download = cloud ? cloudHelperDownload(detection?.packageId, manifest?.[detection?.packageId]) : null;
  const outdated = helperNeeded && paired && helperOutdated(status.helperVersion, download);
  const close = () => { setOpen(false); trigger.current?.focus(); };
  useEffect(() => {
    if (!open) return;
    panel.current?.focus();
    const outside = event => { if (!container.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const element = panel.current, anchor = trigger.current;
      if (!element || !anchor) return;
      const position = popoverPosition(anchor.getBoundingClientRect(), { width: element.offsetWidth, height: element.offsetHeight }, { width: window.innerWidth, height: window.innerHeight });
      element.style.left = `${position.left}px`; element.style.top = `${position.top}px`;
    };
    place();
    const observer = new ResizeObserver(place); observer.observe(panel.current);
    window.addEventListener('resize', place); window.addEventListener('scroll', place, true);
    return () => { observer.disconnect(); window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open]);
  const wasPaired = useRef(paired), [connected, setConnected] = useState(false);
  useEffect(() => {
    const changed = paired && !wasPaired.current; wasPaired.current = paired;
    if (!changed) return;
    effects.fire('helper', { element: trigger.current }); setConnected(true);
    const timer = setTimeout(() => setConnected(false), 650); return () => clearTimeout(timer);
  }, [paired]);
  const [usage, setUsage] = useState(null), [loading, setLoading] = useState(false);
  const requestId = useRef(0), inFlight = useRef(false), lastRequest = useRef(0);
  const ready = (!helperNeeded || paired) && status.connected && status.signedIn;
  const refresh = useCallback(async () => {
    if (!ready) { requestId.current++; inFlight.current = false; setUsage(null); setLoading(false); return; }
    if (inFlight.current) return;
    const current = ++requestId.current;
    inFlight.current = true;
    lastRequest.current = Date.now();
    setLoading(true);
    try {
      const result = await api('/api/limits', { helper: cloud });
      if (current === requestId.current) setUsage(result);
    } catch {
      if (current === requestId.current) setUsage({ available: false, buckets: [] });
    } finally {
      if (current === requestId.current) { inFlight.current = false; lastRequest.current = Date.now(); setLoading(false); }
    }
  }, [ready]);
  useEffect(() => { refresh(); return () => { requestId.current++; inFlight.current = false; }; }, [refresh]);
  // Codex may emit an update as a side effect of reading limits; avoid a request loop.
  useEffect(() => { if (version && !inFlight.current && Date.now() - lastRequest.current >= 5000) refresh(); }, [refresh, version]);
  const buckets = usage?.available && Array.isArray(usage.buckets) ? usage.buckets : [];
  const remaining = usageRemaining;
  const percents = buckets.flatMap(bucket => [bucket.primary, bucket.secondary]).map(window => remaining(window?.usedPercent)).filter(value => value !== null);
  const chip = generationChip({ readiness, required, status, helperNeeded, outdated, remaining: ready && percents.length ? Math.min(...percents) : null, desktopMode });
  const windowLabel = minutes => {
    if (!Number.isFinite(minutes) || minutes <= 0) return t('Usage window');
    if (minutes % 1440 === 0) return plural(minutes / 1440, '{count}-day limit', '{count}-day limit');
    if (minutes % 60 === 0) return plural(minutes / 60, '{count}-hour limit', '{count}-hour limit');
    return plural(minutes, '{count}-minute limit', '{count}-minute limit');
  };
  return <div className="generation-control" ref={container} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }} onKeyDown={event => {
    event.stopPropagation();
    if (event.key === 'Escape' && open) { event.preventDefault(); close(); }
  }}>
    <button ref={trigger} type="button" className={`generation-chip ${chip.tone}`} aria-expanded={open} aria-haspopup="dialog" aria-controls={open ? 'generation-details' : undefined} aria-label={t('Generation')} data-tooltip={chip.label} onClick={() => { setOpen(value => !value); if (!open) refresh(); }}>
      {connected ? <svg className="feel-check" aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8"><path pathLength="1" d="m3 8 3 3 7-7"/></svg> : <Icon name="clock" size={15}/>}
      <span>{chip.label}</span><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
    </button>
    {open && <div ref={panel} id="generation-details" className="generation-panel" role="dialog" aria-label={t('Generation')} tabIndex={-1}>
      <section className="generation-readiness">
        {helperNeeded ? <HelperConnectionDetails readiness={readiness} status={status} paired={paired} outdated={outdated} download={download} manifestError={manifestError} manifest={manifest} detection={detection}
          onSetup={() => { close(); onSetup(); }} onDownloads={() => { close(); onDownloads(); }} onFix={() => { close(); onFix(); }} onDisconnect={onDisconnect ? () => { close(); onDisconnect(); } : null} loginBusy={loginBusy}/>
          : <><strong>{t('Codex')}</strong><p>{status.error || chip.label}</p><button type="button" disabled={loginBusy} onClick={() => { close(); onCheck(); }}>{desktopMode && status.connected && !status.signedIn ? t('Sign in with ChatGPT') : t('Check Codex connection')}</button></>}
      </section>
      <section className="usage-panel">
      <div className="usage-heading"><strong>{t('Codex usage')}</strong><button type="button" onClick={refresh} disabled={!ready || loading}>{loading ? t('Refreshing…') : t('Refresh')}</button></div>
      <div aria-live="polite">
        {!ready ? <p>{t('Connect and sign in to Codex to see usage.')}</p> : loading && !usage ? <p>{t('Loading usage…')}</p> : !usage?.available || !buckets.length ? <p>{t('Usage information is unavailable. Try refreshing later.')}</p> : buckets.map((bucket, index) => <div className="usage-bucket" key={bucket.id || index}>
          {bucket.name && <h3>{bucket.name}</h3>}
          {[bucket.primary, bucket.secondary].filter(Boolean).length ? [bucket.primary, bucket.secondary].filter(Boolean).map((window, windowIndex) => {
            const percent = remaining(window.usedPercent);
            const reset = Number.isFinite(window.resetsAt) && window.resetsAt > 0 ? new Date(window.resetsAt * 1000) : null;
            const resetValid = reset && Number.isFinite(reset.getTime());
            return <div className="usage-window" key={windowIndex}>
              <div><span>{windowLabel(window.windowDurationMins)}</span><strong>{percent === null ? t('Unavailable') : t('{percent}% left', { percent })}</strong></div>
              {percent !== null && <progress max="100" value={percent} aria-label={t('{window}: {percent}% remaining', { window: windowLabel(window.windowDurationMins), percent })}/>}
              <small>{resetValid ? t('Resets {time}', { time: reset.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) }) : t('Reset time unavailable')}</small>
            </div>;
          }) : <p>{t('No usage windows available.')}</p>}
        </div>)}
      </div>
      <p className="usage-note">{t('These are Codex usage limits; image generation may have a separate limit.')}</p>
      </section>
      {sharing}
      {siteStatus && <SiteLimits status={siteStatus}/>}
      {onAgentConnect && <button type="button" className="generation-agent" onClick={() => { close(); onAgentConnect(); }}><Icon name="branch" size={15}/>{t('Connect an AI agent (MCP)…')}</button>}
    </div>}
  </div>;
}


// Nano Banana and GPT Image draw on one allowance (money per person per day, the team's monthly budget), so it shows
// once, as bars like Codex's limits; a model that isn't set up or open to this person says so on its own line.
function SiteLimits({ status }) {
  const models = [[generators.nanoBanana, 'Nano Banana', status], [generators.gptImage, 'GPT Image', status.gptImage]].filter(([, , provider]) => provider);
  const usable = models.filter(([, , provider]) => provider.configured && provider.allowed), shown = usable[0]?.[2];
  // The team's budget comes only to site admins; everyone else sees their own day, and a line once the month's budget is used up.
  const left = shown ? Math.max(0, shown.dailyUsd - shown.spentTodayUsd) : 0, team = typeof shown?.monthlyUsd === 'number', money = team ? Math.max(0, shown.monthlyUsd - shown.teamSpentUsd) : 0;
  return <section className="generation-providers">
    {shown && <>
      <div className="usage-heading"><strong>{usable.map(([, name]) => name).join(' · ')}</strong>{usable.length > 1 && <span className="shared-limit">{t('shared limit')}</span>}</div>
      <div className="usage-window"><div><span>{t('Today')}</span><strong>{t('{left} of {limit} left', { left: dollars(left), limit: dollars(shown.dailyUsd) })}</strong></div>
        <progress max={shown.dailyUsd} value={left} aria-label={t('Daily limit left')}/></div>
      {team && <div className="usage-window"><div><span>{t('Team this month')}</span><strong>{t('{left} of {limit} left', { left: dollars(money), limit: dollars(shown.monthlyUsd) })}</strong></div>
        <progress max={shown.monthlyUsd} value={money} aria-label={t('Team budget left this month')}/></div>}
      {shown.budgetUsedUp && <p><span>{t('Team budget for this month is used up')}</span></p>}
    </>}
    {models.filter(([, , provider]) => !(provider.configured && provider.allowed)).map(([id, name, provider]) => <p key={id}><strong>{name}</strong><span>{nanoState(provider, id).note}</span></p>)}
  </section>;
}

function TemplateEditor({ template, initial = template, templates, onClose, onSave, onDelete, onBusyChange }) {
  const [name, setName] = useState(initial?.name || '');
  const [color, setColor] = useState(() => template ? templateColor(template) : nextTemplateColor(templates));
  const [colorPicked, setColorPicked] = useState(false);
  const [instructions, setInstructions] = useState(initial?.instructions || '');
  const [assets, setAssets] = useState(initial?.assets || []);
  const [variables, setVariables] = useState(() => (initial?.variables || []).map(variableDraft));
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const imageInput = useRef(null), instructionsInput = useRef(null);
  // A variable's chip puts its {{name}} where the caret is in the instructions.
  const insertMention = text => {
    const input = instructionsInput.current, start = input?.selectionStart ?? instructions.length, end = input?.selectionEnd ?? start;
    setInstructions(current => current.slice(0, start) + text + current.slice(end));
    requestAnimationFrame(() => { input?.focus(); input?.setSelectionRange(start + text.length, start + text.length); });
  };
  const perform = async task => {
    setError(''); setBusy(true); onBusyChange(true);
    try { await task(); } catch (failure) { setError(failure.message || t('Something went wrong. Please try again.')); }
    finally { setBusy(false); onBusyChange(false); }
  };
  const upload = event => {
    const files = [...event.target.files]; event.target.value = '';
    if (!files.length) return;
    if (assets.length + files.length > 10) { setError(t('Choose at most 10 reference images.')); return; }
    perform(async () => {
      for (const file of files) {
        const { asset } = await api('/api/assets', { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file });
        setAssets(current => [...current, asset]);
      }
    });
  };
  return <div className="board-modal" data-analytics-area="dialog:Custom node editor" role="dialog" aria-modal="true" aria-labelledby="template-editor-title" onKeyDown={event => { if (event.key === 'Escape' && !busy) onClose(); }}>
    <form className="template-editor" onSubmit={event => { event.preventDefault(); if (!name.trim() || busy) return; perform(async () => onSave({ name: name.trim(), instructions, assets, variables: variablesFromDrafts(variables), ...(template || colorPicked ? { color } : {}), ...(initial?.labelOutputs === undefined ? {} : { labelOutputs: initial.labelOutputs }) })); }}>
      <h2 id="template-editor-title">{template ? t('Edit custom node') : t('Create custom node')}</h2>
      <p className="template-intro">{cloud ? t('Save instructions and reference images to reuse on this board. Everyone on it can use and change them.') : t('Save instructions and reference images to reuse on any board.')}</p>
      <label htmlFor="template-name">{t('Name')}</label>
      <input id="template-name" autoFocus value={name} maxLength={80} placeholder={t('e.g. Character multiview')} onChange={event => setName(event.target.value)} disabled={busy} required/>
      <fieldset className="template-colors"><legend>{t('Colour')}</legend>{templatePalette.map(value => <button key={value} type="button" aria-label={t('Colour {value}', { value })} aria-pressed={color === value} style={{ '--swatch-color': value }} disabled={busy} onClick={() => { setColor(value); setColorPicked(true); }}>{color === value && <Icon name="check" size={14}/>}</button>)}</fieldset>
      <label htmlFor="template-instructions">{t('Additional instructions')}</label>
      <textarea id="template-instructions" ref={instructionsInput} value={instructions} maxLength={100000} placeholder={t('Describe the result you want this node to create…')} onChange={event => setInstructions(event.target.value)} disabled={busy} rows={5}/>
      <p className="template-hint">{t('These instructions are included with the text you write in the node.')}</p>
      <div className="template-reference-heading"><span>{t('Variables')} <small>{variables.length}/20</small></span></div>
      <p className="template-hint template-variables-hint">{t('Write {mention} in the instructions. Every prompt made from this node gets a field for its value.', { mention: '{{name}}' })}</p>
      <TemplateVariables drafts={variables} setDrafts={setVariables} instructions={instructions} setInstructions={setInstructions} insert={insertMention} disabled={busy} Icon={Icon}/>
      <div className="template-reference-heading"><span>{t('Reference images')} <small>{assets.length}/10</small></span><button type="button" onClick={() => imageInput.current?.click()} disabled={busy || assets.length >= 10}>{t('+ Add images')}</button></div>
      <input ref={imageInput} className="template-file-input" type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple onChange={upload} tabIndex={-1} aria-label={t('Choose reference images')}/>
      {assets.length ? <div className="template-reference-grid">{assets.map((asset, index) => <div className="template-reference" key={`${asset}-${index}`}><img src={assetUrl(asset)} referrerPolicy="no-referrer" crossOrigin={hosted ? 'anonymous' : undefined} alt={t('Reference {number}', { number: index + 1 })}/><button type="button" aria-label={t('Remove reference {number}', { number: index + 1 })} data-tooltip={t('Remove reference')} disabled={busy} onClick={() => setAssets(current => current.filter((_, i) => i !== index))}><Icon name="close" size={13}/></button></div>)}</div> : <p className="template-hint">{t('Optional. These images are included every time you run the node.')}</p>}
      {error && <p className="template-error" role="alert">{error}</p>}
      <div className="template-editor-actions">{template && <button className="template-delete" type="button" disabled={busy} onClick={() => { if (window.confirm(t('Delete this custom node? Nodes already on your boards will keep their settings.'))) perform(onDelete); }}>{t('Delete')}</button>}<button type="button" disabled={busy} onClick={onClose}>{t('Cancel')}</button><button className="primary-button" type="submit" disabled={busy || !name.trim()}>{busy ? t('Working…') : t('Save custom node')}</button></div>
    </form>
  </div>;
}

function TemplateDetails({ template, library = false, onClose }) {
  return <div className="board-modal" data-analytics-area="dialog:Custom node details" role="dialog" aria-modal="true" aria-labelledby="template-details-title" onKeyDown={event => { if (event.key === 'Escape') onClose(); }}>
    <div className="template-details">
      <h2 id="template-details-title">{template.name}</h2>
      <p className="template-hint">{library ? t('A custom node saved on this board.') : t('These settings are saved in this node. Editing the library won’t change them.')}</p>
      <h3>{t('Additional instructions')}</h3><p className="template-instructions">{template.instructions || t('No additional instructions')}</p>
      {template.variables?.length > 0 && <><h3>{t('Variables')}</h3><ul className="template-variable-list">{template.variables.map(variable => <li key={variable.name}><code>{`{{${variable.name}}}`}</code> {variable.type === 'choice' ? variable.options.join(' · ') : String(variable.value)}</li>)}</ul></>}
      <h3>{t('Reference images')}</h3>
      {template.assets?.length ? <div className="template-reference-grid">{template.assets.map((asset, index) => <div className="template-reference" key={`${asset}-${index}`}><img src={assetUrl(asset)} referrerPolicy="no-referrer" crossOrigin={hosted ? 'anonymous' : undefined} alt={t('Reference {number}', { number: index + 1 })}/></div>)}</div> : <p className="template-hint">{t('No saved reference images')}</p>}
      <div className="template-details-actions"><button className="primary-button" autoFocus onClick={onClose}>{t('Done')}</button></div>
    </div>
  </div>;
}

// Desktop agents reach the app's local stdio server; on team boards they connect to the site's MCP address and sign in there.
function AgentConnect({ onClose, cloud = false }) {
  const [setup, setSetup] = useState(cloud ? { available: true } : null), [error, setError] = useState(''), [copyStatus, setCopyStatus] = useState('');
  const promptRef = useRef(null), endpoint = `${location.origin}/mcp`;
  // On team boards: which agents this person connected (their OAuth grants), and when one last called a tool.
  const [agents, setAgents] = useState(null), [agentsError, setAgentsError] = useState(''), [removing, setRemoving] = useState('');
  useEffect(() => {
    if (!cloud) return;
    let active = true;
    api('/api/agents').then(value => { if (active) setAgents(value); }).catch(() => { if (active) setAgentsError(t('Could not load your connected agents.')); });
    return () => { active = false; };
  }, [cloud]);
  const disconnect = async agent => {
    setRemoving(agent.id); setAgentsError('');
    try { await api(`/api/agents/${encodeURIComponent(agent.id)}`, { method: 'DELETE' }); setAgents(current => ({ ...current, agents: current.agents.filter(item => item.id !== agent.id) })); }
    catch (cause) { setAgentsError(cause.message || t('Could not disconnect the agent.')); }
    finally { setRemoving(''); }
  };
  const ago = value => relativeTime(new Date(value).toISOString(), Date.now(), { recently: t('recently'), now: t('just now'), ago: (count, unit) => plural(count, ...agoForms[unit]) });
  useEffect(() => {
    if (cloud) return;
    let active = true;
    api('/api/desktop/mcp-setup').then(value => { if (active) setSetup(value); }).catch(() => { if (active) setError(t('Could not load connection details. Restart Concept Graph and try again.')); });
    return () => { active = false; };
  }, [cloud]);
  const prompt = cloud ? `Connect your current agent to my Concept Graph team boards. It is a remote MCP server (Streamable HTTP) at ${endpoint} that signs in with OAuth; no API key is needed. Register it as "concept-graph" in your MCP client, preserving other settings: in Claude Code, claude mcp add --transport http --scope user concept-graph ${endpoint}; in Codex, codex mcp add concept-graph --url ${endpoint}, then codex mcp login concept-graph. Then start the sign-in so I can approve access in my browser, and tell me if a new session or restart is needed. Do not expose tokens or board contents.`
    : setup?.command && Array.isArray(setup.args) ? `Connect your current agent to the local Concept Graph MCP server using stdio. Concept Graph is installed on this computer. Use this configuration:\n${JSON.stringify({ command: setup.command, args: setup.args }, null, 2)}\nCheck the existing concept-graph configuration for your client; register it if missing or update outdated paths if needed, preserving other settings. Verify the connection and tell me if a new session or restart is needed. Keep Concept Graph open, and do not expose credentials or board contents.` : '';
  const copy = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(prompt);
      setCopyStatus(t('Copied! Paste it into your agent.'));
    } catch {
      promptRef.current?.focus();
      promptRef.current?.select();
      try {
        if (!document.execCommand('copy')) throw new Error('Copy failed');
        setCopyStatus(t('Copied! Paste it into your agent.'));
      } catch { setCopyStatus(t('Select the text and copy it using your keyboard.')); }
    }
  };
  return <div className="board-modal" role="dialog" aria-label={t('Connect MCP')} aria-modal="true" aria-labelledby="agent-connect-title" onKeyDown={event => { if (event.key === 'Escape') onClose(); }}>
    <div className="agent-connect-card">
      <div className="agent-connect-heading"><div><span className="eyebrow">{t('MCP CONNECTION')}</span><h2 id="agent-connect-title">{t('Connect MCP')}</h2></div><button type="button" className="icon-button" aria-label={t('Close')} onClick={onClose}><Icon name="close" size={17}/></button></div>
      {cloud && <section className="agent-status" aria-label={t('Your connected agents')}>
        {agentsError ? <p className="agent-connect-error" role="alert">{agentsError}</p> : null}
        {!agents ? !agentsError && <p>{t('Checking your connected agents…')}</p>
          : agents.agents.length ? <>
            <p className={`agent-status-line${agents.lastUsed && Date.now() - agents.lastUsed < agentShownMs ? ' active' : ''}`}><span className="agent-status-dot" aria-hidden="true"/>{agents.lastUsed ? t('Your agent last worked {time}.', { time: ago(agents.lastUsed) }) : t('Connected, not used yet.')}</p>
            <ul className="agent-list">{agents.agents.map(agent => <li key={agent.id}><span><b>{agent.client || t('AI agent')}</b>{agent.connectedAt && <small>{t('connected {time}', { time: ago(agent.connectedAt) })}</small>}</span>
              <button type="button" className="ghost-button" aria-label={t('Disconnect agent')} disabled={removing === agent.id} onClick={() => disconnect(agent)}>{removing === agent.id ? t('Disconnecting…') : t('Disconnect')}</button></li>)}</ul>
          </> : <p className="agent-status-line"><span className="agent-status-dot" aria-hidden="true"/>{agents.available === false ? t('Agents cannot connect at this address.') : t('No agent is connected yet.')}</p>}
      </section>}
      <p>{cloud ? t('Copy this message and send it to Claude Code, Codex or another agent. It connects with your Google sign-in, and you approve access in the browser.') : t('Copy this message and send it to Codex or Claude Code running on this computer. The agent can set up the connection for you.')}</p>
      {error ? <p className="agent-connect-error" role="alert">{error}</p> : !setup ? <p>{t('Loading connection details…')}</p> : <>
        {!setup.available && <p className="agent-connect-error" role="alert">{t('MCP is unavailable in this window. Close any other Concept Graph window and restart the app.')}</p>}
        {prompt && <><label htmlFor="agent-connect-prompt">{t('Message for your agent')}</label><textarea id="agent-connect-prompt" ref={promptRef} readOnly value={prompt} rows={7} onFocus={event => event.target.select()}/><div className="agent-connect-actions"><button className="primary-button" autoFocus type="button" onClick={copy}><Icon name="copy" size={15}/> {t('Copy message')}</button><span role="status">{copyStatus}</span></div></>}
      </>}
      {cloud && <p>{t('In apps such as Claude Desktop, add a custom connector with this address: {url}', { url: endpoint })}</p>}
      <p className="agent-connect-note">{cloud ? t('A connected agent acts as you: it can read and change every board you can open, and start Nano Banana or GPT Image generation.') : t('Keep Concept Graph open. A connected agent can read and change your boards and images, and start generation.')}</p>
    </div>
  </div>;
}

function App({ boardId, boards, updateBoards, selectBoard, theme, setTheme, waitForPreferences, desktopMode, mcpEnabled, editorReadyCallback, cloudSession, helperSession }) {
  const [nodes, setNodes] = useState([]), [edges, setEdges] = useState([]), [runs, setRuns] = useState([]);
  const dictationLanguage = useDictationLanguage();
  // Who is looking, for this device's own preferences: the signed-in person on cloud boards, else this install.
  const viewer = cloud ? `cloud:${cloudSession.user.name}` : hosted ? 'hosted' : 'local';
  const effects = useInteractionFeedback(viewer);
  const waiting = useWaitingVideos(viewer);
  const [preferencesOpen, setPreferencesOpen] = useState(false);
  const userGeneration = useRef(new Map()), runsToReveal = useRef(new Set()), revealHold = useRef(new Map());
  const feedbackSeeded = useRef(false);
  const [resizeRecovery, setResizeRecovery] = useState(null), resizingReferences = useRef(false);
  const [fileOver, setFileOver] = useState(false);
  const runRef = useRef(runs); runRef.current = runs;
  const pendingSpawns = useRef(new Map());
  const [groups, setGroups] = useState([]), [focusId, setFocusId] = useState(null);
  const [sections, setSections] = useState(noSections), [renaming, setRenaming] = useState(null), [tool, setTool] = useState('select');
  const [viewerSlides, setViewerSlides] = useState(() => new Map()), [learnedAspects, setLearnedAspects] = useState(() => new Map());
  const [pen, setPen] = useState({ color: penPalette[0], width: 4 }), [stickyColor, setStickyColor] = useState(stickyPalette[0]), [stamp, setStamp] = useState('like');
  const [shape, setShape] = useState({ kind: 'rectangle', color: shapePalette[0] }), [arrowColor, setArrowColor] = useState(arrowPalette[0]), arrowDraft = useRef(null), [textStyle, setTextStyle] = useState({ size: textboxSize }), freshText = useRef(null);
  const strokePreview = useRef(null), stroke = useRef(null), toolRef = useRef('select'), sectionPreview = useRef(null), sectionDraft = useRef(null), sectionMoves = useRef(new Map());
  // The Laser's current burst: its marks, the pointer drawing one now, and the timer that fades or removes it.
  const laserLayer = useRef(null), laser = useRef(null), ownLaserColor = laserColor(cloudSession?.user?.color);
  const clearLaser = () => { const beam = laser.current; if (!beam) return; clearTimeout(beam.timer); laser.current = null; laserLayer.current?.show(null); cloudSession?.laser?.(null); if (canvasElement.current) delete canvasElement.current.dataset.laserDown; };
  const fadeLaser = beam => {
    if (laser.current !== beam) return;
    beam.fading = true; laserLayer.current?.fade(); cloudSession?.laser?.(null);
    beam.timer = setTimeout(() => { if (laser.current === beam) { laser.current = null; laserLayer.current?.show(null); } }, laserGoneMs);
  };
  const chooseTool = value => { clearLaser(); if (stroke.current) cloudSession?.stroke?.(null); if (stroke.current || sectionDraft.current || arrowDraft.current) moving.current = false; toolRef.current = value; setTool(value); stroke.current = null; sectionDraft.current = null; arrowDraft.current = null; strokePreview.current?.show([]); sectionPreview.current?.show(null); if (canvasElement.current) delete canvasElement.current.dataset.penDown; };
  const [focusControl, setFocusControl] = useState('text'), [highlight, setHighlight] = useState(null), [helperOffline, setHelperOffline] = useState(false);
  const viewOnlyNoticed = useRef(0), imageDrop = useRef(null), canvasElement = useRef(null), highlightTimer = useRef(null), pendingIntent = useRef(null), alive = useRef(true), runAction = useRef(null), generationStarting = useRef(new Set());
  const guide = useGettingStarted(gettingStartedKey(viewer));
  const groupRef = useRef([]), sectionRef = useRef(noSections);
  // Pages are part of the board; the open page and its viewport are this person's preference.
  const [pages, setPages] = useState(defaultPages), pagesRef = useRef(pages);
  const pagePreferenceKey = `concept-graph-pages:${viewer}:${boardId}`;
  const pagePreference = useRef(null);
  pagePreference.current ||= readPagePreference(localStorage, pagePreferenceKey);
  const [pageChoice, setPageChoice] = useState(() => (cloudSession && pageFromHash(location.hash)) || pagePreference.current.page);
  const activePage = resolvePage(pages, pageChoice), activePageRef = useRef(activePage); activePageRef.current = activePage;
  const [pageDelete, setPageDelete] = useState(null), [bulkDelete, setBulkDelete] = useState(null);
  const [status, setStatus] = useState({}), [saved, setSaved] = useState('Loading…'), [loaded, setLoaded] = useState(false);
  const [limitsVersion, setLimitsVersion] = useState(0);
  const [toast, setToast] = useState(''), [viewId, setViewId] = useState(null), [viewSize, setViewSize] = useState(null), [starting, setStarting] = useState(null);
  const [comparing, setComparing] = useState(false);
  const [imageEdit, setImageEdit] = useState(null), [modelView, setModelView] = useState(null);
  // Split grid nodes cutting in this browser: progress while they work, or why the last one failed.
  const [splitting, setSplitting] = useState(() => new Map()), splittingRef = useRef(new Set());
  const [tab, setTab] = useState('canvas'), [historyBy, setHistoryBy] = useState(null);
  // Old generations still on their way from their files; the counts include them from the start.
  const [runsComing, setRunsComing] = useState(0);
  // Node IDs on the board, so History can mark generations whose results were deleted; only while History is open.
  const boardNodeIds = useMemo(() => tab === 'history' ? new Set(nodes.map(node => node.id)) : null, [tab, nodes]);
  const [diagnosticsId, setDiagnosticsId] = useState(null);
  const diagnosticsReturnFocus = useRef(null);
  const openRunDetails = id => { diagnosticsReturnFocus.current = document.activeElement; setDiagnosticsId(id); };
  const [switching, setSwitching] = useState(false), [uploading, setUploading] = useState(false);
  const [transfer, setTransfer] = useState(null);
  const [login, setLogin] = useState(null), [loginBusy, setLoginBusy] = useState(false);
  const [installCodex, setInstallCodex] = useState(false);
  const [dismissSignIn, setDismissSignIn] = useState(false);
  const [templates, setTemplates] = useState([]), [templatesError, setTemplatesError] = useState('');
  const [help, setHelp] = useState(null);
  const shortcuts = useShortcutOverrides(), mac = platformIsMac();
  const helpReturnFocus = useRef(null);
  const openHelp = (item, via = 'button') => {
    if (cloud) track('help_opened', { item, via });
    if (item === 'shortcuts' || item === 'whats_new') helpReturnFocus.current = document.activeElement;
    if (item === 'getting_started') { guide.reopen(); setHelp(null); } else setHelp(item);
  };
  const [templateForm, setTemplateForm] = useState(null), [templateDetails, setTemplateDetails] = useState(null), [templateBusy, setTemplateBusy] = useState(false);
  const [copyTemplates, setCopyTemplates] = useState(false);
  const [discovery, setDiscovery] = useState(() => readDiscovery());
  const [templateInvitation, setTemplateInvitation] = useState(false), [templateTip, setTemplateTip] = useState(null);
  const [firstHintDismissed, setFirstHintDismissed] = useState(firstPromptHintDismissed), firstPrompt = useRef(null);
  const discoveryRef = useRef(discovery);
  const recordDiscovery = change => { const next = { ...discoveryRef.current, ...writeDiscovery(undefined, change), ...change }; discoveryRef.current = next; setDiscovery(next); };
  const templateUsed = () => { recordDiscovery({ used: true, invitationSeen: true }); setTemplateInvitation(false); setTemplateTip(null); };
  const [agentConnect, setAgentConnect] = useState(false);
  const [mcpBusy, setMcpBusy] = useState(false);
  const editorId = useRef(null), editorReady = useRef(false), mcpLocked = useRef(false), mcpBarrier = useRef(null), mcpUiRequest = useRef(null), moving = useRef(false), connecting = useRef(false);
  const boardFileInput = useRef(null);
  const [boardForm, setBoardForm] = useState(null), [nameDraft, setNameDraft] = useState(''), [deleteName, setDeleteName] = useState('');
  const originalBoardName = useRef(''), localBoardMenuButton = useRef(null), previousBoardForm = useRef(null);
  const boardMenuButton = cloudSession?.boardMenuButton || localBoardMenuButton;
  useEffect(() => {
    if (previousBoardForm.current && !boardForm) restoreDialogFocus(boardMenuButton.current);
    previousBoardForm.current = boardForm;
  }, [boardForm]);
  const switchingRef = useRef(false), uploads = useRef(0);
  const boardPath = `/api/boards/${boardId}`;
  const currentBoard = boards.find(board => board.id === boardId);
  const loadDiagnosticRun = useCallback(async id => { const { board } = await api(boardPath); return board.graph.runs.find(run => run.id === id) || null; }, [boardPath]);
  useEffect(() => { setDiagnosticsId(null); }, [boardId]);
  const [connectionType, setConnectionType] = useState('text');
  const [now, setNow] = useState(Date.now);
  const hasActiveRuns = runs.some(busy);
  const quitState = useRef({});
  quitState.current = { starting, transfer, templateForm, templateBusy };
  useEffect(() => {
    if (!hasActiveRuns) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [hasActiveRuns]);
  const modalOpen = useRef(false);
  const showSignIn = desktopMode && loaded && status.connected && !status.signedIn && !dismissSignIn && !login;
  const pairing = !!(cloudSession?.pairing || helperSession?.pairing), helperNeeded = cloud || hosted;
  // A viewer of a shared board sees it live and can select, copy and look around but change nothing; the room ignores their edits too.
  const readOnly = cloud && cloudSession.role === 'view', readOnlyRef = useRef(readOnly), canRename = !cloud || cloudSession.role === 'owner'; readOnlyRef.current = readOnly;
  useEffect(() => { if (readOnly) setImageEdit(null); }, [readOnly]);
  const [askingEdit, setAskingEdit] = useState(false);
  modalOpen.current = comparing || !!modelView || !!help || !!imageEdit || !!viewId || !!boardForm || !!pageDelete || !!templateForm || !!templateDetails || copyTemplates || !!diagnosticsId || agentConnect || preferencesOpen || switching || !!transfer || !!login || installCodex || showSignIn || pairing;
  useEffect(() => {
    const receive = event => { if (event.key === discoveryKey) { const value = readDiscovery(); discoveryRef.current = value; setDiscovery(value); if (value.used || value.invitationSeen) setTemplateInvitation(false); if (value.used) setTemplateTip(null); } };
    window.addEventListener('storage', receive);
    return () => window.removeEventListener('storage', receive);
  }, []);
  useEffect(() => {
    if (invitationDue({ loaded, canvas: tab === 'canvas', readOnly, generated: guide.state.done.generate, discovery })) {
      setTemplateInvitation(true); recordDiscovery({ invitationSeen: true });
    }
  }, [loaded, tab, readOnly, discovery.used, discovery.invitationSeen, guide.state.done.generate]);
  const flow = useReactFlow();
  useEffect(() => { if (cloud && loaded) { analyticsView('board', boardId, activePage); analyticsViewport(() => flow.getViewport().zoom); analyticsReady(); } }, [loaded, boardId, activePage]);
  const nodesInitialized = useNodesInitialized(), openingViewDone = useRef(false), viewerMoved = useRef(false);
  useEffect(() => {
    if (!cloudSession || !loaded || !flow.viewportInitialized) return;
    const jump = () => {
      if (boardFromPath(location.pathname) !== boardId) return;
      const nodeId = nodeFromHash(location.hash);
      if (nodeId === null) {
        const requested = pageFromHash(location.hash);
        const target = requested === null ? activePageRef.current : resolvePage(pagesRef.current, requested);
        if (requested !== null && target !== requested) inform(t('This page no longer exists. Opened the first page.'));
        latest.current.showPage(target);
        return;
      }
      if (nodeRef.current.some(node => node.id === nodeId)) {
        // The opening fit and its delayed retries must not take the view back from this link.
        openingViewDone.current = true; viewerMoved.current = true;
        latest.current.focusNode(nodeId, 'chat');
        // focusNode only nudges a node into view, and on a fresh load it left the default viewport in place. A link lands
        // with the node centred, once its page has rendered; no transition, so nothing on the page can cut it short.
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const node = nodeRef.current.find(node => node.id === nodeId);
          if (!node || !alive.current || nodePage(node, pagesRef.current) !== activePageRef.current) return;
          const size = measureView(viewCache.current)(node), { width, height } = flowStore.getState();
          const zoom = Math.max(.15, Math.min(1, .8 * width / size.width, .8 * height / size.height));
          flow.setCenter(node.position.x + size.width / 2, node.position.y + size.height / 2, { zoom });
        }));
      } else notify(t('That node is no longer on this board.'));
      writePageAddress(activePageRef.current);
    };
    jump(); window.addEventListener('hashchange', jump); window.addEventListener('popstate', jump);
    return () => { window.removeEventListener('hashchange', jump); window.removeEventListener('popstate', jump); };
  }, [loaded, flow.viewportInitialized, boardId, pages]);
  const scoped = useMemo(() => pageContent({ nodes, edges, groups, sections }, activePage, pages), [nodes, edges, groups, sections, activePage, pages]);
  // Board-sized derivations are memoized, so the 1 s generation timer and other small updates do no per-node work.
  const canAlign = useMemo(() => { const alignable = alignIds(scoped); return scoped.nodes.filter(node => alignable.has(node.id) && !isAnnotation(node)).length >= 2; }, [scoped]);
  // Fitting can always step back to the whole page: a big page far out is one picture (board-overview.mjs). React Flow
  // holds its cards hidden then, so a fit names the ones it means.
  const [overview, setOverview] = useState(false), overviewRef = useRef(false), pageView = useRef(null);
  const shownCards = () => overviewRef.current ? pageView.current.nodes : flow.getNodes();
  const fitView = (options = {}) => flow.fitView({ minZoom: fitFloor, ...options, ...(pageView.current ? { includeHiddenNodes: true, nodes: options.nodes || pageView.current.nodes.filter(node => !node.hidden) } : {}) });
  useEffect(() => {
    if (!loaded || openingViewDone.current || activePageRef.current !== activePage) return;
    if (!scoped.nodes.length && !scoped.sections.length) { openingViewDone.current = true; return; }
    if (!nodesInitialized || !flow.viewportInitialized) return;
    openingViewDone.current = true;
    const page = activePageRef.current, fit = () => fitView({ padding: .18, minZoom: fitFloor, maxZoom: 1 });
    // Reopening returns to this person's last view of the page while it still shows something; first visits fit the page.
    const size = measureView(viewCache.current), { width, height } = flowStore.getState();
    const boxes = [...scoped.nodes.map(node => ({ ...node.position, ...size(node) })), ...scoped.sections];
    const kept = openingViewport(pagePreference.current.viewports[page] || (page === defaultPageId && !cloud && base.current.viewport), boxes, { width, height });
    if (kept) { viewerMoved.current = true; flow.setViewport(kept); return; }
    fit();
    // Image nodes grow as their pictures load, so refit briefly unless the viewer has moved the canvas.
    [400, 1000, 2000, 3500].forEach(ms => setTimeout(() => { if (!viewerMoved.current && activePageRef.current === page) fit(); }, ms));
  }, [loaded, scoped.nodes.length, scoped.sections.length, nodesInitialized, flow, activePage]);
  const teammateCodex = cloud && cloudSession.codex?.outgoing?.granted && cloudSession.codex.outgoing.available ? cloudSession.codex.outgoing : null;
  const codexReadiness = generationReadiness({ required: helperNeeded, paired: cloud ? cloudSession.paired : !!helperSession?.paired, online: !helperOffline, status, teammate: teammateCodex });
  const ownReady = (codexReadiness.own || codexReadiness).key === 'ready';
  const teamNano = nanoState(cloudSession?.nano), teamGpt = nanoState(cloudSession?.nano?.gptImage, generators.gptImage, cloudSession?.nano);
  const defaultGenerator = startingGenerator({ last: readLastGenerators().image, codexReady: codexReadiness.key === 'ready', known: !!cloudSession?.nano, nano: teamNano, gpt: teamGpt });
  const codexRequired = !cloud || generationRequired({ teamKey: !!((cloudSession?.nano?.configured && cloudSession.nano.allowed && teamNano.ready) || (cloudSession?.nano?.gptImage?.configured && cloudSession.nano.gptImage.allowed && teamGpt.ready)), selected: scoped.nodes.filter(node => node.selected && node.type === 'text' && !isAnnotation(node)), defaultGenerator });
  const readiness = codexRequired ? codexReadiness : generationReadiness({ required: false });
  const showHelperStep = useRef(helperNeeded && readiness.key !== 'ready');
  const siteReady = cloud && !!cloudSession.nano?.configured && !!cloudSession.nano?.allowed;
  const gettingStartedSteps = checklistSteps(guide.state, helperNeeded && !siteReady, showHelperStep.current ? false : readiness.key === 'ready');
  // Actual Codex checks still guard Codex runs and sharing, even when the chip says the team key is ready.
  const readinessRef = useRef(codexReadiness); readinessRef.current = codexReadiness;
  const nano = nanoState(cloudSession?.nano), nanoRef = useRef(nano); nanoRef.current = nano;
  const video = videoState(cloudSession?.nano?.video, cloudSession?.nano), videoRef = useRef(video); videoRef.current = video;
  const mocap = mocapState(cloudSession?.nano?.mocap, cloudSession?.nano), mocapRef = useRef(mocap); mocapRef.current = mocap;
  const model3d = nanoState(cloudSession?.nano?.model3d, model3dTask, cloudSession?.nano), model3dRef = useRef(model3d); model3dRef.current = model3d;
  const canSelectObject = !!(cloud && !readOnly && cloudSession?.nano?.fal && cloudSession.nano.allowed);
  const extract = extractState(cloudSession?.nano), extractRef = useRef(extract); extractRef.current = extract;
  const vectorize = vectorizeState(cloudSession?.nano), vectorizeRef = useRef(vectorize); vectorizeRef.current = vectorize;
  const imageControl = { [controlnetTask]: imageControlState(cloudSession?.nano) };
  const imageControlRef = useRef(imageControl); imageControlRef.current = imageControl;
  const gpt = nanoState(cloudSession?.nano?.gptImage, generators.gptImage, cloudSession?.nano), gptRef = useRef(gpt); gptRef.current = gpt;
  const nodeRef = useRef([]), edgeRef = useRef([]), base = useRef({ revision: 0, nodes: [], edges: [] }), nodeCommit = useRef(null);
  const cloudBase = useRef({ nodes: [], edges: [], groups: [], runs: [] }), applyingCloud = useRef(false), cloudOfflineEdits = useRef(false), cloudRuns = useRef({ source: null, shown: new WeakMap(), count: 0 });
  const dirty = useRef(false), version = useRef(0), saving = useRef(null), saveTimer = useRef(null), viewport = useRef({ x: 0, y: 0, zoom: 1 });
  const history = useRef([]), future = useRef([]), lastHistory = useRef('');
  const remoteGroups = useRef({ version: 0, added: new Map() });
  const remoteCaptions = useRef({ version: 0, added: new Map() });
  const mouse = useRef({ x: innerWidth / 2, y: innerHeight / 2 }), mouseInside = useRef(false), fileInput = useRef(null), modelInput = useRef(null), toastTimer = useRef(null);
  const keepToastRoom = useMemo(() => toastRoom(), []);
  const saveFn = useRef(null);
  // Both show the same toast. notify is for a problem: analytics logs it as an error, keeping only the interface's fixed
  // wording. inform is for news (a confirmation, progress, a teammate's doing): counted by a fixed ID, or not at all when
  // other events already record it, since every row costs D1 writes.
  const inform = useCallback((message, notice) => { if (cloud && notice) track('notice', { target: notice }, 'app'); setToast(message); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(''), 6500); }, []);
  const notify = useCallback(message => { if (cloud) track('notify', { message: String(message) }, 'error'); inform(message); }, [inform]);
  const askToEdit = async () => { setAskingEdit(true); try { await cloudSession.requestEdit(); } catch (error) { notify(error.message); } finally { setAskingEdit(false); } };
  const refreshTemplates = useCallback(async () => {
    // An unchanged library keeps its identity, so a change elsewhere on the board does not re-render every prompt.
    const show = list => setTemplates(current => JSON.stringify(current) === JSON.stringify(list) ? current : list);
    if (cloudSession) { show(cloudSession.templates.read()); setTemplatesError(''); return; }
    try { show((await api('/api/templates')).templates); setTemplatesError(''); }
    catch { setTemplatesError(t('Custom nodes unavailable.')); }
  }, []);
  // A cloud board's custom nodes live in its document and arrive with everyone's other changes.
  useEffect(() => { refreshTemplates(); return cloudSession?.templates.subscribe(refreshTemplates); }, [refreshTemplates]);
  useEffect(() => { if (cloudSession) { setStatus(cloudSession.helperStatus); if (cloudSession.paired) setHelperOffline(false); } }, [cloudSession?.paired, cloudSession?.helperStatus]);
  useEffect(() => { if (helperSession?.status) { setStatus(helperSession.status); setHelperOffline(false); helperSession.reconnect?.(); } }, [helperSession?.status]);
  useEffect(() => { if (cloudSession?.error) notify(cloudSession.error); }, [cloudSession?.error, notify]);
  // Teammates on this board see whether this person's Codex can take their generations.
  useEffect(() => { cloudSession?.shareCodex?.(ownReady); }, [ownReady]);
  // Teammates see which tool this person holds on their cursor.
  useEffect(() => { cloudSession?.tool?.(tool); }, [cloudSession, tool]);
  useEffect(() => {
    if (!cloudSession) return;
    cloudSession.notify = notify; cloudSession.inform = inform;
    return () => { cloudSession.notify = null; cloudSession.inform = null; };
  }, [notify, inform]);
  useEffect(() => { if (cloudSession) cloudSession.selection([...scoped.nodes.filter(node => node.selected).map(node => node.id), ...scoped.groups.filter(group => group.selected).map(group => group.id), ...scoped.sections.filter(section => section.selected).map(section => section.id)]); }, [nodes, groups, sections, activePage]);
  useEffect(() => { cloudSession?.page?.(activePage); }, [activePage]);
  const putNodes = value => { nodeRef.current = typeof value === 'function' ? value(nodeRef.current) : value; clearTimeout(nodeCommit.current); nodeCommit.current = null; setNodes(nodeRef.current); };
  // Typing updates the board (saves, sync, generation) at once but the editor's React state at most every 200ms,
  // so a keystroke re-renders only its own card. The commit renders synchronously, so no keystroke can land between.
  const putNodesSoon = update => {
    nodeRef.current = update(nodeRef.current);
    nodeCommit.current ||= setTimeout(() => { nodeCommit.current = null; if (alive.current) flushSync(() => setNodes(nodeRef.current)); }, 200);
  };
  const putEdges = value => { edgeRef.current = typeof value === 'function' ? value(edgeRef.current) : value; setEdges(edgeRef.current); };
  const putGroups = value => { groupRef.current = typeof value === 'function' ? value(groupRef.current) : value; setGroups(groupRef.current); };
  const putPages = value => { pagesRef.current = typeof value === 'function' ? value(pagesRef.current) : value; setPages(pagesRef.current); };
  const putSections = value => { sectionRef.current = typeof value === 'function' ? value(sectionRef.current) : value; setSections(sectionRef.current); };
  const deselectSections = () => putSections(current => current.some(section => section.selected) ? current.map(deselected) : current);
  const currentGraph = () => ({ nodes: nodeRef.current, edges: edgeRef.current, groups: groupRef.current, sections: sectionRef.current });
  const observeSpawns = (graph, nextRuns, live = false) => {
    pendingSpawns.current = observePendingSpawns(pendingSpawns.current, graph, nextRuns, { now: performance.now(), live, local: !cloud, userName: cloudSession?.user.name });
  };
  // What undo snapshots: the whole board, every page.
  const boardContent = () => ({ ...currentGraph(), pages: pagesRef.current });
  // User-level actions see only the open page; saves, sync and history always keep the whole board.
  const pageGraph = () => pageContent(currentGraph(), activePageRef.current, pagesRef.current);
  const placeOnPage = node => assignPage(node, activePageRef.current);
  const rememberPage = () => writePagePreference(localStorage, pagePreferenceKey, { page: activePageRef.current, viewports: pagePreference.current.viewports }, pagesRef.current);
  const writePageAddress = (pageId, push = false) => {
    if (!cloudSession || !loaded || boardFromPath(location.pathname) !== boardId) return;
    const hash = pageHash(pageId);
    if (location.hash === hash) return;
    const url = location.pathname + location.search + hash;
    if (push) window.history.pushState(window.history.state, '', url);
    else window.history.replaceState(window.history.state, '', url);
  };
  const showPage = (pageId, { restoreView = true, push = false } = {}) => {
    const target = resolvePage(pagesRef.current, pageId), previous = activePageRef.current;
    writePageAddress(target, push);
    if (target === previous) {
      if (pageChoice !== target) setPageChoice(target);
      if (pagePreference.current.page !== target) { pagePreference.current.page = target; rememberPage(); }
      return false;
    }
    if (restoreView) finishBoardEdit();
    if (openingViewDone.current) pagePreference.current.viewports[previous] = flow.getViewport();
    activePageRef.current = target; pagePreference.current.page = target; setPageChoice(target);
    putNodes(current => current.some(node => node.selected) ? current.map(node => node.selected ? { ...node, selected: false } : node) : current);
    putGroups(current => current.some(group => group.selected) ? current.map(group => group.selected ? { ...group, selected: false } : group) : current);
    deselectSections();
    setFocusId(null); setViewId(null); setModelView(null); viewerMoved.current = true;
    rememberPage();
    if (!restoreView) return true;
    const remembered = pagePreference.current.viewports[target];
    const fallback = target === defaultPageId && !cloud && base.current.viewport;
    if (remembered || fallback) flow.setViewport(remembered || fallback);
    else if (!nodeRef.current.some(node => nodePage(node, pagesRef.current) === target)) flow.setViewport({ x: 0, y: 0, zoom: 1 });
    else { openingViewDone.current = false; viewerMoved.current = false; }
    return true;
  };
  // Run actions after React Flow has received the newly shown page.
  const afterPageShown = (switched, action) => {
    if (!switched) return action();
    requestAnimationFrame(() => requestAnimationFrame(action));
    setTimeout(action, 350);
  };
  const visiblePlacementBounds = () => {
    const bounds = canvasElement.current?.getBoundingClientRect();
    if (!bounds) return;
    const zoom = flow.getViewport().zoom, start = flow.screenToFlowPosition({ x: bounds.left + 30, y: bounds.top + 60 });
    return { ...start, width: Math.max(0, bounds.width - 60) / zoom, height: Math.max(0, bounds.height - 150) / zoom };
  };
  const creationGraph = (page = activePageRef.current) => {
    const graph = { ...currentGraph(), pages: pagesRef.current }, scoped = pageContent(graph, page);
    return { ...scoped, nodes: [...scoped.nodes, ...runPlaceholders(graph, runRef.current, page).nodes] };
  };
  const cardBox = node => {
    const size = measureView(viewCache.current)(node), caption = captionHeight(node);
    return { x: node.position.x, y: node.position.y - caption, width: size.width, height: size.height + caption };
  };
  // The board area visible inside the canvas, less the margins revealViewport keeps clear, in board coordinates.
  const visibleBoard = () => {
    const element = canvasElement.current;
    if (!element) return undefined;
    const { x, y, zoom } = flow.getViewport(), { width, height } = element.getBoundingClientRect();
    return width > 60 && height > 150 ? { x: Math.round((30 - x) / zoom), y: Math.round((60 - y) / zoom), width: Math.round((width - 60) / zoom), height: Math.round((height - 150) / zoom) } : undefined;
  };
  const revealCreated = (node, source) => {
    if (!alive.current || !canvasElement.current || nodePage(node, pagesRef.current) !== activePageRef.current) return;
    viewerMoved.current = true;
    const bounds = canvasElement.current.getBoundingClientRect(), tray = canvasElement.current.querySelector('.generation-tray')?.getBoundingClientRect(),
      target = revealViewport(cardBox(node), flow.getViewport(), bounds, source && cardBox(source), source && (tray ? { x: tray.x - bounds.x, y: tray.y - bounds.y, width: tray.width, height: tray.height }
        // A run's tray may render a frame after its placeholder: reserve its usual corner, or the folded pill's.
        : trayCollapsedFor(viewer) ? { x: bounds.width - 207, y: 24, width: 180, height: 34 } : { x: bounds.width - 367, y: 24, width: 340, height: 122 }));
    if (target) flow.setViewport(target, { duration: 220 });
  };
  const focusNode = (nodeId, control = 'text', preserveSelection = false, preserveZoom = false) => {
    const node = nodeRef.current.find(node => node.id === nodeId);
    if (!node || !alive.current) return;
    if (showPage(nodePage(node, pagesRef.current), { restoreView: false })) preserveSelection = false;
    const expand = node.data.collapsed || groupRef.current.some(group => group.collapsed && group.nodeIds.includes(nodeId));
    if (expand && !preserveSelection) checkpoint();
    putNodes(current => current.map(node => {
      const selected = node.id === nodeId || (preserveSelection && !!node.selected), opened = node.id === nodeId && node.data.collapsed;
      return opened ? { ...refolded(node, false), selected } : !!node.selected === selected ? node : { ...node, selected };
    }));
    putGroups(current => current.map(group => group.selected || (group.collapsed && group.nodeIds.includes(nodeId)) ? { ...group, selected: false, collapsed: group.nodeIds.includes(nodeId) ? false : group.collapsed } : group));
    if (!preserveSelection) deselectSections();
    if (expand) markDirty();
    setFocusControl(control); setFocusId(nodeId);
    clearTimeout(highlightTimer.current); setHighlight(control === 'text' ? null : `${nodeId}:${control}`);
    highlightTimer.current = setTimeout(() => setHighlight(null), 6000);
    requestAnimationFrame(() => {
      if (!alive.current || !canvasElement.current) return;
      if (preserveZoom) { revealCreated(nodeRef.current.find(node => node.id === nodeId) || node); return; }
      const bounds = canvasElement.current.getBoundingClientRect(), card = canvasElement.current.querySelector('.getting-started')?.getBoundingClientRect();
      const target = focusViewport(nodeRef.current.find(node => node.id === nodeId) || node, flow.getViewport(), { width: bounds.width, height: bounds.height, occlusion: card ? { x: card.left - bounds.left, y: card.top - bounds.top, width: card.width, height: card.height } : null });
      if (target) flow.setCenter(target.x, target.y, { zoom: target.zoom, duration: 180 });
    });
  };
  const trackOwnRun = (runId, run) => {
    effects.ownRun(runId); guide.report({ type: 'run-started', id: runId });
    const start = run && userGeneration.current.get(generationKey(run.nodeId, run.provider));
    if (start) { start.runId = runId; runsToReveal.current.add(runId); }
  };
  useEffect(() => {
    if (cloudSession) { cloudSession.onOwnRun = trackOwnRun; cloudSession.onAgentRun = nodeId => agentRunRef.current(nodeId); }
    return () => { if (cloudSession) cloudSession.onOwnRun = cloudSession.onAgentRun = null; };
  }, []);
  useEffect(() => { for (const run of runs) guide.report({ type: 'run-finished', run }); }, [runs, guide.state.ownRuns]);
  useEffect(() => { if (helperNeeded && codexReadiness.key === 'ready') guide.report({ type: 'helper' }); }, [codexReadiness.key]);
  useEffect(() => { pendingIntent.current = null; }, [cloudSession?.pairCancel, helperSession?.pairCancel]);
  useEffect(() => {
    alive.current = true;
    const cancelIntent = () => { pendingIntent.current = null; };
    window.addEventListener('pagehide', cancelIntent);
    return () => { alive.current = false; cancelIntent(); clearTimeout(highlightTimer.current); clearTimeout(nodeCommit.current); window.removeEventListener('pagehide', cancelIntent); };
  }, []);
  useEffect(() => {
    if (!helperNeeded || (!cloudSession?.paired && !helperSession?.paired)) return;
    let active = true;
    const refresh = async () => {
      if (document.hidden) return;
      try { const value = await api('/api/status', { method: 'POST', helper: cloud }); if (active) { setStatus(value); setHelperOffline(false); } }
      catch { if (active) setHelperOffline(true); }
    };
    refresh(); const timer = setInterval(refresh, 5000);
    return () => { active = false; clearInterval(timer); };
  }, [cloudSession?.paired, helperSession?.paired]);
  useEffect(() => {
    if (pairing || codexReadiness.key !== 'ready' || !pendingIntent.current) return;
    const intent = pendingIntent.current; pendingIntent.current = null;
    if (intentUnchanged(intent, withGenerator(currentGraph(), intent.nodeId, intent.generator), boardId)) runAction.current(intent.nodeId, intent, undefined, intent.generator);
    else { focusNode(intent.nodeId); inform(t('Prompt changed — review and click Generate'), 'prompt_changed'); }
  }, [codexReadiness.key, pairing]);
  useEffect(() => {
    if (!login || !helperNeeded) return;
    let active = true;
    const timer = setInterval(async () => {
      try { const value = await api('/api/status', { method: 'POST', helper: cloud }); if (active) { setStatus(value); setHelperOffline(false); if (value.signedIn) setLogin(null); } } catch {}
    }, 1500);
    return () => { active = false; clearInterval(timer); };
  }, [login]);
  const syncCloud = feedback => {
    if (applyingCloud.current || cloudSession.closed) return;
    applyingCloud.current = true;
    clearTimeout(saveTimer.current); saveTimer.current = null;
    try {
      if (dirty.current) cloudSession.apply({ nodes: nodeRef.current, edges: edgeRef.current, groups: groupRef.current, sections: sectionRef.current, runs: cloudBase.current.runs, pages: storedPages(pagesRef.current, cloudBase.current.pages) }, cloudBase.current);
      const graph = cloudSession.read({ nodes: nodeRef.current, edges: edgeRef.current, groups: groupRef.current, sections: sectionRef.current });
      observeSpawns(graph, graph.runs, feedback?.live ?? (feedbackSeeded.current && cloudSession.feedbackLive));
      if (!feedbackSeeded.current || feedback) effects.observeGraph(graph, feedback || {});
      feedbackSeeded.current = true;
      cloudBase.current = graph; dirty.current = false;
      // Lists the reader returned unchanged are the editor's own arrays; skipping them avoids a board-wide re-render.
      const pages = boardPages(graph);
      if (JSON.stringify(pages) !== JSON.stringify(pagesRef.current)) putPages(pages);
      if (graph.nodes !== nodeRef.current) putNodes(graph.nodes);
      if (graph.edges !== edgeRef.current) putEdges(graph.edges);
      if (graph.groups !== groupRef.current) putGroups(graph.groups);
      // A board without sections reads none; an empty local list already shows that.
      const sharedSections = graph.sections || noSections;
      if (sharedSections !== sectionRef.current && (sharedSections.length || sectionRef.current.length)) putSections(sharedSections);
      const archived = cloudSession.archive.runs;
      if (graph.runs !== cloudRuns.current.source || archived !== cloudRuns.current.archived) {
        const known = cloudRuns.current.shown, all = withArchived(graph.runs, archived);
        Object.assign(cloudRuns.current, { source: graph.runs, archived, count: all.length });
        setRuns(all.map(run => { if (!known.has(run)) known.set(run, { ...run, createdAt: run.createdAt || run.startedAt, outputIds: run.outputIds || [] }); return known.get(run); }));
      }
      setRunsComing(cloudSession.archive.missing(cloudRuns.current.count, graph.runs.length));
    } finally { applyingCloud.current = false; }
  };
  const markDirty = (drag = false) => {
    if (cloudSession) {
      // A viewer's change is undone at once: nothing is written, and reading the board back restores it.
      if (readOnlyRef.current) {
        syncCloud();
        if (Date.now() - viewOnlyNoticed.current > 8000) { viewOnlyNoticed.current = Date.now(); notify(t('You can only view this board. Ask its owner for edit access.')); }
        return;
      }
      dirty.current = true;
      if (!cloudSession.provider.wsconnected || !cloudSession.provider.synced) cloudOfflineEdits.current = true;
      if (!drag) syncCloud();
      else if (!saveTimer.current) saveTimer.current = setTimeout(() => { saveTimer.current = null; syncCloud(); }, 80);
      return;
    }
    dirty.current = true; version.current++; setSaved('Saving…');
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => saveFn.current().catch(error => { setSaved('Save failed'); notify(error.message); }), 500);
  };
  const checkpoint = () => {
    if (cloudSession) { syncCloud(); cloudSession.undo.stopCapturing(); return null; }
    const signature = historySignature(boardContent());
    if (signature !== lastHistory.current) { const snapshot = snapshotNow(); history.current.push(snapshot); history.current = history.current.slice(-50); lastHistory.current = signature; future.current = []; return snapshot; }
    return null;
  };
  const snapshotNow = () => captureHistory(boardContent(), { remoteGroupVersion: remoteGroups.current.version, remoteCaptionVersion: remoteCaptions.current.version, activeRunIds: runs.filter(busy).map(run => run.id) });
  const cancelCaption = (nodeId, caption, checkpointSnapshot) => {
    if (mcpLocked.current) return;
    putNodes(current => current.map(node => {
      if (node.id !== nodeId) return node;
      const data = { ...node.data }; if (caption === undefined) delete data.caption; else data.caption = caption;
      return { ...node, data };
    }));
    markDirty();
    if (!checkpointSnapshot || history.current.at(-1) !== checkpointSnapshot) return caption;
    const snapshot = JSON.parse(checkpointSnapshot);
    if (historySignature(boardContent()) !== snapshotSignature(snapshot)) return caption;
    history.current.pop();
    const previous = history.current.at(-1) && JSON.parse(history.current.at(-1));
    lastHistory.current = previous ? snapshotSignature(previous) : '';
    return caption;
  };
  const mergeRemote = remote => {
    if (remote.revision <= base.current.revision) return;
    const knownNodes = new Set(base.current.nodes.map(n => n.id)), knownEdges = new Set(base.current.edges.map(e => e.id));
    const localIds = new Set(nodeRef.current.map(n => n.id));
    const newNodes = remote.nodes.filter(n => !knownNodes.has(n.id) && !localIds.has(n.id));
    const allIds = new Set([...localIds, ...newNodes.map(n => n.id)]);
    const localEdgeIds = new Set(edgeRef.current.map(e => e.id));
    const newEdges = remote.edges.filter(e => !knownEdges.has(e.id) && !localEdgeIds.has(e.id) && allIds.has(e.source) && allIds.has(e.target));
    const mergedNodes = mergeRemoteImageCaptions(nodeRef.current, remote.nodes, base.current.nodes);
    for (let i = 0; i < mergedNodes.length; i++) {
      const before = nodeRef.current[i], after = mergedNodes[i];
      if (after !== before && after.data.runId && !before.data.caption && after.data.caption) {
        remoteCaptions.current.added.set(after.id, { version: ++remoteCaptions.current.version, before: before.data.caption, after: after.data.caption });
      }
    }
    putPages(mergePages(pagesRef.current, boardPages(remote), boardPages(base.current)));
    putNodes([...mergedNodes, ...newNodes]); putEdges([...edgeRef.current, ...newEdges]);
    const mergedGroups = mergeAddedGroups(groupRef.current, remote.groups || [], base.current.groups || [], nodeRef.current);
    for (const group of mergedGroups) if (!groupRef.current.some(item => item.id === group.id)) remoteGroups.current.added.set(group.id, ++remoteGroups.current.version);
    putGroups(mergedGroups);
    putSections(mergeSections(sectionRef.current, remote.sections || [], base.current.sections || []));
    base.current = remote;
    const newImages = newNodes.filter(node => node.type === 'image').length;
    if (newImages) inform(plural(newImages, '{count} new image added to your canvas', '{count} new images added to your canvas'));
    else if (newNodes.some(node => node.data.runId)) inform(t('New description added to your canvas'));
  };
  const saveNow = async () => {
    if (cloudSession) { syncCloud(); if (cloudOfflineEdits.current && !cloudSession.provider.synced) throw new Error(t('Reconnect before leaving this board so your offline edits can sync.')); return; }
    clearTimeout(saveTimer.current);
    if (saving.current) { await saving.current; if (dirty.current) return saveNow(); return; }
    if (!dirty.current) return;
    const save = async () => {
      for (let attempt = 0; attempt < 8 && dirty.current; attempt++) {
        const editVersion = version.current;
        const payload = { revision: base.current.revision, nodes: cleanNodes(nodeRef.current), edges: cleanEdges(edgeRef.current), groups: cleanGroups(groupRef.current), sections: cleanSections(sectionRef.current), pages: storedPages(pagesRef.current, base.current.pages), viewport: viewport.current };
        try {
          const options = jsonOptions('PUT', payload);
          if (editorId.current) options.headers['X-Concept-Graph-UI-Session'] = editorId.current;
          if (mcpBarrier.current) options.headers['X-Concept-Graph-Barrier'] = mcpBarrier.current;
          if (mcpUiRequest.current) options.headers['X-Concept-Graph-UI-Request'] = mcpUiRequest.current;
          const result = await api(boardPath + '/graph', options);
          if (result.revision >= base.current.revision) base.current = { ...payload, revision: result.revision };
          if (editVersion === version.current) dirty.current = false;
          setSaved(dirty.current ? 'Saving…' : 'All changes saved');
        } catch (error) {
          if (error.status !== 409) throw error;
          mergeRemote(error.value.graph);
        }
      }
      if (dirty.current) throw new Error(t('Canvas is changing too quickly to save. Try again in a moment.'));
    };
    saving.current = save();
    try { await saving.current; } finally { saving.current = null; }
  };
  saveFn.current = saveNow;

  useEffect(() => {
    if (cloudSession) return;
    const prepare = async () => {
      if (mcpLocked.current) throw new Error('Wait for the agent update or connection recovery before quitting.');
      if (uploads.current || switchingRef.current || quitState.current.starting || quitState.current.transfer || quitState.current.templateBusy) throw new Error('Wait for the current transfer to finish before quitting.');
      if (quitState.current.templateForm) throw new Error('Save or cancel the custom node before quitting.');
      finishBoardEdit(); await saveFn.current();
      await waitForPreferences();
      const { activeRuns } = await api('/api/desktop/status');
      if (typeof activeRuns !== 'boolean') throw new Error('Could not check the generation queue before quitting.');
      return { activeRuns };
    };
    window.conceptGraphPrepareToQuit = prepare;
    return () => { if (window.conceptGraphPrepareToQuit === prepare) delete window.conceptGraphPrepareToQuit; };
  }, []);

  useEffect(() => {
    if (cloudSession) {
      cloudSession.flush = syncCloud;
      cloudSession.follow = (peerId, called) => latest.current.followPeer(peerId, called);
      cloudSession.goToNode = nodeId => latest.current.chatNode(nodeId);
      cloudSession.returnTo = previous => latest.current.returnTo(previous);
      cloudSession.leave = callback => {
        if (uploads.current || quitState.current.starting) { notify(t('Wait for the current transfer to finish before leaving this board.')); return; }
        pendingIntent.current = null;
        saveNow().then(callback).catch(error => notify(error.message));
      };
      const unsubscribe = cloudSession.subscribe(syncCloud);
      const sync = value => { if (value) { cloudOfflineEdits.current = false; setLoaded(true); syncCloud({ live: false }); } };
      const hide = () => syncCloud();
      cloudSession.provider.on('sync', sync); window.addEventListener('pagehide', hide);
      syncCloud(); setLoaded(!!cloudSession.loaded || cloudSession.provider.synced);
      return () => { syncCloud(); unsubscribe(); cloudSession.provider.off('sync', sync); window.removeEventListener('pagehide', hide); clearTimeout(saveTimer.current); clearTimeout(toastTimer.current); };
    }
    let events, disposed = false, syncing = false, retryTimer, recoveryTimer, screenshotTimer, screenshotId, pageHiding = false, resumeId;
    const editorKey = `concept-graph-editor:${boardId}`;
    if (mcpEnabled) {
      try {
        const saved = JSON.parse(sessionStorage.getItem(editorKey) || 'null');
        if (saved?.closed === true && typeof saved.id === 'string') {
          resumeId = saved.id;
          sessionStorage.setItem(editorKey, JSON.stringify({ id: resumeId, closed: false }));
        }
      } catch {}
    }
    const pagehide = () => {
      pageHiding = true;
      const id = editorId.current || resumeId;
      try {
        const saved = JSON.parse(sessionStorage.getItem(editorKey) || 'null');
        if (id && saved?.id === id) sessionStorage.setItem(editorKey, JSON.stringify({ id, closed: true }));
      } catch {}
      if (editorId.current && !dirty.current && !saving.current && !mcpLocked.current) {
        request(`/api/desktop/editors/${editorId.current}/close`, { ...jsonOptions('POST', {}), keepalive: true }).catch(() => {});
      }
    };
    if (mcpEnabled) window.addEventListener('pagehide', pagehide);
    const editorPath = suffix => `/api/desktop/editors/${editorId.current}/${suffix}`;
    const lock = () => {
      if (document.activeElement instanceof HTMLElement) flushSync(() => document.activeElement.blur());
      mcpLocked.current = true;
      document.querySelector('.app-shell')?.setAttribute('inert', '');
      setMcpBusy(true);
    };
    const unlock = () => {
      mcpLocked.current = false; mcpBarrier.current = null; mcpUiRequest.current = null;
      document.querySelector('.app-shell')?.removeAttribute('inert');
      setMcpBusy(false);
    };
    const replaceGraph = async graph => {
      effects.observeGraph(graph);
      observeSpawns(graph, graph.runs);
      base.current = graph;
      flushSync(() => { putPages(boardPages(graph)); putNodes(graph.nodes); putEdges(graph.edges); putGroups(graph.groups || []); putSections(graph.sections || noSections); setRuns(graph.runs); setSaved('All changes saved'); });
      if (openingViewDone.current) { viewport.current = graph.viewport; await flow.setViewport(graph.viewport); }
    };
    const acknowledge = value => api(editorPath('ack'), jsonOptions('POST', value));
    const synchronize = async () => {
      if (disposed || syncing || !editorId.current) return;
      syncing = true; lock();
      try {
        if (dirty.current) await saveFn.current();
        const { board: { graph }, status: nextStatus } = await api(boardPath);
        if (disposed) return;
        await replaceGraph(graph); setStatus(nextStatus);
        await api(editorPath('ready'), jsonOptions('POST', { revision: graph.revision }));
        if (disposed) return;
        editorReady.current = true; feedbackLive = true;
        flushSync(() => { setLoaded(true); unlock(); });
        await editorReadyCallback(editorId.current).catch(() => {});
      } catch {
        if (!disposed) { setSaved('Synchronizing…'); retryTimer = setTimeout(synchronize, 700); }
      } finally { syncing = false; }
    };
    let feedbackLive = false;
    const connect = () => {
      const suffix = editorId.current ? `?editor=${encodeURIComponent(editorId.current)}` : '';
      events = new EventSource(tokenUrl(boardPath + '/events' + suffix));
      events.addEventListener('open', () => { feedbackLive = false; });
      events.addEventListener('error', () => { feedbackLive = false; effects.forgetPending(); });
      events.addEventListener('boards', event => updateBoards(JSON.parse(event.data).boards));
      events.addEventListener('status', event => setStatus(JSON.parse(event.data)));
      events.addEventListener('limits-changed', () => setLimitsVersion(version => version + 1));
      events.addEventListener('login', event => {
        const result = JSON.parse(event.data); setLogin(null);
        if (result.success) inform(t('Signed in to ChatGPT.'), 'chatgpt_signed_in');
        else if (result.reason !== 'cancelled') notify(t('Sign-in did not complete. Try again.'));
      });
      events.addEventListener('graph', event => {
        if (mcpEnabled && !editorReady.current) { synchronize(); return; }
        const graph = JSON.parse(event.data); effects.observeGraph(graph, { live: feedbackLive }); observeSpawns(graph, graph.runs, feedbackLive); feedbackLive = true; mergeRemote(graph); setRuns(graph.runs);
      });
      events.addEventListener('run', event => {
        const run = JSON.parse(event.data);
        effects.observeRun(run, feedbackLive);
        observeSpawns({ ...currentGraph(), pages: pagesRef.current }, [run], feedbackLive);
        setRuns(current => { const old = current.find(r => r.id === run.id); return old ? current.map(r => r.id === run.id ? { ...r, ...run } : r) : [...current, run]; });
        if (['completed', 'cancelled', 'error'].includes(run.status) && run.captionMissing > 0) inform(t('Some images have generic names. Click a name to edit it.'), 'generic_names');
      });
      events.addEventListener('templates', refreshTemplates);
      events.addEventListener('mcp-prepare', async event => {
        const { id } = JSON.parse(event.data);
        if (!editorReady.current || mcpLocked.current || moving.current || stroke.current || connecting.current || modalOpen.current || uploads.current || switchingRef.current || quitState.current.starting || quitState.current.transfer || quitState.current.templateBusy) {
          await acknowledge({ id, phase: 'prepared', message: 'Finish the current operation before the agent edits this board.' }).catch(() => {}); return;
        }
        mcpBarrier.current = id; lock();
        try {
          await saveFn.current();
          await acknowledge({ id, phase: 'prepared', revision: base.current.revision });
        } catch (error) {
          await acknowledge({ id, phase: 'prepared', message: error.message || 'Could not save the board.' }).catch(() => {});
        }
      });
      events.addEventListener('mcp-commit', async event => {
        const { id, graph } = JSON.parse(event.data);
        if (mcpBarrier.current !== id || !mcpLocked.current) return;
        recoveryTimer = setTimeout(() => {
          if (disposed || mcpBarrier.current !== id) return;
          editorReady.current = false; events?.close(); connect();
        }, 9000);
        try { checkpoint(); await replaceGraph(graph); await acknowledge({ id, phase: 'applied', revision: graph.revision }); } catch {}
      });
      events.addEventListener('mcp-ui-request', async event => {
        const value = JSON.parse(event.data), id = value.id;
        const send = result => api('/api/desktop/ui-results', jsonOptions('POST', { editorId: editorId.current, id, ...result }));
        if (value.action === 'screenshot') {
          if (mcpLocked.current || !editorReady.current || screenshotId) { await send({ error: 'The editor is busy.' }).catch(() => {}); return; }
          screenshotId = id;
          screenshotTimer = setTimeout(() => { screenshotId = null; document.documentElement.classList.remove('mcp-screenshot'); send({ error: 'Screenshot timed out.' }).catch(() => {}); }, 26000);
          try {
            // Native MCP screenshots also omit ephemeral canvas slots, without restarting their videos.
            document.documentElement.classList.add('mcp-screenshot');
            await new Promise(resolve => requestAnimationFrame(resolve));
            if (screenshotId !== id) return;
            const message = { type: 'mcp-screenshot', id };
            if (window.webkit?.messageHandlers?.conceptGraph) window.webkit.messageHandlers.conceptGraph.postMessage(message);
            else if (window.chrome?.webview) window.chrome.webview.postMessage(message);
            else throw new Error('Native screenshot is unavailable.');
          } catch (error) { clearTimeout(screenshotTimer); screenshotId = null; document.documentElement.classList.remove('mcp-screenshot'); await send({ error: error.message }).catch(() => {}); }
          return;
        }
        if (value.action === 'select_board') {
          if (!editorReady.current || mcpLocked.current || moving.current || stroke.current || connecting.current || modalOpen.current || uploads.current || switchingRef.current || quitState.current.starting || quitState.current.transfer || quitState.current.templateBusy) {
            await send({ error: 'Finish the current operation before switching boards.' }).catch(() => {}); return;
          }
          mcpUiRequest.current = id; lock();
          try {
            await saveFn.current(); await waitForPreferences();
            const workspace = await api('/api/workspace');
            if (!workspace.boards.some(board => board.id === value.boardId)) throw new Error('Board not found.');
            updateBoards(workspace.boards);
            selectBoard(value.boardId, id);
          } catch (error) { unlock(); await send({ error: error.message || 'Could not switch boards.' }).catch(() => {}); }
          return;
        }
        if (value.action === 'undo' || value.action === 'redo') {
          if (!editorReady.current || mcpLocked.current || moving.current || stroke.current || connecting.current || modalOpen.current || uploads.current || switchingRef.current || quitState.current.starting || quitState.current.transfer || quitState.current.templateBusy) {
            await send({ error: 'Finish the current operation before changing history.' }).catch(() => {}); return;
          }
          const redo = value.action === 'redo';
          finishBoardEdit();
          if (!(redo ? future.current : history.current).length) { await send({ changed: false, saved: true }).catch(() => {}); return; }
          mcpUiRequest.current = id; lock(); let changed = false;
          try { undo(redo); changed = true; await saveFn.current(); await send({ changed: true, saved: true }); }
          catch (error) {
            if (changed) await send({ changed: true, saved: false, warning: 'The change is visible but could not be saved. Do not repeat it.' }).catch(() => {});
            else await send({ error: error.message || 'Could not change history.' }).catch(() => {});
          } finally { unlock(); }
        }
      });
      const release = event => { const { id } = JSON.parse(event.data); if (mcpBarrier.current === id) { clearTimeout(recoveryTimer); unlock(); } };
      events.addEventListener('mcp-release', release);
      events.addEventListener('mcp-abort', release);
      events.onerror = () => { setStatus(current => ({ ...current, connected: false })); if (mcpEnabled) { editorReady.current = false; lock(); } };
    };
    if (helperSession) helperSession.reconnect = () => { events?.close(); connect(); saveFn.current().catch(error => notify(error.message)); };
    window.conceptGraphScreenshotResult = value => {
      if (!value || value.id !== screenshotId) return;
      const id = screenshotId; screenshotId = null; clearTimeout(screenshotTimer); document.documentElement.classList.remove('mcp-screenshot');
      api('/api/desktop/ui-results', jsonOptions('POST', { editorId: editorId.current, id, ...(value.error ? { error: String(value.error).slice(0, 500) } : { mimeType: value.mimeType, data: value.data }) })).catch(() => {});
    };
    (async () => {
      if (mcpEnabled) {
        let id;
        for (let attempt = 0; attempt < 40 && !disposed; attempt++) {
          try { ({ editorId: id } = await api('/api/desktop/editors', jsonOptions('POST', { boardId, ...(resumeId ? { previousEditorId: resumeId } : {}) }))); break; }
          catch (error) {
            if (error.status !== 423 || attempt === 39) throw error;
            await new Promise(resolve => setTimeout(resolve, 500));
          }
        }
        if (!id) return;
        editorId.current = id;
        try { sessionStorage.setItem(editorKey, JSON.stringify({ id, closed: false })); } catch {}
        if (disposed) { await request(editorPath('close'), { ...jsonOptions('POST', {}), keepalive: true }); return; }
        connect(); return;
      }
      const { board: { graph }, status: nextStatus } = await api(boardPath);
      if (disposed) return;
      effects.observeGraph(graph);
      observeSpawns(graph, graph.runs);
      base.current = graph; putPages(boardPages(graph)); putNodes(graph.nodes); putEdges(graph.edges); putGroups(graph.groups || []); putSections(graph.sections || noSections); setRuns(graph.runs); setStatus(nextStatus);
      setLoaded(true); setSaved('All changes saved'); connect();
    })().catch(error => { if (!disposed) { setSaved('Could not load'); notify(error.message); } });
    return () => {
      disposed = true; events?.close(); clearTimeout(retryTimer); clearTimeout(recoveryTimer); clearTimeout(screenshotTimer); clearTimeout(saveTimer.current); clearTimeout(toastTimer.current); document.documentElement.classList.remove('mcp-screenshot');
      if (helperSession) helperSession.reconnect = null;
      if (mcpEnabled) window.removeEventListener('pagehide', pagehide);
      if (!pageHiding) {
        try { const saved = JSON.parse(sessionStorage.getItem(editorKey) || 'null'); if (saved?.id === editorId.current) sessionStorage.removeItem(editorKey); } catch {}
      }
      delete window.conceptGraphScreenshotResult;
      if (editorId.current) request(editorPath('close'), { ...jsonOptions('POST', {}), keepalive: true }).catch(() => {});
    };
  }, []);

  // A new cloud prompt or describe node starts on the generator that works for this person (src/generator.mjs).
  const startOn = data => {
    const kind = cloud && generatorKind(data), generator = kind && startingGenerator({ describe: kind === 'describe', last: readLastGenerators()[kind], codexReady: readinessRef.current.key === 'ready', known: !!cloudSession.nano, nano: nanoRef.current, gpt: gptRef.current });
    return generator ? { generator } : {};
  };
  const addText = (position, text = '', template = null, extra = {}, via = analyticsVia('toolbar'), centred = false) => {
    if (template) { templateUsed(); if (cloud) track('template_applied', { source: via === 'drop' ? 'sidebar_drag' : 'sidebar_click' }); }
    checkpoint();
    const node = placeOnPage({ id: id(), type: 'text', z: nextLayer(nodeRef.current), position: position || flow.screenToFlowPosition({ x: innerWidth * .52, y: innerHeight * .36 }), data: { text, createdAt: new Date().toISOString(), ...startOn(extra), ...(extra.task === poseTask ? { outputMaps:['pose'], poseHands:true } : {}), ...(extra.task === controlnetTask ? { controlCombine:true, controlMap:true } : {}), ...(template ? { labelOutputs: !!template.labelOutputs, template: templateSnapshot(template) } : {}), ...extra } });
    // Room for the card as it will draw, Inputs row included: a prompt made from an image gets its connection next.
    const height = cardSize(node).height;
    node.position = centred ? { x: position.x - 155, y: position.y - height / 2 } : freeSpot(creationGraph(), node.position, visiblePlacementBounds(), { width: 310, height });
    if (cloud) track('node_created', { nodeType: node.type, via });
    effects.createNodes([node.id]);
    putNodes(current => [...current.map(deselected), { ...node, selected: true }]); markDirty();
    // The first-run hint follows this person's first image prompt (not a describe, upscale or 3D node) until they generate.
    if (!firstPrompt.current && !node.data.task && !guide.state.ownRuns.length) firstPrompt.current = node.id;
    focusNode(node.id, 'text', false, true); guide.report({ type: 'prompt' });
    return node;
  };
  // From a folded slideshow a new prompt goes beside the card, not beside the hidden image.
  const promptSpot = sourceId => {
    const graph = pageGraph(), folded = graph.groups.find(group => group.collapsed && group.slideshow && group.nodeIds.includes(sourceId)), box = folded && frameBox(folded, graph.nodes);
    return box ? { x: box.x + box.width + 90, y: box.y } : freePromptPosition(graph, sourceId, visiblePlacementBounds());
  };
  // A describe node fed by the given images; from the sidebar, by the selected ones.
  const addDescribe = (sourceIds = pageGraph().nodes.filter(node => node.selected && node.type === 'image').map(node => node.id)) => {
    if (mcpLocked.current || !loaded || switchingRef.current) return;
    try {
      const sources = sourceIds.slice(0, 10), node = addText(sources.length ? promptSpot(sources[0]) : undefined, '', null, { task: describeTask });
      if (!sources.length) return;
      const added = sources.map(source => ({ id: id(), source, target: node.id })); effects.createEdges(added.map(edge => edge.id), added.map(edge => edge.target));
      putNodes(current => nameImageConnections(current, edgeRef.current, added));
      putEdges(current => [...current, ...added]); if (cloud) track('connections_made', { count: added.length }); markDirty();
    } catch (error) { notify(error.message); }
  };
  // An upscale node fed by the given images, or by the selected ones; Topaz at ×2 to begin with, or Nano Banana at 2K while
  // the site's fal.ai upscalers are off.
  const upscaleData = () => ({ task: upscaleTask, upscaler: nanoRef.current.fal ? upscalers.topaz : upscalers.nanoBanana, scale: 2 });
  const addUpscale = (sourceIds = pageGraph().nodes.filter(node => node.selected && node.type === 'image').map(node => node.id)) => {
    if (mcpLocked.current || !loaded || switchingRef.current) return;
    try {
      const sources = sourceIds.slice(0, maxUpscaleImages), node = addText(sources.length ? promptSpot(sources[0]) : undefined, '', null, upscaleData());
      if (!sources.length) return;
      const added = sources.map(source => ({ id: id(), source, target: node.id })); effects.createEdges(added.map(edge => edge.id), added.map(edge => edge.target));
      putNodes(current => nameImageConnections(current, edgeRef.current, added));
      putEdges(current => [...current, ...added]); if (cloud) track('connections_made', { count: added.length }); markDirty();
    } catch (error) { notify(error.message); }
  };
  const addModel3d = (sourceIds = pageGraph().nodes.filter(node => node.selected && node.type === 'image').map(node => node.id)) => {
    if (!cloud || mcpLocked.current || !loaded || switchingRef.current) return;
    try {
      const sources = sourceIds.slice(0, maxModel3dImages), node = addText(sources.length ? promptSpot(sources[0]) : undefined, '', null, { task: model3dTask, ...rememberedModel3d() });
      if (!sources.length) return;
      const added = sources.map(source => ({ id: id(), source, target: node.id })); effects.createEdges(added.map(edge => edge.id), added.map(edge => edge.target));
      putNodes(current => nameImageConnections(current, edgeRef.current, added)); putEdges(current => [...current, ...added]); markDirty();
    } catch (error) { notify(error.message); }
  };
  // A Split grid node fed by the given images, or by the selected ones; it starts with the grid this person chose last.
  const splitData = () => { const { rows, columns, trim } = rememberedSplit(); return { task: splitTask, splitRows: rows, splitColumns: columns, ...(trim ? {} : { splitTrim: false }) }; };
  const addSplit = (sourceIds = pageGraph().nodes.filter(node => node.selected && node.type === 'image').map(node => node.id)) => {
    if (mcpLocked.current || readOnlyRef.current || !loaded || switchingRef.current) return;
    try {
      const sources = sourceIds.slice(0, maxSplitImages), node = addText(sources.length ? promptSpot(sources[0]) : undefined, '', null, splitData());
      if (!sources.length) return;
      const added = sources.map(source => ({ id: id(), source, target: node.id })); effects.createEdges(added.map(edge => edge.id), added.map(edge => edge.target));
      putNodes(current => nameImageConnections(current, edgeRef.current, added)); putEdges(current => [...current, ...added]); if (cloud) track('connections_made', { count: added.length }); markDirty();
    } catch (error) { notify(error.message); }
  };
  // Use the given images, or the selected ones, for these per-image tasks.
  const addImageTask = (task, sourceIds = pageGraph().nodes.filter(node => node.selected && node.type === 'image').map(node => node.id)) => {
    if (!cloud || mcpLocked.current || readOnlyRef.current || !loaded || switchingRef.current) return;
    try {
      const sources = sourceIds.slice(0, task === layersTask ? maxLayersImages : task === vectorizeTask ? maxVectorizeImages : maxExtractImages);
      const node = addText(sources.length ? promptSpot(sources[0]) : undefined, '', null, { task });
      if (!sources.length) return;
      const added = sources.map(source => ({ id: id(), source, target: node.id })); effects.createEdges(added.map(edge => edge.id), added.map(edge => edge.target));
      putNodes(current => nameImageConnections(current, edgeRef.current, added)); putEdges(current => [...current, ...added]); track('connections_made', { count: added.length }); markDirty();
    } catch (error) { notify(error.message); }
  };
  // Selected images and videos connect left to right (then top to bottom), so the leftmost image becomes the start frame and
  // the next the end frame; videos join as references.
  const addVideo = (sourceIds = pageGraph().nodes.filter(node => node.selected && ['image', 'video'].includes(node.type)).sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y).map(node => node.id), model = 'minimax') => {
    if (!cloud || mcpLocked.current || readOnlyRef.current || !loaded || switchingRef.current) return;
    const sources = sourceIds.slice(0, 30), node = addText(sources.length ? promptSpot(sources[0]) : undefined, '', null, { task: videoTask, videoModel: model });
    const added = sources.map(source => ({ id: id(), source, target: node.id }));
    putNodes(current => nameImageConnections(current, edgeRef.current, added)); putEdges(current => [...current, ...added]);
    effects.createEdges(added.map(edge => edge.id), added.map(edge => edge.target)); markDirty();
  };
  const promptFrom = sourceId => {
    if (mcpLocked.current || !loaded || switchingRef.current) return;
    const source = nodeRef.current.find(node => node.id === sourceId);
    if (!['text', 'image'].includes(source?.type)) return;
    try {
      const node = addText(promptSpot(sourceId), '', null, inheritedGeneration(source, runRef.current), 'prompt-from-this');
      const edge = { id: id(), source: sourceId, target: node.id }; effects.createEdges([edge.id], [edge.target]);
      putNodes(current => nameImageConnections(current, edgeRef.current, [edge]));
      putEdges(current => [...current, edge]); if (cloud) track('connections_made', { count: 1 }); markDirty();
      guide.report({ type: 'variation' });
    } catch (error) { notify(error.message); }
  };
  const switchTemplate = (nodeId, templateId) => {
    if (mcpLocked.current) return;
    const node = nodeRef.current.find(item => item.id === nodeId);
    const template = templateId ? templates.find(item => item.id === templateId) : null;
    if (!node || node.type !== 'text') return;
    if (templateId && !template) { notify(t('Custom node no longer exists.')); return; }
    if (!template && !node.data.template) return;
    if (template) { templateUsed(); if (cloud) track('template_applied', { source: 'node_type' }); }
    checkpoint();
    putNodes(current => current.map(item => item.id === nodeId ? switchNodeTemplate(item, template) : item));
    markDirty();
  };
  const saveTemplateFromNode = (nodeId, source = 'context_menu') => {
    if (mcpLocked.current || readOnlyRef.current) return;
    setTemplateTip(null); setTemplateInvitation(false);
    try { setTemplateForm({ template: null, source, initial: templateFromNode(nodeRef.current.find(node => node.id === nodeId), nodeRef.current, edgeRef.current) }); }
    catch (error) { notify(error.message); }
  };
  const saveTemplate = async value => {
    const existing = templateForm?.template;
    const template = cloudSession ? cloudSession.templates.save(value, existing) : (await api(existing ? `/api/templates/${existing.id}` : '/api/templates', jsonOptions(existing ? 'PUT' : 'POST', existing ? { ...value, expected: existing } : value))).template;
    setTemplates(current => existing ? current.map(item => item.id === template.id ? template : item) : [...current.filter(item => item.id !== template.id), template]);
    templateUsed();
    if (cloud && !existing) track('template_created', { source: templateForm.source || 'sidebar' });
    setTemplateForm(null);
  };
  const deleteTemplate = async () => {
    const existing = templateForm?.template;
    if (!existing) return;
    if (cloudSession) cloudSession.templates.remove(existing);
    else await api(`/api/templates/${existing.id}`, jsonOptions('DELETE', { expected: existing }));
    setTemplates(current => current.filter(item => item.id !== existing.id));
    setTemplateForm(null);
  };
  // Sidebar items can be dragged onto the board as well as clicked; what is dropped lands under the pointer.
  const toolDrag = value => ({ draggable: true, onDragStart: event => { event.dataTransfer.setData(toolType, JSON.stringify(value)); event.dataTransfer.effectAllowed = 'copy'; dragGhost(event, value.kind); } });
  // A sticky or shape dragged from the board toolbar looks like what it will drop, at the board's zoom.
  const dragGhost = (event, kind) => {
    const box = kind === 'sticky' ? { width: 200, height: 200, color: stickyColor } : kind === 'shape' ? { ...shapeDefault, color: shape.color } : null;
    if (!box || !event.dataTransfer.setDragImage) return;
    const zoom = flow.getZoom(), width = Math.round(Math.min(320, Math.max(28, box.width * zoom))), height = Math.round(width * box.height / box.width);
    const ghost = Object.assign(document.createElement('div'), { className: `drag-ghost ${kind === 'shape' ? `shape-${shape.kind}` : 'sticky'}` });
    Object.assign(ghost.style, { width: `${width}px`, height: `${height}px`, background: box.color });
    document.body.append(ghost); event.dataTransfer.setDragImage(ghost, width / 2, height / 2);
    setTimeout(() => ghost.remove());
  };
  const dropTool = (raw, point, target) => {
    let value;
    try { value = JSON.parse(raw); } catch { return; }
    const at = { x: point.x - 155, y: point.y - 40 };
    // Board toolbar items land only on the board itself, centred under the pointer (text starts there).
    if (['sticky', 'shape', 'textbox'].includes(value?.kind)) {
      if (!target?.closest?.('.react-flow')) return;
      finishBoardEdit();
      if (value.kind === 'sticky') addAnnotation({ type: 'sticky', position: { x: point.x - 100, y: point.y - 100 }, data: { text: '', color: stickyColor } });
      else if (value.kind === 'shape') addAnnotation({ type: 'shape', position: { x: point.x - shapeDefault.width / 2, y: point.y - shapeDefault.height / 2 }, data: { shape: shape.kind, ...shapeDefault, color: shape.color, text: '' } });
      else addTextbox(point);
      chooseTool('select');
    } else if (value?.kind === 'text') addText(at);
    else if (value?.kind === 'describe') addText(at, '', null, { task: describeTask });
    else if (value?.kind === 'video' && cloud) addText(at, '', null, { task: videoTask, videoModel: Object.hasOwn(videoModels, value.model) ? value.model : 'minimax' });
    else if (value?.kind === 'model3d' && cloud) addText(at, '', null, { task: model3dTask, ...rememberedModel3d() });
    else if (value?.kind === 'retopo' && cloud) addText(at, '', null, { task: retopoTask, ...rememberedRetopo() });
    else if (value?.kind === 'mocap' && cloud) addText(at, '', null, { task: mocapTask, ...rememberedMocap() });
    else if (value?.kind === 'meshy-tool' && cloud) addText(at, '', null, { task: meshyToolTask, ...rememberedMeshyTool() });
    else if (value?.kind === 'upload-model' && cloud) { imageDrop.current = point; modelInput.current.click(); }
    else if (value?.kind === 'upscale' && cloud) addText(at, '', null, upscaleData());
    else if (value?.kind === 'split') addText(at, '', null, splitData());
    else if (cloud && [extractTask, vectorizeTask, layersTask, poseTask, controlnetTask].includes(value?.kind)) addText(at, '', null, { task: value.kind });
    else if (value?.kind === 'template') { const template = templates.find(item => item.id === value.id); if (template) addText(at, '', template, {}, 'drop'); }
    // Images still come from a file; they are placed where the item was dropped.
    else if (value?.kind === 'image') { imageDrop.current = point; fileInput.current.click(); }
  };
  const addFiles = async (files, position, centred = false) => {
    if (readOnlyRef.current || mcpLocked.current || switchingRef.current) return;
    checkpoint(); uploads.current++; setUploading(true);
    const page = activePageRef.current, added = [], via = analyticsVia('toolbar'), used = new Set(), missing = new Set();
    try {
      let converter, batch, queue = [...files];
      if (files.some(file => modelFile(file) || /^(zip|mtl|bin|tga|bmp|ktx2|avif)$/.test(modelExtension(file)))) {
        if (!cloud) throw new Error('3D model uploads are available on cloud boards only.');
        checkModelBatch(files.filter(file => !videoFile(file)));
        if (files.some(file => modelExtension(file) === 'zip' || (modelFile(file) && modelExtension(file) !== 'glb'))) {
          converter = await import('./model-convert.mjs');
          queue = await converter.expandModelFiles(files.filter(file => !videoFile(file)));
        }
        const clips = files.filter(videoFile); batch = groupModelFiles(queue.filter(file => !videoFile(file))); queue = [...batch.models, ...batch.images, ...clips];
        if (batch.unsupported.length) notify(t(supportedModelFormats));
      }
      for (const [index, original] of queue.entries()) {
        if (used.has(original)) continue;
        let file = original;
        const modelUsed = new Set();
        try {
          const isModel = modelFile(file), isClip = videoFile(file);
          if (isClip && !cloud) throw new Error('Video uploads are available on cloud boards only.');
          const clip = isClip ? await videoMetadata(file) : null;
          if (isModel) {
            if (modelExtension(file) !== 'glb') {
              inform(t('Converting {name} to GLB…', { name: original.name }), 'model_converting');
              try { file = await converter.convertModel(file, batch.resources, { used: modelUsed, missing }); }
              catch (error) { throw new Error(t('Could not convert {name} to GLB: {error}', { name: original.name, error: t(error.message) })); }
            }
            await checkModelFile(file);
          }
          // An image past the upload limits goes up as a smaller copy instead of failing.
          const smaller = isModel || isClip ? null : await shrinkUpload(file);
          if (smaller) file = new File([smaller.blob], original.name || 'image', { type: smaller.blob.type });
          if (!alive.current || readOnlyRef.current || switchingRef.current || mcpLocked.current) return;
          const result = await api(isModel || isClip ? `/api/assets?boardId=${encodeURIComponent(boardId)}` : '/api/assets', { method: 'POST', headers: { 'Content-Type': isClip ? 'video/mp4' : isModel ? 'model/gltf-binary' : file.type || 'application/octet-stream' }, body: file });
          const { asset } = result;
          if (smaller) inform(t('Uploaded a smaller copy of {name} ({from} → {to}).', { name: original.name || t('Pasted image'), from: sizeText(smaller.from, smaller.fromBytes), to: sizeText(smaller.to, smaller.blob.size) }), 'upload_reduced');
          let poster;
          if (clip?.poster && !readOnlyRef.current) try { poster = (await api('/api/assets', { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: clip.poster })).asset; } catch {}
          if (isModel) {
            try {
              const blob = await modelPoster(file);
              if (blob && !readOnlyRef.current) poster = (await api('/api/assets', { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: blob })).asset;
            } catch { /* A missing preview must never discard an uploaded model. */ }
          }
          if (!alive.current || readOnlyRef.current) return;
          const start = position || flow.screenToFlowPosition({ x: innerWidth * .5, y: innerHeight * .3 });
          // Original GLBs stay streamed; converted files use the same upload and poster path.
          let size;
          if (!isModel && !isClip) try { size = imageSize(new Uint8Array(await file.arrayBuffer())); } catch {}
          const shape = size?.width > 0 && size?.height > 0 ? { pixels: { width: size.width, height: size.height }, ...(size.height / size.width >= .1 && size.height / size.width <= 10 ? { aspect: size.height / size.width } : {}) } : {};
          const author = boardAuthor(cloudSession?.user);
          const data = isClip ? { asset, name: ((original.name || 'Video').replace(/\.mp4$/i, '').trim() || 'Video').slice(0, 120), fileName: (original.name || 'Video.mp4').slice(0, 1000), uploaded: true, bytes: result.bytes, duration: clip.duration, width: clip.width, height: clip.height, aspect: clip.aspect, ...(poster ? { poster } : {}) } : isModel ? { asset, ...(poster ? { poster } : {}), name: uniqueModelName(nodeRef.current, original.name?.replace(/\.[^.]+$/, '').trim() || '3D model'), ...(original.name ? { fileName: original.name.slice(0, 1000) } : {}), bytes: result.bytes, uploaded: true }
            : { asset, caption: uniqueImageName(nodeRef.current, imageName({ data: { label: file.name } })), label: file.name || 'Pasted image', ...shape };
          const node = assignPage({ id: id(), type: isClip ? 'video' : isModel ? 'model' : 'image', z: nextLayer(nodeRef.current), position: { x: start.x + index * 35, y: start.y + index * 35 }, data: { ...data, createdAt: new Date().toISOString(), ...(author ? { author } : {}) } }, page);
          const caption = captionHeight(node), renderedSize = nodeSize(node);
          // The first pasted file takes the pointer; the rest find room around it.
          const spot = centred && !added.length ? { x: start.x - renderedSize.width / 2, y: start.y - (renderedSize.height + caption) / 2 } : freeSpot(creationGraph(page), { x: node.position.x, y: node.position.y - caption }, page === activePageRef.current ? visiblePlacementBounds() : undefined, { width: renderedSize.width, height: renderedSize.height + caption });
          node.position = { x: spot.x, y: spot.y + caption }; added.push(node);
          if (cloud) track('node_created', { nodeType: node.type, via });
          effects.createNodes([node.id]); putNodes(current => [...current, node]); markDirty();
          for (const resource of modelUsed) used.add(resource);
        } catch (error) { notify(t(error.message)); }
      }
    } catch (error) { notify(t(error.message)); }
    finally {
      if (missing.size) notify(t('Missing model files: {files}. Pick companion files together with the model, or use a ZIP.', { files: [...missing].map(name => t(name)).join(', ') }));
      uploads.current--; setUploading(uploads.current > 0); if (added.length) requestAnimationFrame(() => revealCreated(added.at(-1))); }
  };
  const editImage = (nodeId, mode) => {
    if (!cloud || readOnlyRef.current || mcpLocked.current || !loaded || switchingRef.current || (mode === 'select' && !canSelectObject)) return;
    const node = nodeRef.current.find(node => node.id === nodeId && node.type === 'image');
    // A mask is painted on the image at its current size; resizing it would leave the mask behind.
    if (node?.data.poseMap && mode !== 'select') { openSkeleton(nodeId); return; }
    if (node && mode === 'resize' && node.data.mask) { notify(t('Remove the mask before resizing this image.')); return; }
    if (node) setImageEdit({ node: { id: node.id, data: structuredClone(node.data) }, mode, returnFocus: document.activeElement });
  };
  const openSkeleton = async nodeId => {
    const node = nodeRef.current.find(n => n.id === nodeId);
    if (!cloud || !node?.data.poseMap || readOnlyRef.current || mcpLocked.current) { setViewId(nodeId); return; }
    const data = structuredClone(node.data), returnFocus = document.activeElement;
    if (!data.pixels) {
      try {
        const { loadEditImage } = await import('./image-edit-canvas.mjs');
        const image = await loadEditImage(assetUrl(data.asset));
        if (!alive.current || switchingRef.current || readOnlyRef.current || mcpLocked.current ||
          !nodeRef.current.some(n => n.id === nodeId && n.data.asset === data.asset && nodePage(n,pagesRef.current) === activePageRef.current)) return;
        data.pixels = { width:image.naturalWidth, height:image.naturalHeight };
      } catch (error) { notify(t(error.message)); return; }
    }
    const source = nodeRef.current.find(n => n.id === data.poseMap.sourceId && n.data.asset === data.poseMap.sourceAsset && !preparedMapKind(n.data));
    setImageEdit({ mode:'pose', node:{id:node.id,data}, photo:source?.data.asset, returnFocus });
  };
  const applyPose = async ({ parts, png, connect }) => {
    const original = imageEdit.node;
    const check = () => {
      if (!alive.current || readOnlyRef.current || mcpLocked.current || switchingRef.current) throw new Error(t('You can only view this board. Ask its owner for edit access.'));
      syncCloud();
      const node = nodeRef.current.find(n => n.id === original.id);
      if (!node?.data.poseMap || node.data.asset !== original.data.asset || nodePage(node,pagesRef.current) !== activePageRef.current
        || JSON.stringify(node.data.poseMap) !== JSON.stringify(original.data.poseMap)) throw new Error(t('This image changed while you were editing. Reopen the editor and try again.'));
      return node;
    };
    check();
    const asset = await uploadEdit(png), node = check();
    checkpoint();
    putNodes(current => current.map(n => n.id === node.id ? { ...n, data:{ ...n.data,asset,pixels:original.data.pixels,poseMap:{...n.data.poseMap,parts} } } : n));
    markDirty();
    if (connect) {
      const targets = new Set(edgeRef.current.filter(e => e.source === node.id).map(e => e.target));
      const control = nodeRef.current.find(n => targets.has(n.id) && n.data.task === controlnetTask);
      if (control) focusNode(control.id,'text'); else addImageTask(controlnetTask,[node.id]);
    }
  };
  const restoreImageSize = nodeId => {
    if (!cloud || readOnlyRef.current || mcpLocked.current || !loaded || switchingRef.current) return;
    const node = nodeRef.current.find(node => node.id === nodeId && node.type === 'image' && node.data.unresized);
    if (!node) return;
    if (node.data.mask) { notify(t('Remove the mask before restoring the original size.')); return; }
    checkpoint(); putNodes(current => current.map(item => item.id === nodeId ? { ...item, data: restoreSizeData(item.data) } : item)); markDirty();
    track('resize_restored', {});
  };
  // Split into panels works on local and team boards alike: it only adds new image nodes.
  const splitImage = nodeId => {
    if (readOnlyRef.current || mcpLocked.current || !loaded || switchingRef.current) return;
    const node = nodeRef.current.find(node => node.id === nodeId && node.type === 'image');
    if (node) setImageEdit({ node: { id: node.id, data: structuredClone(node.data) }, mode: 'split', returnFocus: document.activeElement });
  };
  // The panels arrive beside the storyboard laid out as on the sheet and folded into one slideshow, in reading order.
  // One checkpoint and one write, so a single undo removes every panel and their slideshow.
  const applySplit = (panels, { rows, columns, trim }) => {
    if (!alive.current || readOnlyRef.current || mcpLocked.current || switchingRef.current) throw new Error(t('You can only view this board. Ask its owner for edit access.'));
    if (cloudSession) syncCloud();
    const source = nodeRef.current.find(node => node.id === imageEdit.node.id && node.type === 'image');
    if (!source) throw new Error(t('This image was deleted while you were editing.'));
    const page = nodePage(source, pagesRef.current), base = imageName(source), box = cardBox(source);
    const { positions, size } = panelLayout(panels.map(panel => panel.pixels), columns);
    const spot = freeSpot(creationGraph(page), { x: box.x + box.width + 90, y: box.y }, undefined, size), z = nextLayer(nodeRef.current), createdAt = new Date().toISOString();
    const author = cloudSession?.user ? { author: boardAuthor(cloudSession.user) } : {}, named = [...nodeRef.current];
    const nodes = panels.map((panel, index) => {
      const node = assignPage({ id: id(), type: 'image', z: Math.min(z + index, maxLayer), position: { x: spot.x + positions[index].x, y: spot.y + positions[index].y }, selected: false,
        data: { asset: panel.asset, caption: uniqueImageName(named, `${base} ${index + 1}`), createdAt, pixels: panel.pixels, aspect: pixelAspect(panel.pixels), ...author } }, page);
      named.push(node); return node;
    });
    const group = { id: id(), name: t('{name} panels', { name: base }).slice(0, 80).trim() || t('Panels'), nodeIds: nodes.map(node => node.id), collapsed: true, slideshow: true, selected: true };
    checkpoint(); effects.createNodes(group.nodeIds);
    putNodes(current => [...current.map(deselected), ...nodes]); putGroups(current => [...current.map(deselected), group]); markDirty();
    track('panels_split', { rows, columns, trimmed: trim, count: nodes.length });
    if (cloud) track('node_created', { nodeType: 'image', via: 'split', count: nodes.length });
    setViewId(null); requestAnimationFrame(() => revealCreated(nodes[0]));
  };
  const uploadEdit = async blob => {
    if (!alive.current || readOnlyRef.current || switchingRef.current) throw new Error(t('You can only view this board. Ask its owner for edit access.'));
    const { asset } = await api('/api/assets', { method: 'POST', headers: { 'Content-Type': blob.type }, body: blob });
    return asset;
  };
  // The angle someone turned a model card to stays on the board (no undo step, like moving the view), with a poster drawn
  // at that angle so the zoomed-out card shows the same side. Viewers can turn it for themselves but save nothing.
  const turnModel = async (nodeId, view, blob) => {
    if (readOnlyRef.current || mcpLocked.current || switchingRef.current) return;
    const model = nodeRef.current.find(node => node.id === nodeId && node.type === 'model');
    if (!model || (model.data.view?.orbit === view.orbit && model.data.view?.target === view.target)) return;
    let poster;
    try { if (blob) poster = await uploadEdit(blob); } catch (cause) { console.error('Could not save the model poster:', cause); }
    if (!alive.current || switchingRef.current || readOnlyRef.current || mcpLocked.current) return;
    putNodes(current => current.map(item => item.id === nodeId && item.type === 'model' ? { ...item, data: { ...item.data, view, ...(poster ? { poster } : {}) } } : item));
    markDirty();
  };
  // A model card's OBJ/STL/USDZ/3MF/Blend download: Meshy converts it on the site's key and the file comes straight back.
  const convertModel = async (nodeId, format) => {
    const response = await fetch(`${boardPath}/meshy-convert`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nodeId, format }) });
    if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error(body.error || 'Meshy could not convert this model. Try again.'); }
    const name = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') || '')?.[1] || `model.${format}`, url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a'); link.href = url; link.download = name; document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  const saveModelView = async (nodeId, blob) => {
    if (readOnlyRef.current || mcpLocked.current || switchingRef.current) throw new Error(t('You can only view this board. Ask its owner for edit access.'));
    const model = nodeRef.current.find(node => node.id === nodeId && node.type === 'model');
    if (!model) throw new Error(t('Node not found.'));
    uploads.current++; setUploading(true);
    try {
      const asset = await uploadEdit(blob);
      if (!alive.current || switchingRef.current || readOnlyRef.current || mcpLocked.current) throw new Error(t('Could not save this view. Try again.'));
      const size = imageSize(new Uint8Array(await blob.arrayBuffer())), page = nodePage(model, pagesRef.current);
      const node = assignPage({ id: id(), type: 'image', z: nextLayer(nodeRef.current), position: { x: model.position.x + 400, y: model.position.y }, data: { asset, caption: uniqueImageName(nodeRef.current, t('{name} view', { name: model.data.name })), createdAt: new Date().toISOString(), ...(size ? { pixels: size, aspect: size.height / size.width } : {}), ...(cloudSession?.user ? { author: boardAuthor(cloudSession.user) } : {}) } }, page);
      const spot = freeSpot(creationGraph(page), node.position, undefined, nodeSize(node)); node.position = spot;
      // The saved angle stays connected to its model, the way generated images stay connected to their prompt.
      const edge = { id: id(), source: model.id, target: node.id };
      checkpoint(); effects.createNodes([node.id]); effects.createEdges([edge.id], [node.id]); putNodes(current => [...current, node]); putEdges(current => [...current, edge]); markDirty();
      if (cloud) track('node_created', { nodeType: 'image', via: 'model-view' });
    } finally { uploads.current--; setUploading(uploads.current > 0); }
  };
  const applyImageEdit = (data, makePrompt) => {
    if (!alive.current || readOnlyRef.current || mcpLocked.current || switchingRef.current) throw new Error(t('You can only view this board. Ask its owner for edit access.'));
    syncCloud();
    const node = nodeRef.current.find(node => node.id === imageEdit.node.id);
    const signature = data => JSON.stringify([data.asset, data.pixels, data.uncropped, data.mask, data.unresized]);
    if (!node || signature(node.data) !== signature(imageEdit.node.data)) throw new Error(t('This image changed while you were editing. Reopen the editor and try again.'));
    const fields = { ...node.data };
    if (data.mask) delete fields.mapKind;
    for (const key of ['asset', 'pixels', 'aspect', 'uncropped', 'mask', 'unresized']) { if (data[key] === undefined) delete fields[key]; else fields[key] = data[key]; }
    const graph = { nodes: nodeRef.current, edges: edgeRef.current }, create = makePrompt && !hasGenerationPrompt(graph, node.id);
    const prompt = create ? assignPage({ id: id(), type: 'text', z: nextLayer(graph.nodes), position: promptSpot(node.id), data: { text: '', createdAt: new Date().toISOString(), ...startOn({}), ...inheritedGeneration(node, runRef.current) } }, nodePage(node, pagesRef.current)) : null;
    checkpoint();
    putNodes(current => [...current.map(item => item.id === node.id ? { ...item, data: fields } : prompt ? deselected(item) : item), ...(prompt ? [{ ...prompt, selected: true }] : [])]);
    track(imageEdit.mode === 'crop' ? 'crop_applied' : imageEdit.mode === 'resize' ? 'resize_applied' : 'mask_applied', { masked: !!fields.mask });
    if (prompt) {
      track('node_created', { nodeType: 'text', via: 'prompt-from-this' });
      const edge = { id: id(), source: node.id, target: prompt.id };
      putNodes(current => nameImageConnections(current, edgeRef.current, [edge])); putEdges(current => [...current, edge]); if (cloud) track('connections_made', { count: 1 }); effects.createNodes([prompt.id]); effects.createEdges([edge.id], [prompt.id]);
    }
    markDirty();
    if (prompt) { setViewId(null); focusNode(prompt.id, 'text', false, true); guide.report({ type: 'variation' }); }
  };
  const segmentImage = async (point, signal) => {
    await saveNow();
    if (signal.aborted) throw signal.reason;
    try { return await cloudSession.jobs.segment(point, signal); }
    finally { cloudSession.refreshNano?.(); }
  };
  const applyObjectEdit = data => {
    if (!alive.current || readOnlyRef.current || mcpLocked.current || switchingRef.current) throw new Error(t('You can only view this board. Ask its owner for edit access.'));
    syncCloud();
    const source = nodeRef.current.find(node => node.id === imageEdit.node.id && node.type === 'image');
    if (!source || source.data.asset !== data.objectEdit.source || nodePage(source, pagesRef.current) !== activePageRef.current) throw new Error(t(staleObjectEdit));
    if (nodeRef.current.length >= maxNodes) throw new Error(t('Canvas is too large.'));
    const prompt = addText(promptSpot(source.id), data.text, null, data, 'prompt-from-this');
    const edge = { id: id(), source: source.id, target: prompt.id };
    putNodes(current => nameImageConnections(current, edgeRef.current, [edge]));
    putEdges(current => [...current, edge]); effects.createEdges([edge.id], [edge.target]); markDirty();
    setViewId(null);
    void runAction.current(prompt.id, null, undefined, generators.nanoBanana);
  };
  const removeMask = nodeId => {
    if (!cloud || readOnlyRef.current || mcpLocked.current || !loaded || switchingRef.current) return;
    if (!nodeRef.current.some(node => node.id === nodeId && node.data.mask)) return;
    checkpoint(); putNodes(current => current.map(node => { if (node.id !== nodeId) return node; const { mask, ...data } = node.data; return { ...node, data }; })); markDirty();
  };
  const insertSelection = (selection, position, duplicate = false, centred = false) => {
    if (readOnlyRef.current || mcpLocked.current) return;
    if (!selection.nodes.length && !selection.sections?.length) return;
    let copied;
    try { copied = cloneSelection(selection, position, duplicate ? { nodes: nodeRef.current, edges: edgeRef.current, groups: groupRef.current, pages: pagesRef.current } : selection); }
    catch (error) { notify(error.message); return; }
    let copiedSections = (copied.sections || []).map(placeOnPage);
    if (sectionRef.current.length + copiedSections.length > maxSections) { notify(t('A board can have at most {count} sections.', { count: maxSections })); return; }
    copied = { ...copied, nodes: stackOnTop(nodeRef.current, copied.nodes).map(placeOnPage) };
    if (cloud) for (const node of copied.nodes) track('node_created', { nodeType: node.type, via: duplicate ? 'shortcut' : 'paste' });
    const box = boundingBox([...copied.nodes.map(cardBox), ...copiedSections]);
    const spot = centred ? { x: position.x - box.width / 2, y: position.y - box.height / 2 } : freeSpot(creationGraph(), box, visiblePlacementBounds(), box), dx = spot.x - box.x, dy = spot.y - box.y;
    copied.nodes = copied.nodes.map(node => ({ ...node, position: { x: node.position.x + dx, y: node.position.y + dy }, ...(node.type === 'arrow' ? { data: shiftArrow(node.data, dx, dy) } : {}) }));
    copiedSections = copiedSections.map(section => ({ ...section, x: section.x + dx, y: section.y + dy }));
    checkpoint();
    effects.createNodes(copied.nodes.map(node => node.id)); effects.createEdges(copied.edges.map(edge => edge.id), copied.edges.map(edge => edge.target));
    putNodes(current => [...current.map(deselected), ...copied.nodes]);
    putEdges(current => [...current.map(deselected), ...copied.edges]);
    putGroups(current => current.map(deselected));
    putSections(current => [...current.map(deselected), ...copiedSections]);
    markDirty();
    const prompt = copied.nodes.find(node => node.type === 'text');
    const seen = { ...discoveryRef.current, ...readDiscovery() };
    if (duplicate && !seen.used && !seen.duplicateSeen) {
      const reusable = copied.nodes.find(node => reusableDuplicate(node, [...nodeRef.current, ...copied.nodes], [...edgeRef.current, ...copied.edges]));
      if (reusable) { recordDiscovery({ duplicateSeen: true }); setTemplateInvitation(false); setTemplateTip({ id: reusable.id }); }
    }
    if (prompt) { focusNode(prompt.id, 'text', true, true); guide.report({ type: 'prompt' }); }
    else { const page = activePageRef.current; requestAnimationFrame(() => revealCreated({ position: spot, measured: box, page })); }
  };
  const duplicateNode = nodeId => {
    if (document.activeElement?.matches('.text-node textarea')) document.activeElement.blur();
    const node = nodeRef.current.find(item => item.id === nodeId);
    if (node) insertSelection(selectedGraph([{ ...node, selected: true }], []), undefined, true);
  };
  // Deleting a section deletes what it holds, as in FigJam; Remove section keeps it. Stamps go with their nodes.
  const removal = ids => {
    const known = new Set(sectionRef.current.map(section => section.id)), sectionIds = new Set(ids.filter(id => known.has(id)));
    const held = sectionIds.size ? sectionContents(pageGraph(), sectionIds, measureView(viewCache.current)) : null;
    const removed = new Set([...ids, ...(held ? [...held.nodeIds, ...held.sectionIds] : [])]);
    const next = detachArrows(nodeRef.current, reconcileStampAttachments(nodeRef.current, nodeRef.current.filter(node => !removed.has(node.id))), measureView(viewCache.current));
    const retained = new Set(next.map(node => node.id));
    for (const node of nodeRef.current) if (!retained.has(node.id)) removed.add(node.id);
    return { removed, next, held };
  };
  const removeNodes = (ids, selectedEdges = false) => {
    if (mcpLocked.current) return;
    checkpoint();
    const { removed, next, held } = removal(ids);
    effects.remove([...removed]); putNodes(next);
    putEdges(current => current.filter(e => !(selectedEdges && e.selected) && !removed.has(e.source) && !removed.has(e.target)));
    putGroups(pruneGroups(groupRef.current.filter(group => !removed.has(group.id)), nodeRef.current));
    if (held) putSections(current => current.filter(section => !removed.has(section.id)));
    markDirty();
  };
  // Deleting many things at once asks first, so a stray Delete after Select all cannot empty the board.
  const removeSelected = () => {
    const scoped = pageGraph(), ids = [...scoped.nodes, ...scoped.groups, ...scoped.sections].filter(item => item.selected).map(item => item.id);
    const count = ids.length ? removal(ids).removed.size : 0;
    if (count >= bulkDeleteCount) setBulkDelete({ ids, count, returnFocus: document.activeElement });
    else removeNodes(ids, true);
  };
  const undo = (redo = false) => {
    effects.forgetPending();
    if (cloudSession) {
      syncCloud(); cloudSession.undo.stopCapturing();
      const changed = cloudSession.undo[redo ? 'redo' : 'undo']();
      if (changed) track(redo ? 'redo' : 'undo');
      if (changed && (!cloudSession.provider.wsconnected || !cloudSession.provider.synced)) cloudOfflineEdits.current = true;
      return;
    }
    const from = redo ? future.current : history.current, to = redo ? history.current : future.current;
    if (!from.length) return;
    to.push(snapshotNow());
    const snapshot = from.pop(); lastHistory.current = snapshot;
    const graph = JSON.parse(snapshot);
    const freshOutputs = freshOutputNodes(nodeRef.current, graph, runRef.current);
    const ids = new Set([...graph.nodes, ...freshOutputs].map(n => n.id));
    const freshEdges = edgeRef.current.filter(e => freshOutputs.some(n => n.id === e.target) && ids.has(e.source) && !graph.edges.some(old => old.id === e.id));
    const addedGroups = new Set([...remoteGroups.current.added].filter(([, version]) => version > (graph.remoteGroupVersion || 0)).map(([id]) => id));
    const restoredGroups = preserveFreshOutputGroups(graph.groups || [], groupRef.current, [...graph.nodes, ...freshOutputs], freshOutputs, addedGroups);
    const restoredNodes = preserveRemoteImageCaptions(graph.nodes, nodeRef.current, remoteCaptions.current.added, graph.remoteCaptionVersion || 0);
    putPages(graph.pages || defaultPages()); putNodes([...restoredNodes, ...freshOutputs]); putEdges([...graph.edges, ...freshEdges]); putGroups(restoredGroups); putSections(graph.sections || noSections); markDirty();
  };

  const groupSelected = () => {
    const members = pageGraph().nodes.filter(node => node.selected);
    if (members.length < 2 || groupRef.current.some(group => group.selected || group.nodeIds.some(id => members.some(node => node.id === id)))) return;
    checkpoint();
    const usedNames = new Set(groupRef.current.map(group => group.name));
    let number = 1; while (usedNames.has(`Group ${number}`)) number++;
    // Images that all came from one prompt become its slideshow, folded into one card, as a finished run's do.
    const slides = onePromptImages(members, edgeRef.current, runs);
    putGroups(current => [...current.map(deselected), { id: id(), name: `Group ${number}`, nodeIds: members.map(node => node.id), collapsed: slides, ...(slides ? { slideshow: true } : {}), selected: true }]);
    putNodes(current => current.map(deselected)); markDirty();
    return true;
  };
  // One checkpoint and one write, so a single undo restores every group the shortcut removed. Their members stay selected.
  const ungroupSelected = () => {
    const scoped = pageGraph(), targets = ungroupTargets(scoped.groups, scoped.nodes);
    if (!targets.length) return false;
    const removed = new Set(targets.map(group => group.id)), members = new Set(targets.flatMap(group => group.nodeIds));
    checkpoint();
    putGroups(current => current.filter(group => !removed.has(group.id)));
    putNodes(current => current.map(node => members.has(node.id) && !node.selected ? { ...node, selected: true } : node)); markDirty();
    return true;
  };
  // The keyboard handler is registered once; this ref hands it the current render's functions.
  const groupKeys = useRef(null);
  groupKeys.current = { groupSelected, ungroupSelected };
  const editGroup = (groupId, patch) => {
    if (mcpLocked.current) return;
    const group = groupRef.current.find(group => group.id === groupId);
    if (!group || Object.entries(patch).every(([key, value]) => group[key] === value)) return;
    checkpoint();
    putGroups(current => current.map(group => {
      if (group.id !== groupId) return group;
      const next = { ...group, ...patch };
      for (const key of Object.keys(patch)) if (next[key] === undefined) delete next[key];
      return next;
    })); markDirty();
  };
  const addSection = rect => {
    if (mcpLocked.current || !loaded || switchingRef.current) return null;
    if (sectionRef.current.length >= maxSections) { notify(t('A board can have at most {count} sections.', { count: maxSections })); return null; }
    const section = placeOnPage({ id: id(), name: nextSectionName(sectionRef.current), x: rect.x, y: rect.y, width: Math.max(sectionMinimum.width, rect.width), height: Math.max(sectionMinimum.height, rect.height), selected: true });
    checkpoint();
    putNodes(current => current.some(node => node.selected) ? current.map(deselected) : current); putGroups(current => current.map(deselected));
    putSections(current => [...current.map(deselected), section]); markDirty();
    // People named a new section first thing (Nov 18: 4 of 5 new sections had their title clicked within seconds), so its name opens for typing.
    setRenaming(section.id);
    return section;
  };
  // Shift S and the menu wrap the selection; the menu of an unselected item wraps only that item, like Figma's right-click selection.
  const wrapInSection = targetId => {
    if (mcpLocked.current || !loaded || switchingRef.current) return;
    const scoped = pageGraph(), selected = new Set([...scoped.nodes, ...scoped.groups, ...scoped.sections].filter(item => item.selected).map(item => item.id));
    const ids = typeof targetId === 'string' && !selected.has(targetId) ? new Set([targetId]) : selected, bounds = ids.size ? wrapBounds(scoped, ids, measureView(viewCache.current)) : null;
    if (bounds) addSection(bounds);
  };
  const editSection = (sectionId, patch) => {
    if (mcpLocked.current) return;
    const section = sectionRef.current.find(item => item.id === sectionId);
    if (!section || Object.entries(patch).every(([key, value]) => section[key] === value)) return;
    checkpoint();
    putSections(current => current.map(item => {
      if (item.id !== sectionId) return item;
      const next = { ...item, ...patch };
      if (next.color === undefined) delete next.color;
      return next;
    })); markDirty();
  };
  const unwrapSection = sectionId => {
    if (mcpLocked.current || !sectionRef.current.some(section => section.id === sectionId)) return;
    checkpoint(); putSections(current => current.filter(section => section.id !== sectionId)); markDirty();
  };
  // A move takes along what each dragged section held when it started.
  const captureMove = sectionIds => {
    const page = pageGraph(), measure = measureView(viewCache.current);
    for (const sectionId of sectionIds) if (!sectionMoves.current.has(sectionId)) sectionMoves.current.set(sectionId, captureSections(page, new Set([sectionId]), measure));
    return sectionMoves.current;
  };
  const sectionResizeStart = () => { if (mcpLocked.current) return; moving.current = true; checkpoint(); };
  const sectionResizeEnd = () => { moving.current = false; if (cloudSession) syncCloud(); };
  const editAnnotation = (nodeId, patch) => {
    if (mcpLocked.current) return;
    const node = nodeRef.current.find(node => node.id === nodeId);
    if (!isAnnotation(node)) return;
    // A value of undefined clears that setting (a text's own colour or width).
    const apply = data => Object.fromEntries(Object.entries({ ...data, ...patch }).filter(([, value]) => value !== undefined));
    checkpoint(); putNodes(current => current.map(node => node.id === nodeId ? { ...node, data: apply(node.data) } : node)); markDirty();
  };
  // Moves one end of an arrow; on a node it holds on to that node, elsewhere it stays where it was dropped.
  const setArrowEnd = (arrowId, end, value) => {
    const node = nodeRef.current.find(item => item.id === arrowId);
    if (mcpLocked.current || node?.type !== 'arrow') return;
    const data = { ...node.data, [end]: value.node === arrowId ? { x: value.x, y: value.y } : value };
    checkpoint(); putNodes(current => current.map(item => item.id === arrowId ? { ...item, position: arrowPosition(data.from, data.to), data } : item)); markDirty();
  };
  const addAnnotation = value => {
    if (mcpLocked.current || !loaded || switchingRef.current) return;
    if (nodeRef.current.length >= maxNodes) { notify(t('Canvas is too large.')); return; }
    if (cloud) track('node_created', { nodeType: value.type, via: analyticsVia('toolbar') });
    const author = value.type !== 'drawing' && boardAuthor(cloudSession?.user);
    const node = placeOnPage({ ...value, id: id(), z: nextLayer(nodeRef.current), selected: true, data: { ...value.data, createdAt: new Date().toISOString(), ...(author ? { author } : {}) } });
    const depth = cloudSession?.undo.undoStack.length, snapshot = checkpoint();
    putNodes(current => [...current.map(deselected), node]);
    putGroups(current => current.map(deselected)); deselectSections(); markDirty();
    if (['sticky', 'shape', 'textbox'].includes(node.type)) { setFocusControl('sticky'); setFocusId(node.id); }
    freshText.current = node.type === 'textbox' ? { id: node.id, depth, snapshot } : null;
  };
  // Text left empty goes away, as in FigJam. Text that was never written leaves no undo step behind either.
  const discardText = nodeId => {
    const fresh = freshText.current?.id === nodeId ? freshText.current : null;
    freshText.current = null;
    if (mcpLocked.current || nodeRef.current.find(node => node.id === nodeId)?.type !== 'textbox') return;
    if (!fresh) { removeNodes([nodeId]); return; }
    putNodes(current => current.filter(node => node.id !== nodeId)); markDirty();
    if (cloudSession) { syncCloud(); const undo = cloudSession.undo; while (undo.undoStack.length > fresh.depth) undo.undoStack.pop(); undo.stopCapturing(); }
    else if (fresh.snapshot && history.current.at(-1) === fresh.snapshot) {
      history.current.pop();
      const previous = history.current.at(-1) && JSON.parse(history.current.at(-1));
      lastHistory.current = previous ? snapshotSignature(previous) : '';
    }
  };
  // Menu actions on an unselected node arrange only that node, like Figma's right-click selection.
  const arrange = (action, nodeId) => {
    if (mcpLocked.current || !loaded || switchingRef.current) return;
    // A group (a folded slideshow card above all) moves its members together, keeping their order among themselves.
    const scoped = pageGraph(), target = nodeId && scoped.nodes.find(node => node.id === nodeId), group = nodeId && scoped.groups.find(item => item.id === nodeId);
    const chosen = group && !group.selected ? group.nodeIds : target && !target.selected ? [target.id]
      : [...scoped.nodes.filter(node => node.selected).map(node => node.id), ...scoped.groups.filter(item => item.selected).flatMap(item => item.nodeIds)];
    const layers = arrangeLayers(scoped.nodes, chosen, action);
    if (!layers.size) return;
    checkpoint(); putNodes(current => current.map(node => layers.has(node.id) ? { ...node, z: layers.get(node.id) } : node)); markDirty();
  };
  const annotationDown = event => {
    if (toolRef.current === 'select' || event.button !== 0 || !event.target.closest('.react-flow') || mcpLocked.current || modalOpen.current) return;
    event.preventDefault(); event.stopPropagation();
    const position = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    if (toolRef.current === 'laser') {
      // Pointing again before the marks fade adds to them; once they fade, a new burst starts.
      const current = laser.current && !laser.current.fading ? laser.current : null;
      if (laser.current) clearTimeout(laser.current.timer);
      const beam = current || { marks: [], color: ownLaserColor };
      beam.marks.push([[position.x, position.y]]); beam.pointerId = event.pointerId; beam.fading = false; beam.timer = 0; laser.current = beam;
      event.currentTarget.dataset.laserDown = ''; event.currentTarget.setPointerCapture(event.pointerId);
      laserLayer.current?.show(beam.marks, beam.color); cloudSession?.laser?.({ marks: beam.marks, color: beam.color, cursor: position });
    } else if (toolRef.current === 'pen') {
      moving.current = true;
      stroke.current = { pointerId: event.pointerId, points: [[position.x, position.y]], pen: { ...pen } };
      // The pencil cursor stays while the stroke is drawn, whatever it passes over.
      event.currentTarget.dataset.penDown = ''; event.currentTarget.setPointerCapture(event.pointerId); strokePreview.current?.show(stroke.current.points, stroke.current.pen);
      cloudSession?.stroke?.({ points: stroke.current.points, pen: stroke.current.pen, cursor: position });
    } else if (toolRef.current === 'sticky') {
      finishBoardEdit();
      addAnnotation({ type: 'sticky', position: { x: position.x - 100, y: position.y - 100 }, data: { text: '', color: stickyColor } }); chooseTool('select');
    } else if (['section', 'shape', 'textbox'].includes(toolRef.current)) {
      finishBoardEdit(); moving.current = true;
      sectionDraft.current = { pointerId: event.pointerId, start: position, screen: { x: event.clientX, y: event.clientY }, tool: toolRef.current };
      event.currentTarget.setPointerCapture(event.pointerId);
    } else if (toolRef.current === 'arrow') {
      // FigJam's connector: press on a thing (or anywhere), drag, release on another thing; ends hold on to what they touch.
      finishBoardEdit(); moving.current = true;
      const node = arrowTargetAt(shownCards(), position);
      arrowDraft.current = { pointerId: event.pointerId, from: { x: position.x, y: position.y, ...(node ? { node } : {}) }, screen: { x: event.clientX, y: event.clientY } };
      event.currentTarget.setPointerCapture(event.pointerId);
    } else {
      const attachedTo = stampTargetAt(shownCards(), position);
      addAnnotation({ type: 'stamp', position: { x: position.x - 24, y: position.y - 24 }, data: { kind: stamp, ...(attachedTo === undefined ? {} : { attachedTo }) } });
    }
  };
  // A click starts text whose first line sits on the pointer; a drag (or a drop) of a box fixes its width, as in FigJam.
  const addTextbox = (point, sized = false) => {
    const size = textStyle.size || textboxSize;
    addAnnotation({ type: 'textbox', position: { x: point.x, y: sized ? point.y : point.y - Math.round(size * .65 + 4) },
      data: { text: '', size, ...(textStyle.color ? { color: textStyle.color } : {}), ...(sized ? { width: Math.round(Math.min(textboxWidths.max, Math.max(textboxWidths.min, point.width))) } : {}) } });
  };
  const draftRect = (draft, event) => {
    const point = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    return { x: Math.min(draft.start.x, point.x), y: Math.min(draft.start.y, point.y), width: Math.abs(point.x - draft.start.x), height: Math.abs(point.y - draft.start.y) };
  };
  const annotationMove = event => {
    const beam = laser.current;
    if (beam && beam.pointerId === event.pointerId) {
      event.stopPropagation();
      const mark = beam.marks.at(-1), coalesced = event.nativeEvent.getCoalescedEvents?.(), samples = coalesced?.length ? coalesced : [event];
      for (const sample of samples) {
        const point = flow.screenToFlowPosition({ x: sample.clientX, y: sample.clientY }), last = mark.at(-1);
        if (Math.hypot(point.x - last[0], point.y - last[1]) >= .5) mark.push([point.x, point.y]);
      }
      trimLaser(beam.marks); laserLayer.current?.show(beam.marks, beam.color);
      const tip = beam.marks.at(-1).at(-1); cloudSession?.laser?.({ marks: beam.marks, color: beam.color, cursor: { x: tip[0], y: tip[1] } });
      return;
    }
    const draft = sectionDraft.current;
    // A drag that a tool takes over stops here, before the board's own pointer sharing, so teammates are told of it here.
    if (draft?.pointerId === event.pointerId) { event.stopPropagation(); sectionPreview.current?.show(draftRect(draft, event)); cloudSession?.pointer(flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })); return; }
    const line = arrowDraft.current;
    if (line?.pointerId === event.pointerId) {
      event.stopPropagation();
      const point = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
      strokePreview.current?.show([[line.from.x, line.from.y], [point.x, point.y]], { color: arrowColor, width: 2.5 }); cloudSession?.pointer(point);
      return;
    }
    const current = stroke.current;
    if (!current || current.pointerId !== event.pointerId) return;
    event.stopPropagation();
    const coalesced = event.nativeEvent.getCoalescedEvents?.(), samples = coalesced?.length ? coalesced : [event];
    for (const sample of samples) {
      const point = flow.screenToFlowPosition({ x: sample.clientX, y: sample.clientY });
      const last = current.points.at(-1);
      if (Math.hypot(point.x - last[0], point.y - last[1]) >= .5) current.points.push([point.x, point.y]);
    }
    if (current.points.length > 4000) current.points = simplifyStroke(current.points, .75, 2000);
    strokePreview.current?.show([...current.points], current.pen);
    const tip = current.points.at(-1); cloudSession?.stroke?.({ points: current.points, pen: current.pen, cursor: { x: tip[0], y: tip[1] } });
  };
  const annotationUp = (event, cancelled = false) => {
    const beam = laser.current;
    if (beam && beam.pointerId === event.pointerId) {
      event.stopPropagation(); beam.pointerId = null; delete event.currentTarget.dataset.laserDown;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      beam.timer = setTimeout(() => fadeLaser(beam), laserIdleMs);
      return;
    }
    const draft = sectionDraft.current;
    if (draft?.pointerId === event.pointerId) {
      event.stopPropagation(); moving.current = false; sectionDraft.current = null; sectionPreview.current?.show(null);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      if (cancelled) return;
      // A click, or a drag of only a few pixels, makes a default-size section (or shape, centred there) with its corner there.
      const dragged = Math.hypot(event.clientX - draft.screen.x, event.clientY - draft.screen.y) >= 6;
      if (draft.tool === 'shape') {
        const rect = dragged ? draftRect(draft, event) : { x: draft.start.x - shapeDefault.width / 2, y: draft.start.y - shapeDefault.height / 2, ...shapeDefault };
        addAnnotation({ type: 'shape', position: { x: rect.x, y: rect.y }, data: { shape: shape.kind, width: Math.min(4000, Math.max(40, rect.width)), height: Math.min(4000, Math.max(40, rect.height)), color: shape.color, text: '' } });
      } else if (draft.tool === 'textbox') addTextbox(dragged ? draftRect(draft, event) : draft.start, dragged);
      else addSection(dragged ? draftRect(draft, event) : { ...draft.start, ...sectionDefault });
      // Back to Select after the click this release produces, so that click cannot deselect the new item.
      setTimeout(() => { if (['section', 'shape', 'textbox'].includes(toolRef.current)) chooseTool('select'); });
      return;
    }
    const line = arrowDraft.current;
    if (line?.pointerId === event.pointerId) {
      event.stopPropagation(); moving.current = false; arrowDraft.current = null; strokePreview.current?.show([]);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      if (cancelled) return;
      const point = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }), node = arrowTargetAt(shownCards(), point);
      // A click draws a short arrow to the right; a drag that ends on its own start node does too.
      const short = Math.hypot(event.clientX - line.screen.x, event.clientY - line.screen.y) < 8 || (node && node === line.from.node);
      const to = short ? { x: line.from.x + 160, y: line.from.y } : { x: point.x, y: point.y, ...(node ? { node } : {}) };
      addAnnotation({ type: 'arrow', position: arrowPosition(line.from, to), data: { from: line.from, to, color: arrowColor } });
      return;
    }
    const current = stroke.current;
    if (!current || current.pointerId !== event.pointerId) return;
    event.stopPropagation(); moving.current = false; stroke.current = null; strokePreview.current?.show([]); delete event.currentTarget.dataset.penDown; cloudSession?.stroke?.(null, { later: !cancelled });
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (!cancelled) {
      const point = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }); current.points.push([point.x, point.y]);
      try { addAnnotation(drawingFromStroke(current.points, current.pen.color, current.pen.width)); } catch (error) { notify(error.message); }
    }
  };
  const annotationClick = event => {
    if (toolRef.current !== 'select' && event.target.closest('.react-flow')) { event.preventDefault(); event.stopPropagation(); }
  };
  // Show all on a cut-off prompt: the card grows to its whole text (its bottom edge can still be dragged back up).
  const setPromptHeight = (nodeId, height) => {
    const node = nodeRef.current.find(item => item.id === nodeId);
    if (mcpLocked.current || node?.type !== 'text') return;
    checkpoint(); putNodes(current => current.map(item => item.id === nodeId ? { ...item, data: { ...item.data, height: Math.round(Math.min(4000, Math.max(80, height))) } } : item)); markDirty();
  };
  // A value of a custom node's variable on one prompt. A typed field makes its own undo step when its editing starts
  // (like the prompt text) and is drawn from its own draft, so the board can follow a moment later.
  const setVariable = (nodeId, name, value, typed = false) => {
    const node = nodeRef.current.find(item => item.id === nodeId), next = node && setNodeVariable(node, name, value);
    if (mcpLocked.current || !next || next === node) return;
    if (!typed) checkpoint();
    (typed ? putNodesSoon : putNodes)(current => current.map(item => item.id === nodeId ? setNodeVariable(item, name, value) : item)); markDirty();
  };
  const setVariants = (nodeId, count) => {
    const node = nodeRef.current.find(item => item.id === nodeId);
    if (mcpLocked.current || node?.type !== 'text' || (node.data.variants || 1) === count) return;
    checkpoint();
    putNodes(current => current.map(item => { if (item.id !== nodeId) return item; const data = { ...item.data }; if (count > 1) data.variants = count; else delete data.variants; return { ...item, data }; }));
    markDirty();
  };
  // One undo step per choice in a prompt's generation settings; an undefined value clears that setting back to the
  // generator's default, so the stored data stays as it was before settings existed.
  // A choice is the given generator's own (graph.mjs withModelGeneration), so it never changes what another one uses.
  const setGenerationSettings = (nodeId, generator, change) => {
    const node = nodeRef.current.find(item => item.id === nodeId);
    if (mcpLocked.current || readOnlyRef.current || !takesGenerationSettings(node) || sameGeneration(node.data, withModelGeneration(node.data, generator, change))) return;
    checkpoint();
    putNodes(current => current.map(item => item.id === nodeId ? { ...item, data: withModelGeneration(item.data, generator, change) } : item));
    markDirty();
  };
  const setUpscale = (nodeId, change) => {
    const node = nodeRef.current.find(item => item.id === nodeId);
    if (mcpLocked.current || node?.data.task !== upscaleTask || Object.entries(change).every(([key, value]) => node.data[key] === value)) return;
    const data = { ...node.data, ...change };
    if (data.scale === 8 && upscalerOf({ data }) !== upscalers.nanoBanana) data.scale = 4;
    checkpoint();
    putNodes(current => current.map(item => item.id === nodeId ? { ...item, data } : item));
    markDirty();
  };
  // A grid chosen on a node is also the next node's (and the dialog's) starting grid. Trimming is stored only when off.
  const setSplit = (nodeId, change) => {
    const node = nodeRef.current.find(item => item.id === nodeId);
    if (mcpLocked.current || readOnlyRef.current || node?.data.task !== splitTask) return;
    const data = { ...node.data, ...change };
    if (data.splitTrim !== false) delete data.splitTrim;
    if (['splitRows', 'splitColumns', 'splitTrim'].every(key => data[key] === node.data[key])) return;
    checkpoint(); putNodes(current => current.map(item => item.id === nodeId ? { ...item, data } : item)); markDirty();
    rememberSplit(splitGrid(data));
  };
  // Cut-out is the default and stored by leaving the field out.
  const setExtract = (nodeId, mode) => {
    const node = nodeRef.current.find(item => item.id === nodeId);
    if (mcpLocked.current || readOnlyRef.current || node?.data.task !== extractTask || (node.data.extractMode || 'cutout') === mode) return;
    const data = { ...node.data };
    if (mode === 'box') data.extractMode = 'box'; else delete data.extractMode;
    checkpoint(); putNodes(current => current.map(item => item.id === nodeId ? { ...item, data } : item)); markDirty();
  };
  const setVectorize = (nodeId, change) => {
    const node = nodeRef.current.find(item => item.id === nodeId);
    if (mcpLocked.current || readOnlyRef.current || node?.data.task !== vectorizeTask) return;
    const data = { ...node.data };
    setVectorizeOptions(data, change);
    if (Object.keys(change).every(key => data[key] === node.data[key])) return;
    checkpoint(); putNodes(current => current.map(item => item.id === nodeId ? { ...item, data } : item)); markDirty();
  };
  const setImageControl = (nodeId, change) => {
    const node = nodeRef.current.find(item => item.id === nodeId);
    if (mcpLocked.current || readOnlyRef.current || !isImageControl(node) || Object.entries(change).every(([key, value]) => node.data[key] === value)) return;
    checkpoint(); putNodes(current => current.map(item => item.id === nodeId ? { ...item, data: { ...item.data, ...change } } : item)); markDirty();
  };
  const setControlInput = (nodeId, sourceId, field, value) => {
    const node = nodeRef.current.find(n => n.id === nodeId);
    if (node?.data.task !== controlnetTask) return;
    if (field === 'controlWeights' && (!Number.isFinite(value) || value < 0 || value > 1)) return;
    if (field === 'controlRoles' && value !== '' && !controlRoles.includes(value)) return;
    const sources = connectedSources(edgeRef.current, nodeId);
    if (!sources.includes(sourceId) || sources.length > maxExtractImages) return;
    const others = Object.fromEntries(Object.entries(node.data[field] || {}).filter(([id]) => id !== sourceId && sources.includes(id)));
    setImageControl(nodeId, { [field]: value === '' ? others : { ...others, [sourceId]:value } });
  };
  const setVideo = (nodeId, change) => {
    const node = nodeRef.current.find(item => item.id === nodeId);
    if (!cloud || mcpLocked.current || readOnlyRef.current || !isVideo(node) || Object.entries(change).every(([key, value]) => node.data[key] === value)) return;
    checkpoint(); putNodes(current => current.map(item => item.id === nodeId ? { ...item, data: { ...item.data, ...change } } : item)); markDirty();
  };
  const setVideoSpeed = (nodeId, playbackRate) => {
    const node = nodeRef.current.find(item => item.id === nodeId);
    if (!cloud || mcpLocked.current || readOnlyRef.current || node?.type !== 'video' || !videoSpeeds.includes(playbackRate) || videoSpeedOf(node.data) === playbackRate) return;
    checkpoint(); putNodes(current => current.map(item => {
      if (item.id !== nodeId) return item;
      const { playbackRate: _old, ...data } = item.data;
      return { ...item, data: playbackRate === 1 ? data : { ...data, playbackRate } };
    })); markDirty();
  };
  // Generated videos without a start image had no poster, so zoomed-out cards and input rows showed an empty box.
  // One editor's browser draws each missing first frame once and stores it on the board for everyone (no undo step).
  // A mocap result gets the first frame of its preview MP4 the same way.
  const posterWork = useRef({ running: false, tried: new Set() });
  const fillVideoPosters = async () => {
    const work = posterWork.current;
    if (work.running) return;
    work.running = true;
    const blocked = () => !alive.current || readOnlyRef.current || mcpLocked.current || switchingRef.current;
    try {
      while (!blocked()) {
        const clip = item => item.type === 'video' ? item.data.asset : item.type === 'model' ? item.data.preview : undefined;
        const node = nodeRef.current.find(item => clip(item) && !item.data.poster && !work.tried.has(clip(item)));
        if (!node) return;
        const source = clip(node);
        work.tried.add(source);
        try {
          const blob = await videoPoster(assetUrl(source));
          if (!blob || blocked()) continue;
          const poster = await uploadEdit(blob);
          if (blocked()) continue;
          putNodes(current => current.map(item => item.id === node.id && clip(item) === source && !item.data.poster ? { ...item, data: { ...item.data, poster } } : item));
          markDirty();
        } catch (cause) { console.warn('Could not draw a video poster:', cause); }
      }
    } finally { work.running = false; }
  };
  const posterGaps = cloud && loaded && !readOnly ? nodes.filter(node => (node.type === 'video' ? node.data?.asset : node.type === 'model' && node.data?.preview) && !node.data.poster).length : 0;
  useEffect(() => { if (posterGaps && !switching) fillVideoPosters(); }, [posterGaps, switching, boardId]);
  const learnVideoMetadata = (nodeId, element) => {
    if (readOnlyRef.current || mcpLocked.current || switchingRef.current) return;
    const node = nodeRef.current.find(item => item.id === nodeId), { duration, videoWidth: width, videoHeight: height } = element;
    if (node?.type !== 'video' || !Number.isFinite(duration) || duration <= 0 || duration > 86400 || !width || !height) return;
    if (node.data.duration === duration && node.data.width === width && node.data.height === height) return;
    putNodes(current => current.map(item => item.id === nodeId ? { ...item, data: { ...item.data, duration, width, height } } : item)); markDirty();
  };
  const setVideoRole = (nodeId, imageId, role) => {
    const node = nodeRef.current.find(item => item.id === nodeId), source = nodeRef.current.find(item => item.id === imageId);
    if ((source?.type === 'video' ? clipRoles : videoRoles).includes(role) && edgeRef.current.some(edge => edge.source === imageId && edge.target === nodeId)) setVideo(nodeId, { videoRoles: { ...node.data.videoRoles, [imageId]: role } });
  };
  const disconnectVideo = (nodeId, imageId) => {
    const node = nodeRef.current.find(item => item.id === nodeId);
    if (mcpLocked.current || readOnlyRef.current || (!isVideo(node) && ![model3dTask, retopoTask, mocapTask, meshyToolTask, splitTask, extractTask, vectorizeTask, layersTask, poseTask, controlnetTask].includes(node?.data.task))) return;
    checkpoint(); putEdges(current => current.filter(edge => edge.source !== imageId || edge.target !== nodeId)); markDirty();
  };
  const setModeler = (nodeId, modeler) => {
    const node = nodeRef.current.find(item => item.id === nodeId);
    if (mcpLocked.current || readOnlyRef.current || node?.data.task !== model3dTask || node.data.modeler === modeler) return;
    checkpoint(); putNodes(current => current.map(item => item.id === nodeId ? { ...item, data: { ...item.data, modeler } } : item)); markDirty();
    rememberModel3d({ ...node.data, modeler });
  };
  // A 3D node stores only settings someone chose; undefined removes one, so the model's default applies again.
  const setModel3d = (nodeId, change) => {
    const node = nodeRef.current.find(item => item.id === nodeId);
    if (!cloud || mcpLocked.current || readOnlyRef.current || node?.data.task !== model3dTask || Object.entries(change).every(([key, value]) => node.data[key] === value)) return;
    checkpoint(); putNodes(current => current.map(item => {
      if (item.id !== nodeId) return item;
      const data = { ...item.data, ...change };
      for (const [key, value] of Object.entries(change)) if (value === undefined) delete data[key];
      return { ...item, data };
    })); markDirty();
    const next = { ...node.data, ...change };
    for (const [key, value] of Object.entries(change)) if (value === undefined) delete next[key];
    rememberModel3d(next);
  };
  // A Retopology node stores only settings someone chose; the browser remembers them for the next one, like 3D nodes.
  const setRetopo = (nodeId, change) => {
    const node = nodeRef.current.find(item => item.id === nodeId);
    if (!cloud || mcpLocked.current || readOnlyRef.current || !isRetopo(node) || Object.entries(change).every(([key, value]) => node.data[key] === value)) return;
    checkpoint(); putNodes(current => current.map(item => {
      if (item.id !== nodeId) return item;
      const data = { ...item.data, ...change };
      for (const [key, value] of Object.entries(change)) if (value === undefined) delete data[key];
      return { ...item, data };
    })); markDirty();
    try { const { text, task, settingsHidden, collapsed, height, ...kept } = { ...node.data, ...change }; localStorage.setItem('concept-graph-last-retopo', JSON.stringify(Object.fromEntries(Object.entries(kept).filter(([key, value]) => key.startsWith('retopo') && value !== undefined)))); } catch {}
  };
  const rememberedRetopo = () => { try { const value = JSON.parse(localStorage.getItem('concept-graph-last-retopo')); return value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).filter(([key]) => key.startsWith('retopo'))) : {}; } catch { return {}; } };
  const addRetopo = (sourceIds = pageGraph().nodes.filter(node => node.selected && node.type === 'model').map(node => node.id)) => {
    if (!cloud || mcpLocked.current || !loaded || switchingRef.current) return;
    try {
      const sources = sourceIds.slice(0, maxRetopoModels), node = addText(sources.length ? promptSpot(sources[0]) : undefined, '', null, { task: retopoTask, ...rememberedRetopo() });
      if (!sources.length) return;
      const added = sources.map(source => ({ id: id(), source, target: node.id })); effects.createEdges(added.map(edge => edge.id), added.map(edge => edge.target));
      putEdges(current => [...current, ...added]); markDirty();
    } catch (error) { notify(error.message); }
  };
  // A Mocap node stores only what differs from Full body at 30 fps; the browser remembers the last choice, like Retopology.
  const setMocap = (nodeId, change) => {
    const node = nodeRef.current.find(item => item.id === nodeId);
    if (!cloud || mcpLocked.current || readOnlyRef.current || !isMocap(node)) return;
    const next = Object.fromEntries(Object.entries(change).map(([key, value]) => [key, value === mocapDefaults[key] ? undefined : value]));
    if (Object.entries(next).every(([key, value]) => node.data[key] === value)) return;
    checkpoint(); putNodes(current => current.map(item => {
      if (item.id !== nodeId) return item;
      const data = { ...item.data, ...next };
      for (const [key, value] of Object.entries(next)) if (value === undefined) delete data[key];
      return { ...item, data };
    })); markDirty();
    try { const kept = { ...node.data, ...next }; localStorage.setItem('concept-graph-last-mocap', JSON.stringify(Object.fromEntries(['mocapType', 'mocapFps'].filter(key => kept[key] !== undefined).map(key => [key, kept[key]])))); } catch {}
  };
  const rememberedMocap = () => { try { const value = JSON.parse(localStorage.getItem('concept-graph-last-mocap')); return value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(['mocapType', 'mocapFps'].filter(key => value[key] !== undefined && value[key] !== mocapDefaults[key]).map(key => [key, value[key]])) : {}; } catch { return {}; } };
  // A Meshy tools node stores only what differs from its defaults; the browser remembers the operation and settings, like Retopology.
  const meshyToolStored = ['meshyOp', ...meshyToolKeys];
  const setMeshyTool = (nodeId, change) => {
    const node = nodeRef.current.find(item => item.id === nodeId);
    if (!cloud || mcpLocked.current || readOnlyRef.current || !isMeshyTool(node)) return;
    const next = Object.fromEntries(Object.entries(change).map(([key, value]) => [key, JSON.stringify(value) === JSON.stringify(meshyToolDefaults[key]) || (key === 'meshyOp' && value === 'retexture') ? undefined : value]));
    if (Object.entries(next).every(([key, value]) => JSON.stringify(node.data[key]) === JSON.stringify(value))) return;
    checkpoint(); putNodes(current => current.map(item => {
      if (item.id !== nodeId) return item;
      const data = { ...item.data, ...next };
      for (const [key, value] of Object.entries(next)) if (value === undefined) delete data[key];
      return { ...item, data };
    })); markDirty();
    try { const kept = { ...node.data, ...next }; localStorage.setItem('concept-graph-last-meshy-tool', JSON.stringify(Object.fromEntries(meshyToolStored.filter(key => kept[key] !== undefined && key !== 'toolActions').map(key => [key, kept[key]])))); } catch {}
  };
  const rememberedMeshyTool = () => { try { const value = JSON.parse(localStorage.getItem('concept-graph-last-meshy-tool')); return value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(meshyToolStored.filter(key => value[key] !== undefined && key !== 'toolActions').map(key => [key, value[key]])) : {}; } catch { return {}; } };
  // One model per Meshy tools node: the first selected one (or the one whose menu was used) is connected, with selected images.
  const addMeshyTool = (sourceIds = pageGraph().nodes.filter(node => node.selected && ['model', 'image'].includes(node.type)).map(node => node.id)) => {
    if (!cloud || mcpLocked.current || !loaded || switchingRef.current) return;
    try {
      const byId = new Map(nodeRef.current.map(node => [node.id, node])), model = sourceIds.find(source => byId.get(source)?.type === 'model'), pictures = sourceIds.filter(source => byId.get(source)?.type === 'image').slice(0, 5);
      const node = addText(model ? promptSpot(model) : pictures[0] ? promptSpot(pictures[0]) : undefined, '', null, { task: meshyToolTask, ...rememberedMeshyTool() });
      const added = [model, ...pictures].filter(Boolean).map(source => ({ id: id(), source, target: node.id }));
      if (!added.length) return;
      effects.createEdges(added.map(edge => edge.id), added.map(edge => edge.target));
      putEdges(current => [...current, ...added]); markDirty();
    } catch (error) { notify(error.message); }
  };
  // One video per Mocap node: the first selected one (or the one whose menu was used) is connected.
  const addMocap = (sourceIds = pageGraph().nodes.filter(node => node.selected && node.type === 'video').map(node => node.id)) => {
    if (!cloud || mcpLocked.current || !loaded || switchingRef.current) return;
    try {
      const [source] = sourceIds, node = addText(source ? promptSpot(source) : undefined, '', null, { task: mocapTask, ...rememberedMocap() });
      if (!source) return;
      const added = [{ id: id(), source, target: node.id }]; effects.createEdges(added.map(edge => edge.id), added.map(edge => edge.target));
      putEdges(current => [...current, ...added]); markDirty();
    } catch (error) { notify(error.message); }
  };
  const setMeshView = (nodeId, imageId, view) => {
    const node = nodeRef.current.find(item => item.id === nodeId);
    if (meshViews.includes(view) && edgeRef.current.some(edge => edge.source === imageId && edge.target === nodeId)) setModel3d(nodeId, { meshViews: { ...node?.data.meshViews, [imageId]: view } });
  };
  const setGenerator = (nodeId, generator, undo = true) => {
    const node = nodeRef.current.find(item => item.id === nodeId);
    if (mcpLocked.current || node?.type !== 'text' || (node.data.generator || null) === (generator || null)) return;
    if (node.data.objectEdit && generator !== generators.nanoBanana) return;
    const site = generator && (generator === generators.gptImage ? gptRef.current : nanoRef.current);
    if (site && !site.selectable) { inform(site.note, 'generator_unavailable'); cloudSession?.refreshNano?.(); return; }
    if (undo) checkpoint();
    putNodes(current => current.map(item => { if (item.id !== nodeId) return item; const data = { ...item.data }; if (generator) data.generator = generator; else delete data.generator; return { ...item, data }; }));
    markDirty(); rememberGenerator(node.data, generator);
    if (generator) cloudSession?.refreshNano?.();
  };
  const requestAccess = async () => {
    try { const result = await cloudSession.requestAccess(); inform(result?.allowed ? t('You already have access. Choose Nano Banana again.') : nanoState({ configured: true, allowed: false }, generators.nanoBanana, { ...cloudSession.nano, requested: true }).note, 'access_requested'); }
    catch (error) { notify(error.message); }
  };
  const toggleNodeCollapsed = nodeId => {
    if (mcpLocked.current || !nodeRef.current.some(node => node.id === nodeId)) return;
    checkpoint();
    putNodes(current => current.map(node => node.id === nodeId ? refolded(node, !node.data.collapsed) : node));
    markDirty();
  };
  const toggleGroup = groupId => {
    checkpoint();
    const group = groupRef.current.find(group => group.id === groupId);
    putNodes(current => current.map(node => group.nodeIds.includes(node.id) ? { ...node, selected: false } : node));
    putGroups(current => current.map(group => group.id === groupId ? { ...group, collapsed: !group.collapsed } : group)); markDirty();
  };
  const ungroup = groupId => { checkpoint(); putGroups(current => current.filter(group => group.id !== groupId)); markDirty(); };
  const toggleSlideshow = groupId => { const group = groupRef.current.find(item => item.id === groupId); if (group) editGroup(groupId, group.slideshow ? { slideshow: undefined, slide: undefined } : { slideshow: true }); };
  // The arrows of a folded slideshow step through its images. A viewer's choice stays on their screen and is never written.
  // `to` shows that image instead: the fullscreen view pages a slideshow and its card follows.
  const showSlide = (groupId, step, to) => {
    if (mcpLocked.current) return;
    const group = groupRef.current.find(item => item.id === groupId), byId = new Map(nodeRef.current.map(node => [node.id, node]));
    if (!group) return;
    if (readOnlyRef.current) { setViewerSlides(current => new Map(current).set(groupId, to ?? steppedSlide({ ...group, slide: current.get(groupId) ?? group.slide }, byId, step))); return; }
    const slide = to ?? steppedSlide(group, byId, step);
    if (!slide || slide === group.slide) return;
    checkpoint(); putGroups(current => current.map(item => item.id === groupId ? { ...item, slide } : item)); markDirty();
  };
  // A connection dragged from a folded slideshow starts at the image it shows.
  const slideSource = nodeId => {
    const group = groupRef.current.find(item => item.id === nodeId);
    return group?.slideshow && group.collapsed ? slideshowState(group, new Map(nodeRef.current.map(node => [node.id, node]))).node?.id : nodeId;
  };
  const autoAlign = () => {
    const scoped = pageGraph(), ids = alignIds(scoped), next = alignSelection(scoped.nodes, scoped.edges, scoped.groups, ids, measureView(viewCache.current));
    if (next === scoped.nodes) return;
    const aligned = new Map(next.map(node => [node.id, node]));
    checkpoint(); putNodes(current => current.map(node => aligned.get(node.id) || node)); markDirty();
    requestAnimationFrame(() => fitView({ nodes: [...ids].map(id => ({ id })), duration: 300, padding: .18, maxZoom: 1 }));
  };
  const addPage = () => {
    if (mcpLocked.current || !loaded || switchingRef.current) return null;
    if (pagesRef.current.length >= maxPages) { notify(t('A board can have at most {count} pages.', { count: maxPages })); return null; }
    checkpoint();
    const page = { id: id(), name: nextPageName(pagesRef.current) };
    putPages(current => [...current, page]); markDirty(); showPage(page.id, { push: true });
    return page;
  };
  const renamePage = (pageId, value) => {
    if (mcpLocked.current) return;
    let name; try { name = pageName(value); } catch (error) { notify(error.message); return; }
    if (!pagesRef.current.some(page => page.id === pageId && page.name !== name)) return;
    checkpoint(); putPages(current => current.map(page => page.id === pageId ? { ...page, name } : page)); markDirty();
  };
  const pageBusy = pageId => runRef.current.some(run => busy(run) && resolvePage(pagesRef.current, run.page) === pageId)
    || (!!starting && [...starting].some(key => nodePage(nodeRef.current.find(node => node.id === JSON.parse(key)[0]), pagesRef.current) === pageId));
  const requestPageDelete = pageId => {
    if (mcpLocked.current) return;
    const page = pagesRef.current.find(item => item.id === pageId);
    if (!page) return;
    if (pagesRef.current.length < 2) { notify(t('A board needs at least one page.')); return; }
    if (pageBusy(pageId)) { notify(t('Wait for generation on this page to finish before deleting it.')); return; }
    setPageDelete({ id: page.id, name: page.name, count: nodeRef.current.filter(node => nodePage(node, pagesRef.current) === pageId).length, returnFocus: document.activeElement });
  };
  const deletePage = pageId => {
    if (mcpLocked.current || pagesRef.current.length < 2 || !pagesRef.current.some(page => page.id === pageId)) return;
    if (pageBusy(pageId)) { notify(t('Wait for generation on this page to finish before deleting it.')); return; }
    checkpoint();
    const list = pagesRef.current, index = list.findIndex(page => page.id === pageId), removed = new Set(nodeRef.current.filter(node => nodePage(node, list) === pageId).map(node => node.id));
    const next = detachArrows(nodeRef.current, reconcileStampAttachments(nodeRef.current, nodeRef.current.filter(node => !removed.has(node.id))), measureView(viewCache.current));
    effects.remove([...removed]); putNodes(next);
    putEdges(current => current.filter(edge => !removed.has(edge.source) && !removed.has(edge.target)));
    putGroups(pruneGroups(groupRef.current, next));
    putSections(current => current.filter(section => nodePage(section, list) !== pageId));
    putPages(list.filter(page => page.id !== pageId));
    if (activePageRef.current === pageId) showPage(list[index > 0 ? index - 1 : 1].id);
    else rememberPage();
    markDirty();
  };
  const showRun = run => {
    const page = [run.nodeId, ...(run.outputIds || [])].map(id => nodeRef.current.find(node => node.id === id)).find(Boolean);
    const switched = showPage(page ? nodePage(page, pagesRef.current) : resolvePage(pagesRef.current, run.page), { restoreView: false });
    afterPageShown(switched, () => {
      const targets = generationFocusNodes(run, shownCards(), groupRef.current);
      if (targets.length) fitView({ nodes: targets, duration: 350, padding: .25, minZoom: fitFloor, maxZoom: 1 });
    });
  };
  // FigJam selection: the box picks what it touches, Shift flips that against the selection the drag started from, and a
  // Shift-click on empty canvas keeps the selection. React Flow's box would pick whole bounding boxes and always start
  // afresh, so while the box is out the board's pick (`ids`, see the store subscription) overrules each of React Flow's.
  // Its picks are applied first rather than dropped: React Flow has already marked them in its own copy of the cards,
  // which only a changed card brings back in step.
  const marquee = useRef(null), shiftGrab = useRef(null), nodeDragged = useRef(false);
  const marqueeDown = event => {
    const onPane = toolRef.current === 'select' && event.button === 0 && event.target.classList?.contains('react-flow__pane');
    const base = onPane && event.shiftKey ? new Set([...nodeRef.current, ...groupRef.current, ...sectionRef.current, ...edgeRef.current].filter(item => item.selected).map(item => item.id)) : null;
    marquee.current = onPane ? { base, ids: base } : null;
    // The click's own modifiers decide, even when the window missed the key press (it had no focus yet).
    if (toolRef.current === 'select') flowStore.setState({ multiSelectionActive: event.shiftKey || event.metaKey });
    // React Flow drops a selected card that a Shift or ⌘ drag starts on; FigJam keeps it and moves the whole selection.
    shiftGrab.current = (event.shiftKey || event.metaKey) && event.target.closest?.('.react-flow__node.selected')?.dataset.id;
    nodeDragged.current = false;
  };
  const boxSelect = () => {
    const ids = marquee.current?.ids, { nodeLookup, edgeLookup } = flowStore.getState();
    if (!ids) return;
    // Connections follow their cards, as React Flow's box does, and the box also picks the connections it crosses.
    const edgeIds = new Set([...edgeLookup.values()].filter(edge => ids.has(edge.id) || ids.has(edge.source) || ids.has(edge.target)).map(edge => edge.id));
    for (const [list, put, picked, scope] of [[nodeRef, putNodes, ids, nodeLookup], [groupRef, putGroups, ids, nodeLookup], [sectionRef, putSections, ids, nodeLookup], [edgeRef, putEdges, edgeIds, edgeLookup]]) {
      const next = reselect(list.current, picked, scope);
      if (next !== list.current) put(next);
    }
  };
  // In the overview a click lands on the canvas, so the card under it is looked up.
  const overviewClick = event => {
    if (toolRef.current !== 'select' || mcpLocked.current) return;
    const hit = overviewHit(pageView.current.nodes, flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }), 6 / flow.getZoom()), adding = event.shiftKey || event.metaKey;
    if (!hit) return;
    const ids = new Set(adding ? [...nodeRef.current, ...groupRef.current, ...sectionRef.current].filter(item => item.selected).map(item => item.id) : []);
    if (!ids.delete(hit.id)) ids.add(hit.id);
    marquee.current = { base: null, ids }; boxSelect(); marquee.current = null;
  };
  // A plain click (a drag moves them all) on one of several selected items leaves just that one selected, as in FigJam.
  const nodeClick = (event, node) => { if (!nodeDragged.current && !event.shiftKey && !event.metaKey && node.selected && [...flowStore.getState().nodeLookup.values()].some(item => item.selected && item.id !== node.id)) flowStore.getState().addSelectedNodes([node.id]); };
  // Shift-click in a text field extends its text selection; it must not also add or remove the card.
  const shiftTextClick = event => { if (event.shiftKey && event.target.closest?.('textarea,input,[contenteditable="true"]')) event.stopPropagation(); };
  const nodesChanged = changes => {
    const session = dragSession.current;
    if (session) {
      // React Flow skips onNodeDragStop when a drag is aborted (someone deleted the card it holds); its last moves end it.
      if (changes.some(change => change.type === 'position' && change.dragging === false)) queueMicrotask(() => {
        if (dragSession.current !== session) return;
        effects.dragStop(session.event, { id: session.copies?.map.get(session.grabbed) || session.grabbed }, { drop: false }); moving.current = false; sectionMoves.current.clear(); endDrag(session);
      });
      if (session.cancelled) changes = dropDrag(changes, session.start);
      else if (session.copies) changes = retargetDrag(changes, session.copies.map);
    }
    changes = changes.filter(change => flow.getNode(change.id)?.type !== 'pending');
    if (!changes.length) return;
    if (mcpLocked.current && changes.some(change => ['position', 'remove', 'add', 'replace', 'select'].includes(change.type) || (change.type === 'dimensions' && change.resizing !== undefined))) return;
    const groupIds = new Set(groupRef.current.map(group => group.id)), sectionIds = new Set(sectionRef.current.map(section => section.id)), moved = new Set();
    const before = nodeRef.current;
    let next = before;
    for (const change of changes.filter(change => groupIds.has(change.id))) {
      if (change.type === 'select') putGroups(current => current.map(group => group.id === change.id ? { ...group, selected: change.selected } : group));
      if (change.type === 'position' && change.position) {
        const group = groupRef.current.find(group => group.id === change.id);
        next = moveGroup(next, group, { x: change.position.x, y: change.position.y - (group.collapsed && group.slideshow ? foldedShift(group, new Map(next.map(node => [node.id, node])), viewCache.current.aspects) : 0) }, false); group.nodeIds.forEach(id => moved.add(id));
      }
    }
    const sectionChanges = sectionIds.size ? changes.filter(change => sectionIds.has(change.id)) : [];
    if (sectionChanges.length) {
      let list = sectionRef.current;
      const update = (sectionId, patch) => { list = list.map(section => section.id === sectionId ? { ...section, ...patch } : section); };
      for (const change of sectionChanges) {
        if (change.type === 'select') update(change.id, { selected: change.selected });
        // Resizing from the top or left edge moves the frame alone; only a drag takes the contents along.
        else if (change.type === 'position' && change.position && change.dragging === undefined) update(change.id, change.position);
        else if (change.type === 'position' && change.position) {
          const capture = captureMove([change.id]).get(change.id), start = capture.sections.get(change.id);
          ({ nodes: next, sections: list } = moveCaptured({ nodes: next, sections: list }, capture, { x: change.position.x - start.x, y: change.position.y - start.y }));
          capture.nodes.forEach((_, nodeId) => moved.add(nodeId));
          if (!change.dragging) sectionMoves.current.delete(change.id);
        } else if (change.type === 'dimensions' && change.dimensions && (change.resizing !== undefined || change.setAttributes)) {
          update(change.id, { width: Math.max(sectionMinimum.width, change.dimensions.width), height: Math.max(sectionMinimum.height, change.dimensions.height) });
        }
      }
      if (list !== sectionRef.current) putSections(list);
    }
    // A shape's resize handles change its stored size, and a prompt's bottom edge its stored height; cards are drawn from these.
    // Text and image cards store only a width: text then wraps, and an image keeps its proportions.
    const resizedShapes = changes.filter(change => change.type === 'dimensions' && change.dimensions && (change.resizing !== undefined || change.setAttributes) && ['shape', 'text', 'textbox', 'image'].includes(before.find(node => node.id === change.id)?.type));
    if (resizedShapes.length) {
      const sizes = new Map(resizedShapes.map(change => [change.id, change.dimensions])), fit = (value, min, max = 4000) => Math.round(Math.min(max, Math.max(min, value)));
      next = next.map(node => !sizes.has(node.id) ? node : node.type === 'text' ? { ...node, data: { ...node.data, height: fit(sizes.get(node.id).height, textHeights.min) } }
        : node.type === 'textbox' ? { ...node, data: { ...node.data, width: fit(sizes.get(node.id).width, textboxWidths.min, textboxWidths.max) } }
        : node.type === 'image' ? { ...node, data: { ...node.data, width: fit(sizes.get(node.id).width, imageWidths.min, imageWidths.max) } }
        : { ...node, data: { ...node.data, width: fit(sizes.get(node.id).width, 40), height: fit(sizes.get(node.id).height, 40) } });
    }
    putNodes(reconcileArrows(before, reconcileStampAttachments(before, applyNodeChanges(changes.filter(change => !groupIds.has(change.id) && !sectionIds.has(change.id) && !resizedShapes.includes(change) && !(change.type === 'position' && moved.has(change.id))), next))));
    if (changes.some(change => change.type === 'remove')) {
      const retained = new Set(nodeRef.current.map(node => node.id));
      effects.remove(before.filter(node => !retained.has(node.id)).map(node => node.id));
      putEdges(current => current.filter(edge => retained.has(edge.source) && retained.has(edge.target)));
      putGroups(pruneGroups(groupRef.current, nodeRef.current));
    }
    const resized = resizedShapes.length > 0 || sectionChanges.some(change => change.type === 'dimensions' && change.resizing !== undefined);
    if (resized || changes.some(change => change.type === 'position' || change.type === 'remove')) markDirty(cloud && changes.every(change => change.type !== 'remove') && changes.some(change => change.dragging || change.resizing));
    if (marquee.current?.ids) boxSelect();
  };

  const nodeDragStopped = (event, node) => {
    const session = dragSession.current, copy = session?.copies?.map.get(node.id);
    if (copy) node = { ...node, id: copy };
    effects.dragStop(event, node, { drop: !session?.cancelled }); moving.current = false; sectionMoves.current.clear();
    if (!mcpLocked.current) {
      if (node.type === 'stamp' && !session?.cancelled) {
        const pointer = 'changedTouches' in event ? event.changedTouches[0] : event;
        const point = flow.screenToFlowPosition({ x: pointer.clientX, y: pointer.clientY });
        putNodes(attachStampAt(nodeRef.current, node.id, point, flow.getNodes())); markDirty();
      }
      if (cloudSession) syncCloud();
    }
    endDrag(session);
  };

  // Alt (Option) drag duplicates, as in Figma: React Flow keeps dragging the originals it picked up, and while copies
  // exist each move goes to them instead (retargetDrag), so the originals never leave their place. Pressing or releasing
  // Alt mid-drag adds or removes the copies; Escape removes them for the rest of the drag. The whole drag is one undo step.
  const dragSession = useRef(null), dragCopies = useRef(null), altDragged = useRef(false), [dragCopy, setDragCopy] = useState(null);
  const duplicating = value => { const element = canvasElement.current; if (!element) return; if (value) element.dataset.duplicating = value; else delete element.dataset.duplicating; };
  const beginDrag = (event, node, dragged, snapshot) => {
    endDrag(dragSession.current);
    const undo = cloudSession?.undo;
    dragSession.current = { grabbed: node.id, start: new Map(dragged.map(item => [item.id, item.position])), last: null, event, copies: null, cancelled: false, snapshot,
      undo, timeout: undo?.captureTimeout, depth: undo?.undoStack.length,
      // Only the card under the pointer looks picked up (React Flow's .dragging); a drag of the selection box lifts none.
      lifted: event.target?.closest?.('.react-flow__node')?.dataset.id === node.id };
    // However long the drag pauses it stays one undo step, so a copy made mid-drag undoes together with the move before it.
    if (undo) undo.captureTimeout = Infinity;
    if (duplicateGesture(event)) startCopies();
  };
  const startCopies = () => {
    const session = dragSession.current;
    if (!session || session.copies || session.cancelled || session.empty || readOnlyRef.current || mcpLocked.current) return;
    const page = pageGraph();
    let plan;
    // What the drag moves (React Flow takes the selection), plus selected cards it cannot pick up, such as attached arrows.
    try { plan = planDragDuplicate(boardContent(), new Set([...session.start.keys(), ...page.nodes.filter(node => node.selected).map(node => node.id)]), { page, measure: measureView(viewCache.current), captures: sectionMoves.current }); }
    catch (error) { notify(error.message); cancelCopies(); return; }
    // Nothing a drag picks up can change mid-drag, so a drag with nothing to copy (a generating placeholder) stops trying.
    if (!plan.nodes.length && !plan.sections.length) { session.empty = true; return; }
    if (sectionRef.current.length + plan.sections.length > maxSections) { notify(t('A board can have at most {count} sections.', { count: maxSections })); cancelCopies(); return; }
    if (nodeRef.current.length + plan.nodes.length > maxNodes) { notify(t('Canvas is too large.')); cancelCopies(); return; }
    // The copies appear where the originals are now, and the originals go back to where the drag picked them up.
    if (session.last) nodesChanged(positionChanges(session.start));
    // The selection moves to the copies; an original that moved before Alt was pressed has stopped moving.
    // Connections give up their selection too, as Cmd+D makes them, so a Delete after the drop removes only the copies.
    const copies = stackOnTop(nodeRef.current, plan.nodes).map(placeOnPage);
    putNodes(current => [...current.map(node => plan.map.has(node.id) && (node.selected || node.dragging) ? { ...node, selected: false, dragging: false } : node), ...copies]);
    if (plan.edges.length || plan.selectedEdges.size) putEdges(current => [...handOverSelection(current, plan.selectedEdges), ...plan.edges]);
    putGroups(current => [...handOverSelection(current, plan.selected), ...plan.groups]);
    putSections(current => [...handOverSelection(current, plan.selected), ...plan.sections.map(placeOnPage)]);
    for (const [id, capture] of plan.captures) sectionMoves.current.set(id, capture);
    effects.seenNodes(copies.map(node => node.id));
    session.copies = plan; altDragged.current = true;
    const grabbed = plan.map.get(session.grabbed);
    setDragCopy(session.lifted && grabbed || null); duplicating('copy');
    markDirty();
    if (grabbed) effects.dragStart(session.event, { id: grabbed });
  };
  const removeCopies = plan => {
    const nodes = new Set(plan.nodes.map(node => node.id)), edges = new Set(plan.edges.map(edge => edge.id)), groups = new Set(plan.groups.map(group => group.id)), sections = new Set(plan.sections.map(section => section.id));
    putNodes(current => handBackSelection(current.filter(node => !nodes.has(node.id)), plan.selected));
    putEdges(current => handBackSelection(current.filter(edge => !edges.has(edge.id) && !nodes.has(edge.source) && !nodes.has(edge.target)), plan.selectedEdges));
    putGroups(current => handBackSelection(current.filter(group => !groups.has(group.id)), plan.selected));
    putSections(current => handBackSelection(current.filter(section => !sections.has(section.id)), plan.selected));
    for (const id of plan.captures.keys()) sectionMoves.current.delete(id);
    setDragCopy(null);
  };
  const stopCopies = () => {
    const session = dragSession.current, plan = session?.copies;
    if (!plan) return;
    session.copies = null; removeCopies(plan); duplicating(null);
    // The originals jump to where their copies were and follow the pointer from there.
    if (session.last) nodesChanged(positionChanges(session.last));
    markDirty();
    effects.dragStart(session.event, { id: session.grabbed });
  };
  const cancelCopies = () => {
    const session = dragSession.current;
    if (!session || session.cancelled || mcpLocked.current) return;
    const plan = session.copies;
    session.copies = null;
    if (plan) removeCopies(plan); else if (session.last) nodesChanged(positionChanges(session.start));
    session.cancelled = true; duplicating('cancelled');
    markDirty();
    effects.dragStop(session.event, { id: session.grabbed }, { drop: false });
  };
  const toggleCopies = held => { const session = dragSession.current; if (session && !session.cancelled && !mcpLocked.current && held !== !!session.copies) { if (held) startCopies(); else stopCopies(); } };
  const endDrag = session => {
    if (!session || dragSession.current !== session) return;
    dragSession.current = null; setDragCopy(null); duplicating(null);
    if (session.cancelled) {
      // A cancelled copy leaves no undo step behind.
      if (session.undo) while (session.undo.undoStack.length > session.depth) session.undo.undoStack.pop();
      else if (session.snapshot && history.current.at(-1) === session.snapshot && historySignature(boardContent()) === snapshotSignature(JSON.parse(session.snapshot))) {
        history.current.pop();
        const previous = history.current.at(-1) && JSON.parse(history.current.at(-1));
        lastHistory.current = previous ? snapshotSignature(previous) : '';
      }
    } else if (session.copies) {
      const present = new Set(nodeRef.current.map(node => node.id)), copies = session.copies.nodes.filter(node => present.has(node.id));
      if (cloud) for (const node of copies) track('node_created', { nodeType: node.type, via: 'alt-drag' });
      const seen = { ...discoveryRef.current, ...readDiscovery() };
      if (!seen.used && !seen.duplicateSeen) {
        const reusable = copies.find(node => reusableDuplicate(node, nodeRef.current, edgeRef.current));
        if (reusable) { recordDiscovery({ duplicateSeen: true }); setTemplateInvitation(false); setTemplateTip({ id: reusable.id }); }
      }
    }
    if (session.undo) { session.undo.captureTimeout = session.timeout; session.undo.stopCapturing(); }
  };
  dragCopies.current = { toggle: toggleCopies, cancel: cancelCopies };
  // The key toggles the copy mid-drag and, over a card, shows the copy pointer (duplicate-drag.css); viewers get neither.
  useEffect(() => {
    let held = false;
    const show = next => {
      next = next && !readOnlyRef.current;
      const element = canvasElement.current;
      if (next === held || !element) return;
      held = next;
      if (next) element.dataset.altCopy = ''; else delete element.dataset.altCopy;
    };
    const key = event => {
      const session = dragSession.current;
      if (event.key === 'Escape') { if (session?.copies) { event.preventDefault(); event.stopPropagation(); dragCopies.current.cancel(); } return; }
      if (!['Alt', 'AltGraph', 'Control'].includes(event.key)) return;
      const next = duplicateGesture(event);
      show(next);
      // Releasing Alt alone would otherwise focus the browser menu on Windows.
      if (event.key === 'Alt' && (session || (event.type === 'keyup' && altDragged.current))) { event.preventDefault(); if (!session && event.type === 'keyup') altDragged.current = false; }
      if (session && !event.repeat) dragCopies.current.toggle(next);
    };
    const pointer = event => show(duplicateGesture(event)), hide = () => show(false);
    window.addEventListener('keydown', key, true); window.addEventListener('keyup', key, true); window.addEventListener('pointermove', pointer, { passive: true }); window.addEventListener('blur', hide); document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('keydown', key, true); window.removeEventListener('keyup', key, true); window.removeEventListener('pointermove', pointer); window.removeEventListener('blur', hide); document.removeEventListener('visibilitychange', hide);
      const session = dragSession.current; if (session?.undo) session.undo.captureTimeout = session.timeout;
    };
  }, []);

  const copyImage = nodeId => {
    const node = nodeRef.current.find(item => item.id === nodeId && item.type === 'image');
    if (!node || mcpLocked.current) return;
    try {
      const copied = copyImageToClipboard(request(`/assets/${node.data.asset}`));
      Promise.resolve(copied).then(() => inform(t('Image copied.'), 'image_copied')).catch(error => notify(error.message || t('Could not copy the image.')));
    } catch (error) { notify(error.message || t('Could not copy the image.')); }
  };
  // The open page's selection for copying; a selected section brings what it holds.
  const boardSelection = () => { const scoped = pageGraph(); return selectedGraph(scoped.nodes, scoped.edges, { sections: scoped.sections, groups: scoped.groups, measure: measureView(viewCache.current) }); };
  const copyNodeId = value => copyText(Array.isArray(value) ? value.join('\n') : value);
  const copyNodeLink = nodeId => {
    if (cloudSession) copyText(location.origin + nodePath(boardId, nodeId), t('Link copied. People with access to this board will open it at this node.'), t('Could not copy the link.'), 'link_copied');
  };
  const copyText = (text, done = t('ID copied.'), failed = t('Could not copy the ID.'), notice = 'id_copied') => {
    if (!text || mcpLocked.current) return;
    const fallback = () => {
      const field = document.createElement('textarea');
      field.value = text; field.style.position = 'fixed'; field.style.opacity = '0'; document.body.appendChild(field); field.select();
      const ok = document.execCommand('copy'); field.remove();
      if (!ok) throw new Error(failed);
    };
    try {
      if (navigator.clipboard?.writeText) Promise.resolve(navigator.clipboard.writeText(text)).then(() => inform(done, notice)).catch(() => { try { fallback(); inform(done, notice); } catch { notify(failed); } });
      else { fallback(); inform(done, notice); }
    } catch { notify(failed); }
  };

  useEffect(() => {
    if (!loaded) return;
    // Pasted things land with their middle under the pointer, over other cards if need be; with the pointer off the
    // canvas, in the middle of it.
    const pastePoint = () => {
      const box = canvasElement.current.getBoundingClientRect();
      return flow.screenToFlowPosition(mouseInside.current ? mouse.current : { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    };
    const paste = async event => {
      if (mcpLocked.current || modalOpen.current || readOnlyRef.current) return;
      const files = [...event.clipboardData.files];
      if (!files.length) files.push(...[...event.clipboardData.items].filter(item => item.kind === 'file' || item.type.startsWith('image/')).map(item => item.getAsFile()).filter(Boolean));
      if (files.length) { event.preventDefault(); addFiles(files, pastePoint(), true); return; }
      if (event.target.closest('textarea,input,[contenteditable="true"]')) return;
      const selection = readNodeClipboard(event.clipboardData.getData(nodeClipboardType) || event.clipboardData.getData('text/plain'));
      if (selection) {
        event.preventDefault();
        const position = pastePoint();
        const assets = [...new Set(selection.nodes.flatMap(imageAssets))];
        uploads.current++; setUploading(true);
        try {
          await Promise.all(assets.map(async asset => {
            const response = await request(`/assets/${asset}`, { method: cloud ? 'GET' : 'HEAD' });
            if (!response.ok) throw new Error(t('A copied asset is unavailable in this app installation.'));
            if (cloud) response.body?.cancel().catch(() => {});
          }));
          insertSelection(selection, position, false, true);
        } catch (error) { notify(error.message); }
        finally { uploads.current--; setUploading(uploads.current > 0); }
        return;
      }
      const text = event.clipboardData.getData('text/plain');
      if (text.trim()) { event.preventDefault(); addText(pastePoint(), text, null, {}, undefined, true); }
    };
    const copy = event => {
      if (mcpLocked.current || modalOpen.current || event.target.closest('textarea,input,[contenteditable="true"]')) return;
      const selection = boardSelection();
      if (!selection.nodes.length && !selection.sections) return;
      event.preventDefault();
      if (selection.nodes.length === 1 && !selection.sections && selection.nodes[0].type === 'image') { copyImage(selection.nodes[0].id); return; }
      const text = JSON.stringify(selection);
      event.clipboardData.setData(nodeClipboardType, text);
      event.clipboardData.setData('text/plain', text);
    };
    const key = event => {
      if (mcpLocked.current) return;
      if (event.key === 'Escape') { pendingIntent.current = null; chooseTool('select'); setViewId(null); setBoardForm(null); return; }
      if (modalOpen.current) return;
      // Bindings are read from the shortcut store on each press, so a change in Settings applies without re-registering.
      const action = matchShortcut(event);
      if (!action) return;
      if (action === 'help') { event.preventDefault(); openHelp('shortcuts', 'key'); return; }
      if (event.target.closest('.image-node-caption')) return;
      if (action === 'copy.ids') {
        const scoped = pageGraph(), ids = [...scoped.nodes, ...scoped.groups, ...scoped.sections].filter(item => item.selected).map(item => item.id);
        if (ids.length) { event.preventDefault(); copyNodeId(ids); }
        return;
      }
      // Copying and Escape above are all a viewer's shortcuts do.
      if (readOnlyRef.current) return;
      const tools = { 'tool.select': 'select', 'tool.pen': 'pen', 'tool.laser': 'laser', 'tool.sticky': 'sticky', 'tool.text': 'textbox', 'tool.stamp': 'stamp', 'tool.rectangle': 'shape', 'tool.ellipse': 'shape', 'tool.arrow': 'arrow' };
      if (Object.hasOwn(tools, action)) {
        event.preventDefault();
        if (tools[action] === 'shape') setShape(current => ({ ...current, kind: action === 'tool.rectangle' ? 'rectangle' : 'ellipse' }));
        chooseTool(tools[action]); return;
      }
      const layer = { 'layer.front': 'front', 'layer.forward': 'forward', 'layer.backward': 'backward', 'layer.back': 'back' }[action];
      if (layer) { event.preventDefault(); arrange(layer); return; }
      switch (action) {
        case 'edit.duplicate':
          event.preventDefault();
          if (document.activeElement?.matches('.text-node textarea')) document.activeElement.blur();
          insertSelection(boardSelection(), undefined, true); return;
        // FigJam's Shift S: wrap the selection in a section, or pick the Section tool.
        case 'section.wrap': {
          event.preventDefault();
          const scoped = pageGraph();
          if ([...scoped.nodes, ...scoped.groups, ...scoped.sections].some(item => item.selected)) wrapInSection(); else chooseTool('section');
          return;
        }
        case 'edit.undo': case 'edit.redo': event.preventDefault(); undo(action === 'edit.redo'); return;
        case 'edit.delete': event.preventDefault(); removeSelected(); return;
        case 'prompt.add': addText(flow.screenToFlowPosition(mouse.current)); return;
        // ⌘/Ctrl G is also the browser's Find next, so it is always taken, even when nothing can be grouped.
        case 'group.create': event.preventDefault(); if (!groupKeys.current.groupSelected()) notify(t('Select 2+ ungrouped nodes')); return;
        case 'group.remove': event.preventDefault(); if (!groupKeys.current.ungroupSelected()) notify(t('Select a group to ungroup')); return;
      }
    };
    const unload = event => { if (dirty.current || cloudOfflineEdits.current) { event.preventDefault(); event.returnValue = ''; } };
    document.addEventListener('paste', paste); document.addEventListener('copy', copy); document.addEventListener('keydown', key); window.addEventListener('beforeunload', unload);
    return () => { document.removeEventListener('paste', paste); document.removeEventListener('copy', copy); document.removeEventListener('keydown', key); window.removeEventListener('beforeunload', unload); };
  }, [loaded]);

  // A Split grid node cuts each connected image in this browser, as Split into panels does, and places every panel only
  // once all are stored: one checkpoint and one write, so a single undo removes them. An agent's start_run cuts in the
  // Worker instead (cloud/mcp-tools.mjs); both place through splitPlacement.
  const splitState = (nodeId, value) => setSplitting(current => { const next = new Map(current); if (value) next.set(nodeId, value); else next.delete(nodeId); return next; });
  const placeSplit = (nodeId, cuts, grid) => {
    if (!alive.current || readOnlyRef.current || mcpLocked.current || switchingRef.current) throw new Error(t('You can only view this board. Ask its owner for edit access.'));
    if (cloudSession) syncCloud();
    const node = nodeRef.current.find(item => item.id === nodeId && item.data?.task === splitTask);
    if (!node) throw new Error(t('This node was deleted while its images were being split.'));
    const page = nodePage(node, pagesRef.current), z = nextLayer(nodeRef.current), author = cloudSession?.user ? { author: boardAuthor(cloudSession.user) } : {};
    const placed = splitPlacement({ nodeId, box: cardBox(node), cuts, columns: grid.columns, area: creationGraph(page), names: nodeRef.current, makeId: id,
      groupName: base => t('{name} panels', { name: base }), data: { createdAt: new Date().toISOString(), ...author } });
    const nodes = placed.nodes.map((item, index) => assignPage({ ...item, z: Math.min(z + index, maxLayer), selected: false }, page));
    checkpoint(); effects.createNodes(nodes.map(item => item.id));
    putNodes(current => [...current, ...nodes]); putEdges(current => [...current, ...placed.edges]); putGroups(current => [...current, ...placed.groups]); markDirty();
    requestAnimationFrame(() => revealCreated(nodes[0], node));
    return nodes.length;
  };
  const runSplit = async (nodeId, event) => {
    if (!alive.current || mcpLocked.current || readOnlyRef.current || switchingRef.current || splittingRef.current.has(nodeId)) return;
    const graph = currentGraph(), node = graph.nodes.find(item => item.id === nodeId), sources = node ? splitSources(graph, nodeId) : [];
    if (!sources.length) { notify(t('Connect an image first')); return; }
    if (sources.length > maxSplitImages) { notify(t('Connect at most {count} images', { count: maxSplitImages })); return; }
    const grid = splitGrid(node.data), count = sources.length * grid.rows * grid.columns, started = Date.now();
    let done = 0;
    splittingRef.current.add(nodeId); splitState(nodeId, { done, count }); effects.start(nodeId, event);
    try {
      const cuts = [];
      for (const source of sources) cuts.push({ source, panels: await cutStoredImage(source.data.asset, assetUrl, grid, uploadEdit, () => { if (alive.current) splitState(nodeId, { done: ++done, count }); }) });
      if (!alive.current) return;
      const placed = placeSplit(nodeId, cuts, grid);
      splitState(nodeId, null);
      track('panels_split', { rows: grid.rows, columns: grid.columns, trimmed: grid.trim, count: placed, via: 'node', duration: Date.now() - started });
      if (cloud) track('node_created', { nodeType: 'image', via: 'split', count: placed });
    } catch (error) {
      effects.failedStart();
      if (alive.current) splitState(nodeId, { error: splitError(error) });
    } finally { splittingRef.current.delete(nodeId); }
  };
  const runPreprocessor = async node => {
    const key = generationKey(node.id,poseTask);
    if (generationStarting.current.has(key) || switchingRef.current) return;
    const inputs = () => connectedSources(edgeRef.current,node.id).map(id => nodeRef.current.find(n => n.id === id)).filter(n => n?.type === 'image');
    const sources = inputs(), types = selectedMaps(node.data), page = nodePage(node,pagesRef.current);
    if (!sources.length || sources.length > maxExtractImages || !types.length) return;
    if (nodeRef.current.length + types.length*sources.length > maxNodes) { notify(t('Canvas is too large.')); return; }
    const initial = sources.map(n => n.data.asset), hands = !!node.data.poseHands, detector = poseDetectorOf(node.data);
    const guard = () => {
      if (!alive.current || readOnlyRef.current || mcpLocked.current || switchingRef.current) throw new Error(t('You can only view this board. Ask its owner for edit access.'));
      syncCloud();
      const latest = nodeRef.current.find(n => n.id === node.id);
      if (!latest || page !== nodePage(latest,pagesRef.current) || String(selectedMaps(latest.data)) !== String(types) || !!latest.data.poseHands !== hands
        || (types.includes('pose') && poseDetectorOf(latest.data) !== detector)
        || JSON.stringify(inputs().map(n => [n.id,n.data.asset])) !== JSON.stringify(sources.map((n,i) => [n.id,initial[i]]))) throw new Error(t('Preprocessor inputs changed. Run it again.'));
    };
    generationStarting.current.add(key); setStarting(current => new Set([...(current || []),key]));
    const abort = new AbortController(), results = [], issues = [];
    let worker, poseWorker;
    try {
      const { processImage, depthWorker, dwposeWorker } = await import('./preprocess-image.mjs');
      for (const source of sources) {
        guard();
        for await (const result of processImage(source,types,hands,assetUrl,() => worker ??= depthWorker(),abort.signal, detector === 'dwpose' ? () => poseWorker ??= dwposeWorker() : undefined)) {
          guard();
          if (result.error) { issues.push(imageName(source)+' · '+t(mapLabels[result.type])+': '+result.error); continue; }
          const asset = await uploadEdit(result.png);
          results.push({source,type:result.type,parts:result.parts,pixels:result.pixels,asset});
        }
      }
      guard();
      if (results.length) {
        const area = creationGraph(page), added = [], edges = [], base = nodeRef.current.find(n => n.id === node.id);
        const box = cardBox(base), left = box.x+box.width+90;
        let column = 0, top = box.y, bottom = top, previousSource;
        for (const {source,type,parts,pixels,asset} of results) {
          const caption = uniqueImageName([...nodeRef.current,...added],t(mapLabels[type])+' · '+imageName(source));
          const data = {asset,pixels,aspect:pixelAspect(pixels),caption,createdAt:new Date().toISOString(),
            ...(cloudSession?.user ? {author:boardAuthor(cloudSession.user)} : {}),
            ...(type === 'pose' ? {poseMap:{parts,sourceId:source.id,sourceAsset:source.data.asset}} : {mapKind:type})};
          if (column === 2 || (previousSource && previousSource !== source.id)) { column=0; top=bottom+50; }
          const wanted = {x:left+column*360,y:top};
          const output = assignPage({id:id(),type:'image',data,position:wanted,z:nextLayer(nodeRef.current)},page);
          const size = nodeSize(output), captionSize = captionHeight(output);
          const spot = freeSpot({...area,nodes:[...area.nodes,...added]},wanted,undefined,{width:size.width,height:size.height+captionSize});
          output.position = {x:spot.x,y:spot.y+captionSize};
          bottom=Math.max(bottom,output.position.y+size.height); column++; previousSource=source.id;
          added.push(output); edges.push({id:id(),source:node.id,target:output.id});
        }
        checkpoint(); putNodes(current => [...current,...added]); putEdges(current => [...current,...edges]); markDirty();
        effects.createNodes(added.map(n => n.id)); effects.createEdges(edges.map(e => e.id),added.map(n => n.id));
        if (activePageRef.current === page) requestAnimationFrame(() => revealCreated(added[0],base));
      }
      if (issues.length) notify(issues.join(' · '));
    } catch (error) { if (alive.current) notify(t(error.message)); }
    finally {
      abort.abort(); worker?.close(); poseWorker?.close(); generationStarting.current.delete(key);
      if (alive.current) setStarting(current => { const next = new Set(current); next.delete(key); return next.size ? next : null; });
    }
  };
  const run = async (nodeId, resumeIntent = null, event, generator) => {
    if (!alive.current || pairing || mcpLocked.current || readOnlyRef.current) return;
    const original = nodeRef.current.find(node => node.id === nodeId), video = original?.data.task === 'video';
    if (original?.data.task === 'pose') {
      if (cloud) await runPreprocessor(original);
      else notify(t('Open the Preprocessor on a team board to create maps in your browser.'));
      return;
    }
    if (original?.data.task === 'split') { runSplit(nodeId, event); return; }
    generator = cloud ? generator === undefined ? resumeIntent?.generator ?? generatorOf(original) : generator || codexGenerator : codexGenerator;
    if (cloud && [upscaleTask, model3dTask, retopoTask, mocapTask, meshyToolTask, 'video', 'extract', 'vectorize', 'layers', 'controlnet'].includes(original?.data.task)) generator = generators.nanoBanana;
    if (original?.data.objectEdit && generator !== generators.nanoBanana) { notify(t(objectEditNanoOnly)); return; }
    const key = generationKey(nodeId, generator);
    if (generationStarting.current.has(key) || resizingReferences.current) return;
    if (cloud && generatorKind(original?.data) && generatorOf(original) !== generator) setGenerator(nodeId, generator === codexGenerator ? null : generator, false);
    const graph = withGenerator(currentGraph(), nodeId, generator), runNode = graph.nodes.find(node => node.id === nodeId);
    let requested;
    try { requested = { ...generationIntent(graph, boardId, nodeId), generator }; }
    catch (error) { notify(t(error.message)); return; }
    if (graph.runs?.some(run => run.nodeId === nodeId && busy(run) && (!cloud || [upscaleTask, model3dTask, retopoTask, mocapTask, meshyToolTask, 'video', 'extract', 'vectorize', 'layers', 'controlnet'].includes(runNode?.data.task) || (run.provider || codexGenerator) === generator))) return;
    const nanoRun = cloud && usesSiteGenerator(runNode?.data);
    const site = video ? videoRef.current : runNode?.data.task === mocapTask ? mocapRef.current : [model3dTask, retopoTask, meshyToolTask].includes(runNode?.data.task) ? model3dRef.current : runNode?.data.task === 'vectorize' ? vectorizeRef.current : runNode?.data.task === 'extract' ? extractRef.current : runNode?.data.task === 'controlnet' ? imageControlRef.current.controlnet : generator === generators.gptImage ? gptRef.current : nanoRef.current;
    // A Generate that does not start is logged once, as what it would have run and why: site access or limits (the note
    // says which), or the Codex step pairing opens next.
    if (nanoRun && !(isDescribe(runNode) ? site.selectable : site.ready)) {
      if (cloud) track('generation_blocked', { ...promptAnalytics(graph, nodeId), errorKind: site.selectable ? 'quota' : 'access', message: site.note });
      inform(site.note); cloudSession.refreshNano?.(); return;
    }
    if (!nanoRun && readinessRef.current.key !== 'ready') {
      if (cloud) track('generation_blocked', { ...promptAnalytics(graph, nodeId, { site: false }), errorKind: readinessRef.current.key });
      pendingIntent.current = requested;
      // Without the helper, a Codex prompt this person could run on the team key offers that beside the pairing steps.
      const kind = cloud && generatorKind(runNode?.data), own = (readinessRef.current.own || readinessRef.current).key;
      const alternative = kind && own === 'helper' && startingGenerator({ describe: kind === 'describe', codexReady: false, known: !!cloudSession.nano, nano: nanoRef.current, gpt: gptRef.current });
      // Someone without team access can ask for it there, and the card then says the admins will see the request.
      const askable = !alternative && kind && own === 'helper' && cloudSession.nano?.configured && !cloudSession.nano.allowed;
      if (askable) {
        const title = t('Or ask for the team’s API key'), names = (cloudSession.nano.admins || []).join(', ');
        const asked = { title, note: nanoState({ configured: true, allowed: false }, generators.nanoBanana, { ...cloudSession.nano, requested: true }).note };
        cloudSession.openPair(null, false, cloudSession.nano.requested ? asked : { title, note: names ? t('{names} can let you generate with Nano Banana on the team’s key, without Codex.', { names }) : t('A site admin can let you generate with Nano Banana on the team’s key, without Codex.'),
          label: t('Request access'), stay: true, run: async () => { try { const result = await cloudSession.requestAccess(); return result?.allowed ? { title, note: t('You already have access. Choose Nano Banana again.') } : asked; } catch (error) { return { title, note: error.message }; } } });
        return;
      }
      if (!alternative) { fixReadiness(); return; }
      const describe = kind === 'describe', name = alternative === generators.gptImage ? describe ? 'GPT' : 'GPT Image' : describe ? 'Gemini' : 'Nano Banana';
      cloudSession.openPair(null, false, { title: t('Or use the team’s API key'), note: describe ? t('This node describes with Codex. {name} on the team’s key can describe it now; you can switch back with its Codex button.', { name }) : t('This prompt generates with Codex. {name} on the team’s key can generate it now; you can switch back with its Codex button.', { name }),
        label: describe ? alternative === generators.gptImage ? t('Describe with GPT') : t('Describe with Gemini') : alternative === generators.gptImage ? t('Generate with GPT Image') : t('Generate with Nano Banana'), run: () => { pendingIntent.current = null; runAction.current(nodeId, null, undefined, alternative); } });
      return;
    }
    setResizeRecovery(null);
    effects.start(nodeId, event);
    if (cloud) rememberGenerator(runNode?.data, generator);
    const start = { nodeId, started: Date.now() };
    userGeneration.current.set(key, start);
    // Another model button on this prompt may be clicked next; the camera waits until the clicks stop (see runsToReveal).
    revealHold.current.set(nodeId, start.started + revealPause);
    viewerMoved.current = true;
    generationStarting.current.add(key);
    setStarting(current => new Set([...(current || []), key]));
    try {
      await saveNow();
      if (resumeIntent && !intentUnchanged(resumeIntent, withGenerator(currentGraph(), nodeId, generator), boardId)) { focusNode(nodeId); inform(t('Prompt changed — review and click Generate'), 'prompt_changed'); return; }
      // Its results land where this person can see them now (startView in src/output-placement.mjs).
      const view = visibleBoard();
      if (nanoRun) { start.runId = await cloudSession.jobs.startNano(nodeId, generator, view); cloudSession.refreshNano?.(); return; }
      if (cloudSession) { start.runId = await cloudSession.jobs.start(nodeId, readinessRef.current.delegate, view); return; }
      const options = jsonOptions('POST', { nodeId, revision: base.current.revision, ...(view ? { view } : {}) });
      if (editorId.current) options.headers['X-Concept-Graph-UI-Session'] = editorId.current;
      const result = await api(boardPath + '/runs', options);
      trackOwnRun(result.id, result);
      observeSpawns({ ...currentGraph(), pages: pagesRef.current }, [result], true);
      setRuns(current => current.some(r => r.id === result.id) ? current : [...current, result]);
    } catch (error) {
      if (cloud && !start.runId) track('generation_failed', { ...promptAnalytics(graph, nodeId, { site: nanoRun }), duration: Date.now() - start.started, errorKind: error.status === 429 ? 'quota' : error.status === 403 ? 'access' : 'start', message: error.message });
      effects.failedStart();
      if (error.value?.graph) mergeRemote(error.value.graph);
      if (nanoRun) cloudSession.refreshNano?.();
      else if (helperNeeded && (error.status === 403 || error instanceof TypeError)) {
        pendingIntent.current = requested;
        if (cloudSession) cloudSession.unpair(); setHelperOffline(true); openHelper();
      }
      if (nanoRun && error.value?.resizeAssets?.length) setResizeRecovery({ nodeId, generator, intent: requested, assets: error.value.resizeAssets, message: error.message });
      else notify(t(error.message));
    }
    finally { userGeneration.current.delete(key); generationStarting.current.delete(key); setStarting(current => { const next = new Set(current); next.delete(key); return next.size ? next : null; }); }
  };
  // Upload copies first, then commit once: a failed upload or a teammate's edit cannot leave a half-resized prompt.
  const resizeAllAndGenerate = async () => {
    if (resizingReferences.current || !resizeRecovery || generationStarting.current.size || readOnlyRef.current || mcpLocked.current || switchingRef.current) return;
    const recovery = resizeRecovery, board = boardId;
    resizingReferences.current = true; uploads.current++; setUploading(true);
    try {
      syncCloud();
      const graph = currentGraph();
      if (!intentUnchanged(recovery.intent, withGenerator(graph, recovery.nodeId, recovery.generator), board)) throw new Error(t('Prompt changed — review and click Generate'));
      const targets = resizeAllTargets(graph, recovery.nodeId, recovery.assets), copies = new Map();
      const needed = new Set(targets.flatMap(node => node.type === 'image' ? [node.data.asset] : node.data.template.assets.filter(asset => recovery.assets.includes(asset))));
      if (needed.size !== new Set(recovery.assets).size) throw new Error(t('Remove the mask before resizing this image.'));
      for (const asset of needed) {
        const { image } = await loadResizeImage(asset, assetUrl), pixels = { width: image.naturalWidth, height: image.naturalHeight }, target = resizeTarget(pixels, defaultResizeSide(pixels));
        if (!target) throw new Error(t('Choose a size smaller than the image.'));
        copies.set(asset, await saveResizedImage({ asset }, image, target, uploadEdit));
      }
      syncCloud();
      if (!alive.current || readOnlyRef.current || mcpLocked.current || switchingRef.current || !intentUnchanged(recovery.intent, withGenerator(currentGraph(), recovery.nodeId, recovery.generator), board)) throw new Error(t('Prompt changed — review and click Generate'));
      const ids = new Set(targets.map(node => node.id));
      checkpoint();
      putNodes(current => current.map(node => !ids.has(node.id) ? node : { ...node, data: node.type === 'image'
        ? resizedImageData(node.data, copies.get(node.data.asset).asset, copies.get(node.data.asset).pixels, copies.get(node.data.asset).unresized.pixels)
        : { ...node.data, template: { ...node.data.template, assets: node.data.template.assets.map(asset => copies.get(asset)?.asset || asset) } } }));
      markDirty(); track('resize_applied', { count: targets.length }); setResizeRecovery(null);
      resizingReferences.current = false;
      await runAction.current(recovery.nodeId, null, undefined, recovery.generator);
    } catch (error) { setResizeRecovery(null); notify(error.message); }
    finally { resizingReferences.current = false; uploads.current--; setUploading(uploads.current > 0); }
  };
  runAction.current = run;
  // An agent the person connected over MCP generates through this tab, on whatever Codex Generate would use. Nothing opens
  // here: what Generate would ask the person to fix goes back to the agent instead.
  const agentRun = async nodeId => {
    if (!alive.current || readOnlyRef.current) throw new Error('This board is view-only in the open tab.');
    generationIntent(currentGraph(), boardId, nodeId);
    const fix = { helper: 'Connect the Concept Graph helper on the open board first.', install: 'Install Codex from the open board first.', signin: 'Sign in to Codex on the open board first.' }[readinessRef.current.key];
    if (readinessRef.current.key !== 'ready') throw new Error(fix || 'Codex is not ready on this computer. Check its connection on the open board.');
    const key = generationKey(nodeId, codexGenerator);
    if (pairing || mcpLocked.current || generationStarting.current.has(key)) throw new Error('Another generation is starting on the open board. Try again in a moment.');
    effects.start(nodeId);
    generationStarting.current.add(key); setStarting(current => new Set([...(current || []), key]));
    try {
      await saveNow();
      const runId = await cloudSession.jobs.start(nodeId, readinessRef.current.delegate);
      if (runId) inform(t('Your agent started a generation'), 'agent_generation');
      return runId;
    } catch (error) { effects.failedStart(); throw error; }
    finally { generationStarting.current.delete(key); setStarting(current => { const next = new Set(current); next.delete(key); return next.size ? next : null; }); }
  };
  const agentRunRef = useRef(agentRun); agentRunRef.current = agentRun;
  const cancel = async runId => { pendingIntent.current = null; try { if (cloudSession) { if (!cloudSession.paired && !cloudSession.jobs.remote(runId)) return cloudSession.openPair(() => cancel(runId)); await cloudSession.jobs.cancel(runId); } else await api(`${boardPath}/runs/${runId}/cancel`, { method: 'POST' }); } catch (error) { notify(error.message); } };
  // Several selected images, videos or 3D models dragged from one of them connect together, in reading order, each within
  // the target's own limits (multi-connect.mjs). Kept from connectStart to connectEnd; `plans` caches the targets passed.
  const connectBatch = useRef(null);
  const selectedBatch = sourceId => {
    const page = pageGraph(), byId = new Map(page.nodes.map(node => [node.id, node])), folded = new Set(page.groups.filter(group => group.collapsed).flatMap(group => group.nodeIds));
    const items = new Map(), add = (node, box, flowId = node.id) => { if (batchKinds.includes(node?.type) && !items.has(node.id)) items.set(node.id, { id: node.id, flowId, ...box }); };
    const boxOf = node => ({ x: node.position.x, y: node.position.y, ...nodeSize(node) });
    for (const node of page.nodes) if (node.selected && !folded.has(node.id)) add(node, boxOf(node));
    for (const group of page.groups) {
      if (!group.selected) continue;
      // A selected folded slideshow brings the image it shows, as a drag from its card does; a folded group brings none.
      if (!group.collapsed) for (const nodeId of group.nodeIds) { const node = byId.get(nodeId); if (node) add(node, boxOf(node)); }
      else if (group.slideshow) { const node = slideshowState(group, byId).node, box = frameBox(group, page.nodes, byId); if (node) add(node, { x: box.x, y: box.y, width: box.width, height: box.height }, group.id); }
    }
    if (!items.has(sourceId) || items.size < 2) return null;
    return { items: readingOrder([...items.values()]).map(nodeId => items.get(nodeId)), plans: new Map() };
  };
  const batchFor = (sourceId, batch = connectBatch.current) => batch?.items.some(item => item.id === sourceId) ? batch.items.map(item => item.id) : [sourceId];
  const leftOut = plan => plan.kind === 'video' ? plural(plan.full, '{count} video left out: this node takes at most {max}.', '{count} videos left out: this node takes at most {max}.', { max: plan.max })
    : plan.kind === 'model' ? plural(plan.full, '{count} model left out: this node takes at most {max}.', '{count} models left out: this node takes at most {max}.', { max: plan.max })
    : plan.kind === 'input' ? plural(plan.full, '{count} input left out: this node takes at most {max}.', '{count} inputs left out: this node takes at most {max}.', { max: plan.max })
    : plural(plan.full, '{count} image left out: this node takes at most {max}.', '{count} images left out: this node takes at most {max}.', { max: plan.max });
  const reportConnections = plan => {
    const messages = [];
    if (plan.refused) {
      const total = plan.sources.length + plan.refused + plan.full + plan.loop + plan.connected;
      if (total > 1) messages.push(t('Connected {count} of {total} inputs.', { count: plan.sources.length, total }));
      messages.push(t(plan.problem));
    }
    if (plan.loop) messages.push(t('That connection would create a loop. Branch into a new prompt instead.'));
    if (plan.full) messages.push(leftOut(plan));
    if (!messages.length && !plan.sources.length && plan.connected) messages.push(t('That connection already exists.'));
    if (messages.length) inform(messages.join(' '), 'connections_left_out');
  };
  // The cards the extra lines of a batch drag start from: over a port, the inputs it will take; over empty canvas, all.
  const connectionLines = (fromFlowId, toNodeId) => {
    const batch = connectBatch.current;
    if (!batch) return [];
    let ids = new Set(batch.items.map(item => item.id));
    if (toNodeId) {
      if (!batch.plans.has(toNodeId)) { const target = nodeRef.current.find(node => node.id === toNodeId); batch.plans.set(toNodeId, new Set(target ? connectionPlan({ nodes: nodeRef.current, edges: edgeRef.current }, [...ids], target).sources : [])); }
      ids = batch.plans.get(toNodeId);
    }
    return batch.items.filter(item => ids.has(item.id) && item.flowId !== fromFlowId).map(item => item.flowId);
  };
  const connect = connection => {
    if (mcpLocked.current) return;
    const source = slideSource(connection.source);
    if (source !== connection.source) connection = { ...connection, source, sourceHandle: null };
    const target = nodeRef.current.find(node => node.id === connection.target);
    if (!source || !target) return;
    const plan = connectionPlan({ nodes: nodeRef.current, edges: edgeRef.current }, batchFor(source), target);
    reportConnections(plan);
    if (!plan.sources.length) return;
    // One checkpoint, so one Undo removes the whole batch.
    checkpoint();
    const added = plan.sources.map(sourceId => ({ id: id(), source: sourceId, target: target.id }));
    if (cloud) track('connections_made', { count: added.length });
    effects.createEdges(added.map(edge => edge.id), added.map(edge => edge.target));
    putNodes(current => nameImageConnections(current, edgeRef.current, added));
    putEdges(current => [...current, ...added]); markDirty();
  };
  const connectEnd = (event, state) => {
    connecting.current = false;
    const batch = connectBatch.current; connectBatch.current = null;
    if (mcpLocked.current) return;
    const pointer = 'changedTouches' in event ? event.changedTouches[0] : event;
    const element = pointer && document.elementFromPoint(pointer.clientX, pointer.clientY);
    const onPane = element?.classList.contains('react-flow__pane');
    const from = state.fromNode && slideSource(state.fromNode.id), fromNode = from === state.fromNode?.id ? state.fromNode : nodeRef.current.find(node => node.id === from);
    // Dropping on a card without an input handle never reaches React Flow's onConnect.
    const dropId = state.toNode?.id || element?.closest('.react-flow__node')?.dataset.id;
    if (!state.isValid && fromNode && dropId && dropId !== fromNode.id) {
      const toNode = nodeRef.current.find(node => node.id === dropId);
      if (toNode) {
        const problem = state.fromHandle.type === 'source' ? connectionProblem(fromNode, toNode) : connectionProblem(toNode, fromNode);
        if (problem) inform(t(problem), 'connections_left_out');
      }
    }
    if (!edgeDropCreatesPrompt({ ...state, fromNode }, onPane)) return;
    const position = flow.screenToFlowPosition({ x: pointer.clientX, y: pointer.clientY });
    // A video dragged into empty space starts a Video node that takes it as a reference; other outputs start a prompt.
    // Selected inputs dragged together all go into it, within its limits.
    const problem = fromNode.type === 'text' && connectionProblem(fromNode, { type: 'text', data: {} });
    if (problem) { inform(t(problem), 'connections_left_out'); return; }
    const node = addText({ x: position.x, y: position.y - 40 }, '', null, fromNode.type === 'video' ? { task: videoTask, videoModel: 'minimax' } : fromNode.type === 'model' ? { task: retopoTask, ...rememberedRetopo() } : inheritedGeneration(fromNode, runRef.current), 'drag-from-output');
    const plan = connectionPlan({ nodes: [...nodeRef.current.filter(item => item.id !== node.id), node], edges: edgeRef.current }, batchFor(fromNode.id, batch), node);
    const added = plan.sources.map(sourceId => ({ id: id(), source: sourceId, target: node.id })); effects.createEdges(added.map(edge => edge.id), added.map(edge => edge.target));
    putNodes(current => nameImageConnections(current, edgeRef.current, added));
    putEdges(current => [...current, ...added]); if (cloud) track('connections_made', { count: added.length }); setFocusId(node.id); markDirty();
    reportConnections(plan);
    if (fromNode.type === 'image') guide.report({ type: 'variation' });
  };
  const saveFile = (blob, fileName) => {
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = fileName;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  const downloadImage = async (asset, name = '') => {
    try {
      const response = await request(`/assets/${asset}`);
      if (!response.ok) throw new Error(t('Could not download image.'));
      // Saved under the image's name when it has one, so a folder of downloads still says what each image is.
      const base = fileBase(name);
      saveFile(await response.blob(), base ? `${base}.${asset.split('.').pop()}` : asset);
    } catch (error) { notify(error.message); }
  };
  const imagesToDownload = id => downloadTargets(pageGraph(), id, measureView(viewCache.current));
  // Two or more images go as one zip, named after the group or section they came from, or else after the board.
  const downloadImages = async id => {
    const images = imagesToDownload(id);
    if (images.length < 2) { if (images[0]) downloadImage(downloadAsset(images[0]), imageName(images[0])); return; }
    const page = pageGraph(), frames = [...(page.groups || []), ...(page.sections || [])], chosen = frames.find(item => item.id === id);
    const alone = chosen && (!chosen.selected || [...page.nodes, ...frames].filter(item => item.selected).length === 1);
    const archive = fileBase(alone ? chosen.name : currentBoard?.name) || 'Concept Graph';
    inform(plural(images.length, 'Preparing {count} image…', 'Preparing {count} images…'));
    try {
      const blob = await zipImages(archiveEntries(images), async ({ asset }) => {
        const response = await request(`/assets/${asset}`);
        if (!response.ok) throw new Error(t('Could not download the images. Try again.'));
        return new Uint8Array(await response.arrayBuffer());
      });
      saveFile(blob, `${archive}.zip`); inform('');
    } catch (error) { notify(error.message || t('Could not download the images. Try again.')); }
  };
  const exportBoard = async () => {
    if (switchingRef.current || uploads.current || starting || !loaded) return;
    switchingRef.current = true; setTransfer('export');
    try {
      await saveNow();
      const response = await request(boardPath + '/export');
      if (!response.ok) throw new Error((await response.json()).error || t('Could not export board.'));
      const url = URL.createObjectURL(await response.blob()), link = document.createElement('a');
      link.href = url; link.download = currentBoard.name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_') + '.conceptgraph';
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (error) { notify(error.message); }
    finally { switchingRef.current = false; setTransfer(null); }
  };
  const importBoard = async file => {
    if (!file || switchingRef.current || uploads.current || starting || !loaded) return;
    pendingIntent.current = null;
    switchingRef.current = true; setTransfer('import');
    try {
      if (file.size > 512 * 1024 * 1024) throw new Error(t('Choose a .conceptgraph file no larger than 512 MB.'));
      await saveNow();
      const { board } = await api('/api/boards/import', { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: file });
      updateBoards(current => current.some(item => item.id === board.id) ? current : [...current, board]);
      selectBoard(board.id);
    } catch (error) { notify(error.message); }
    finally { switchingRef.current = false; setTransfer(null); }
  };
  const changeBoard = async (nextId, createName) => {
    if (switchingRef.current || uploads.current || starting || (!createName && nextId === boardId)) return;
    pendingIntent.current = null; switchingRef.current = true; setSwitching(true);
    try {
      await saveNow();
      if (createName) {
        const result = await api(cloud ? '/api/cloud/boards' : '/api/boards', jsonOptions('POST', { name: createName }));
        const board = cloud ? result.board : result;
        if (cloud) track('board_created', {}, 'app', 'sidebar');
        updateBoards(current => current.some(b => b.id === board.id) ? current : [...current, board]);
        nextId = board.id;
      }
      selectBoard(nextId);
    } catch (error) { notify(error.message); }
    finally { switchingRef.current = false; setSwitching(false); }
  };
  const submitBoard = async event => {
    event.preventDefault();
    if (!nameDraft.trim()) return;
    if (boardForm === 'create') return changeBoard(null, nameDraft.trim());
    try {
      const result = await api(cloud ? `/api/cloud/boards/${boardId}` : boardPath, jsonOptions('PATCH', cloud ? { name: nameDraft.trim() } : { name: nameDraft.trim(), expectedName: originalBoardName.current }));
      const board = cloud ? result.board : result;
      updateBoards(current => current.map(b => b.id === board.id ? { ...b, name: board.name } : b));
      setBoardForm(null);
    } catch (error) { notify(error.message); }
  };
  // Only the owner sees this; the name must be typed exactly, and the server checks it again.
  const deleteBoard = async event => {
    event.preventDefault();
    const name = currentBoard?.name;
    if (!name || deleteName !== name || switchingRef.current || uploads.current || starting) return;
    pendingIntent.current = null; switchingRef.current = true; setSwitching(true);
    try {
      if (!cloud) await saveNow();
      if (cloud) cloudSession.deleting = true;
      const result = await api(cloud ? `/api/cloud/boards/${boardId}` : boardPath, jsonOptions('DELETE', { confirmName: name }));
      if (cloud) track('board_deleted');
      setBoardForm(null);
      if (cloud) { cloudSession.deleted?.(); return; }
      updateBoards(result.boards);
      selectBoard(result.defaultBoardId);
      inform(t('Deleted “{name}”', { name }));
    } catch (error) { if (cloud) cloudSession.deleting = false; notify(error.message); }
    finally { switchingRef.current = false; setSwitching(false); }
  };
  const startLogin = async () => {
    if (loginBusy || login) return;
    setLoginBusy(true);
    try { setLogin(await api('/api/desktop/login', { method: 'POST', helper: cloud })); }
    catch (error) { notify(error.message); }
    finally { setLoginBusy(false); }
  };
  const checkCodex = async () => {
    if (cloudSession && !cloudSession.paired) return cloudSession.openPair();
    try {
      const next = await api('/api/status', { method: 'POST', helper: cloud });
      setStatus(next);
      setHelperOffline(false);
      if (desktopMode && !next.connected) notify(t('Codex could not connect. Use Set Up Codex… on Mac or Codex → Set Up Compatible Codex… on Windows to install a compatible copy.'));
    } catch (error) { if (cloudSession && error.status === 403) { cloudSession.unpair(); cloudSession.openPair(); } notify(error.message); }
  };
  const cancelLogin = async () => {
    pendingIntent.current = null;
    if (!login) return;
    setLoginBusy(true);
    try { await api('/api/desktop/login/cancel', { ...jsonOptions('POST', { loginId: login.loginId }), helper: cloud }); setLogin(null); }
    catch (error) { setLogin(null); notify(error.message); }
    finally { setLoginBusy(false); }
  };
  const openHelper = () => cloudSession ? cloudSession.openPair() : helperSession?.openPair();
  const openHelperDownloads = () => cloudSession ? cloudSession.openPair(null, true) : helperSession?.openPair(true);
  const fixReadiness = () => {
    const key = (readinessRef.current.own || readinessRef.current).key;
    if (key === 'helper') openHelper();
    else if (key === 'install') setInstallCodex(true);
    else if (key === 'signin') startLogin();
    else checkCodex();
  };
  const gettingStartedStep = step => {
    if (step === 'helper') return fixReadiness();
    if (step === 'prompt') return addText();
    if (step === 'generate') {
      const nodes = pageGraph().nodes, node = nodes.find(node => node.selected && node.type === 'text') || nodes.find(node => node.type === 'text');
      if (node) focusNode(node.id, 'generate'); else addText();
    }
    if (step === 'variation') {
      const nodes = pageGraph().nodes, image = nodes.find(node => node.selected && node.type === 'image') || [...nodes].reverse().find(node => node.type === 'image');
      if (image) focusNode(image.id, 'variation');
      else { inform(t('Generate an image first, then choose + Prompt from this.'), 'variation_needs_image'); gettingStartedStep('generate'); }
    }
  };
  const viewCache = useRef(null); viewCache.current ||= createViewCache();
  const shownGroups = useMemo(() => viewerSlides.size ? scoped.groups.map(group => viewerSlides.has(group.id) ? { ...group, slide: viewerSlides.get(group.id) } : group) : scoped.groups, [scoped.groups, viewerSlides]);
  // Only the canvas projection sees pending slots; board state and every persistence path keep real nodes only.
  const placeholders = useMemo(() => runPlaceholders({ nodes, edges, groups, pages }, runs, activePage, pendingSpawns.current), [nodes, edges, groups, pages, runs, activePage]);
  const displayed = useMemo(() => placeholders.nodes.length ? { ...scoped, nodes: [...scoped.nodes, ...placeholders.nodes], edges: [...scoped.edges, ...placeholders.edges] } : scoped, [scoped, placeholders]);
  const view = useMemo(() => { viewCache.current.aspects = learnedAspects; return canvasView(displayed.nodes, displayed.edges, shownGroups, viewCache.current, displayed.sections); }, [displayed, shownGroups, learnedAspects]);
  const extent = useMemo(() => boardExtent(displayed, measureView(viewCache.current)), [displayed]);
  useEffect(() => {
    // Moving the camera right after a click would pull the prompt's next model button from under the pointer, so a prompt's
    // new runs wait until no model was started on it for revealPause (the active runs' one-second timer re-checks), and
    // then only the first of them is shown; the rest show their progress on their buttons and in the tray.
    const revealed = new Set();
    for (const runId of runsToReveal.current) {
      const run = runs.find(run => run.id === runId);
      if (!run || (revealHold.current.get(run.nodeId) || 0) > Date.now()) continue;
      runsToReveal.current.delete(runId);
      if (!busy(run) || revealed.has(run.nodeId)) continue;
      const target = view.nodes.find(node => node.id === run.outputIds?.[0]) || view.nodes.find(node => node.type === 'pending' && node.data.runId === runId);
      if (!target || target.hidden) continue;
      const prompt = view.nodes.find(node => node.id === run.nodeId && !node.hidden);
      revealed.add(run.nodeId);
      revealCreated(target, prompt);
    }
  });
  // Gestures stop at 0.15 (light cards), but never before the zoom that shows the whole page, as opening the board does.
  const minZoom = useMemo(() => {
    const box = canvasElement.current?.getBoundingClientRect(), [[left, top], [right, bottom]] = boardExtent(displayed, measureView(viewCache.current), 0);
    if (!box?.width || right <= left) return .15;
    const fit = Math.min(box.width / ((right - left) * 1.36), box.height / ((bottom - top) * 1.36));
    return Math.max(fitFloor, Math.min(.15, fit * .9));
  }, [displayed]);
  const inputMemo = useRef(null);
  const inputs = useMemo(() => inputMemo.current = inputCounts(nodes, edges, inputMemo.current), [nodes, edges]);
  const imageIds = useMemo(() => new Set(nodes.filter(node => node.type === 'image').map(node => node.id)), [inputs.counts]);
  // While prompts are selected, the connections from their images show the numbers their text uses (edge-numbers.mjs).
  const videoIds = useMemo(() => new Set(nodes.filter(node => node.type === 'video').map(node => node.id)), [nodes]);
  const videoPromptIds = useMemo(() => new Set(nodes.filter(isVideo).map(node => node.id)), [nodes]);
  const numberedPrompts = useMemo(() => JSON.stringify(scoped.nodes.filter(node => node.selected && node.type === 'text' && (!node.data.task || node.data.task === describeTask || isVideo(node))).map(node => node.id)), [scoped.nodes]);
  // The page's lists are rebuilt on every keystroke and drag frame, so unchanged labels keep the previous Map, and a
  // numbered connection keeps its object while its label stays, or every edge would re-render.
  const numberedMemo = useRef(noNumbers), numberedViews = useRef(new WeakMap());
  const numbered = useMemo(() => {
    const prompts = JSON.parse(numberedPrompts), shown = prompts.length && new Map(view.edges.map(edge => [edge.id, edge]));
    // A drawn line is its shown source (a folded group); hidden ones are none.
    const lineOf = edge => { const line = shown.get(edge.id); return !line || line.hidden ? null : line.source; };
    const next = prompts.length ? connectionNumbers(scoped.edges, prompts, (id, prompt) => imageIds.has(id) || (videoPromptIds.has(prompt) && videoIds.has(id)), lineOf) : noNumbers, last = numberedMemo.current;
    return next.size === last.size && [...next].every(([id, label]) => last.get(id) === label) ? last : numberedMemo.current = next;
  }, [numberedPrompts, scoped.edges, view.edges, imageIds, videoIds, videoPromptIds]);
  const numberedView = (edge, number) => {
    const saved = numberedViews.current.get(edge);
    if (saved?.number === number) return saved.view;
    const view = { ...edge, type: 'numbered', data: { ...edge.data, number } };
    numberedViews.current.set(edge, { number, view });
    return view;
  };
  // A new connection animates for 300 ms; otherwise the edge list keeps its identity and React Flow skips it.
  const viewEdges = useMemo(() => effects.edges.size || numbered.size ? view.edges.map(edge => effects.edges.has(edge.id) ? { ...edge, type: 'feedback', className: 'feedback-edge' }
    : numbered.has(edge.id) && !edge.hidden ? numberedView(edge, numbered.get(edge.id)) : edge) : view.edges, [view.edges, effects.edges, numbered]);
  // The overview draws every card and connection itself; React Flow keeps the cards, hidden, for selecting and moving.
  const hiddenViews = useRef(new WeakMap()), hiddenNodes = nodes => nodes.map(node => {
    if (node.hidden) return node;
    let copy = hiddenViews.current.get(node);
    if (!copy) hiddenViews.current.set(node, copy = { ...node, hidden: true });
    return copy;
  });
  pageView.current = view;
  const flowEdges = useMemo(() => overview ? noEdges : view.copies.length ? [...viewEdges, ...view.copies] : viewEdges, [overview, viewEdges, view.copies]);
  // An Alt-drag copy looks picked up, as the card under the pointer does in a plain drag (duplicate-drag.css).
  const flowNodes = useMemo(() => overview ? hiddenNodes(view.nodes) : dragCopy ? view.nodes.map(node => node.id === dragCopy ? { ...node, className: node.className ? `${node.className} dragging drag-copy` : 'dragging drag-copy' } : node) : view.nodes, [overview, view.nodes, dragCopy]);
  const fitNodes = useMemo(() => view.nodes.filter(node => node.selected && !node.hidden), [view.nodes]);
  const compareImages = useMemo(() => fitNodes.filter(node => node.type === 'image' && node.data.asset), [fitNodes]);
  const canCompare = compareImages.length >= 2;
  useEffect(() => { if (!canCompare) setComparing(false); }, [canCompare]);
  useEffect(() => { if (loaded && modelView && !nodes.some(node => node.id === modelView.id && node.type === 'model')) setModelView(null); }, [loaded, nodes, modelView]);
  const viewNode = viewId ? nodes.find(node => node.id === viewId && node.type === 'image') : undefined;
  const viewRun = runs.find(run => run.id === viewNode?.data.runId);
  const viewInputs = viewRun?.snapshot?.filter(node => node.id !== viewRun.nodeId) || [];
  // Cloud runs list their images instead of a snapshot; older ones list nothing, and nothing is guessed for them.
  const viewRunInputs = cloud ? runInputList(viewRun) : undefined;
  // An image with an SVG can be looked at as its picture, the SVG itself or the SVG's outlines. Vectorize results open on
  // the SVG; other pictures with one (Nano Banana's layered SVG) open on the picture.
  const viewSvg = viewNode?.data.svg?.asset, [viewMode, setViewMode] = useState({ id: null, mode: 'image' }), [svgSource, setSvgSource] = useState(null);
  const shownMode = !viewSvg ? 'image' : viewMode.id === viewNode.id ? viewMode.mode : viewRun?.task === 'vectorize' ? 'svg' : 'image';
  useEffect(() => {
    if (!viewSvg || svgSource?.asset === viewSvg) return;
    let live = true;
    fetch(assetUrl(viewSvg)).then(response => response.ok ? response.text() : null).catch(() => null).then(text => { if (live) setSvgSource({ asset: viewSvg, text }); });
    return () => { live = false; };
  }, [viewSvg, svgSource?.asset]);
  const svgText = viewSvg && svgSource?.asset === viewSvg ? svgSource.text : null;
  const outlineUrl = useMemo(() => { const text = svgText && outlineSvg(svgText); return text ? URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' })) : null; }, [svgText]);
  useEffect(() => () => { if (outlineUrl) URL.revokeObjectURL(outlineUrl); }, [outlineUrl]);
  const viewInfo = viewNode && imageInfo(viewNode, runs, { ...(viewSize?.asset === viewNode.data.asset ? viewSize : viewNode.data.pixels), ...(svgText ? { svgShapes: svgShapeCount(svgText) } : {}) });
  const viewSlides = useMemo(() => viewNode ? slideshowOf(groups, new Map(nodes.map(node => [node.id, node])), viewNode.id) : null, [viewNode, groups, nodes]);
  // Paging a slideshow fullscreen moves its card on the canvas too; the zoom hint is not repeated on every image.
  const [viewPaged, setViewPaged] = useState(false);
  useEffect(() => { if (!viewId) setViewPaged(false); }, [viewId]);
  const stepView = step => {
    if (!viewSlides) return;
    const { group, images, index } = viewSlides, next = images[(index + step + images.length) % images.length];
    setViewPaged(true); setViewId(next.id); showSlide(group.id, step, next.id);
  };
  // The neighbours load ahead, so the next image is there when the arrow is pressed.
  const viewNeighbours = viewSlides ? [1, -1].map(step => viewSlides.images[(viewSlides.index + step + viewSlides.images.length) % viewSlides.images.length].data.asset).join('\n') : '';
  useEffect(() => {
    new Set(viewNeighbours.split('\n').filter(Boolean)).forEach(asset => {
      const image = new Image(); image.referrerPolicy = 'no-referrer'; if (hosted) image.crossOrigin = 'anonymous'; image.src = assetUrl(asset);
    });
  }, [viewNeighbours]);
  const { selectedCount, canGroup } = useMemo(() => {
    const selectedNodes = scoped.nodes.filter(n => n.selected), ids = new Set(selectedNodes.map(node => node.id));
    return { selectedCount: selectedNodes.length + scoped.groups.filter(group => group.selected).length + scoped.sections.filter(section => section.selected).length, canGroup: selectedNodes.length >= 2 && !groups.some(group => group.selected || group.nodeIds.some(id => ids.has(id))) };
  }, [scoped, groups]);
  const lookups = useMemo(() => runLookups(runs), [runs]);
  // Images saved from a 3D model: they need an input point for the model's connection, as generated images do.
  // Derived images need an input point even when their run history is missing.
  const modelViewIds = useMemo(() => { const models = new Set(nodes.filter(node => node.type === 'model' || [splitTask, vectorizeTask].includes(node.data?.task)).map(node => node.id)); return new Set(edges.filter(edge => models.has(edge.source)).map(edge => edge.target)); }, [nodes, edges]);
  const runPage = pageResolver(pages), pageNames = new Map(pages.map(page => [page.id, page.name]));
  const crowded = useMemo(() => scoped.nodes.reduce((count, node) => count + (node.type === 'image'), 0) > 600, [scoped.nodes]);
  const edgesChanged = changes => { changes = changes.filter(change => !['pending-edge', 'link-over'].includes(flow.getEdge(change.id)?.className)); if (!changes.length || mcpLocked.current) return; putEdges(current => applyEdgeChanges(changes, current)); if (marquee.current?.ids) boxSelect(); if (changes.some(c => c.type !== 'select')) markDirty(); };
  const connectStart = (_, params) => {
    if (mcpLocked.current) return;
    const source = slideSource(params.nodeId);
    connecting.current = true; connectBatch.current = params.handleType === 'source' ? selectedBatch(source) : null;
    setConnectionType(nodeRef.current.find(n => n.id === source)?.type || 'text');
  };
  const nodeDragStart = (event, node, dragged = [node]) => {
    if (mcpLocked.current) return;
    nodeDragged.current = true;
    if (shiftGrab.current === node.id) flowStore.getState().addSelectedNodes([node.id]);
    effects.dragStart(event, node); moving.current = true; const snapshot = checkpoint();
    const sectionIds = dragged.filter(item => item.type === 'section').map(item => item.id);
    sectionMoves.current.clear();
    if (sectionIds.length) captureMove(sectionIds);
    beginDrag(event, node, dragged, snapshot);
  };
  const nodeDrag = (event, node, dragged = [node]) => {
    if (mcpLocked.current) return;
    const session = dragSession.current;
    if (session) {
      session.last = new Map(dragged.map(item => [item.id, item.position]));
      // A pointer event carries the keys held, so an Alt press or release the window missed still counts. Auto-pan repeats
      // the last event, whose keys may be older than a key press since.
      if (event !== session.event) { session.event = event; toggleCopies(duplicateGesture(event)); }
      if (session.cancelled) return;
      const copy = session.copies?.map.get(node.id);
      if (copy) node = { ...node, id: copy };
    }
    effects.dragMove(event, node);
  };
  const moveStart = event => {
    moving.current = true;
    if (event) viewerMoved.current = true;
    // A canvas gesture keeps ownership when the pointer crosses an editor.
    if (document.activeElement?.matches('.text-node textarea')) document.activeElement.blur();
  };
  // Glides to where a teammate is: their pointer, or the middle of what they see, switching page first if needed.
  // Moves the canvas to a teammate: where their pointer is, else the middle of what they see, else (for someone who called
  // and has since gone quiet) where they were when they called. Returns where this person was, for Back.
  const followPeer = (peerId, called) => {
    const peer = cloudSession.cursorStore.get().find(item => item.id === peerId), live = peer?.cursor || peer?.view;
    if (!peer && !called) return null;
    const known = Number.isFinite(live?.x) && Number.isFinite(live?.y), spot = known ? live : called?.spot, page = known ? peer.page : called?.page;
    if (!Number.isFinite(spot?.x) || !Number.isFinite(spot?.y)) { inform(t('{name} isn’t looking at the board right now.', { name: peer?.user.name || called.name }), 'peer_not_looking'); return null; }
    const previous = { page: activePageRef.current, viewport: flow.getViewport() };
    showPage(page, { restoreView: false });
    flow.setCenter(spot.x, spot.y, { zoom: flow.getZoom(), duration: 900 });
    return { previous, spot: { x: spot.x, y: spot.y }, page: resolvePage(pagesRef.current, page) };
  };
  const returnTo = ({ page, viewport }) => { showPage(page, { restoreView: false }); flow.setViewport(viewport, { duration: 700 }); };
  const chatNode = nodeId => {
    if (!nodeRef.current.some(item => item.id === nodeId)) return;
    focusNode(nodeId, 'chat');
    const node = nodeRef.current.find(item => item.id === nodeId), page = nodePage(node, pagesRef.current);
    const size = measureView(viewCache.current)(node), spot = { x: node.position.x + size.width / 2, y: node.position.y + size.height / 2 };
    cloudSession.ping({ ...spot, page, color: cloudSession.user.color || '#6b6e89' });
  };
  useEffect(() => { if (cloudSession?.connection === 'live') { shareView(flow.getViewport()); window.dispatchEvent(new Event('concept-graph-reconnected')); } }, [cloudSession?.connection]);
  const shareView = viewport => {
    const box = canvasElement.current?.getBoundingClientRect();
    if (cloudSession && box?.width) cloudSession.view?.({ x: (box.width / 2 - viewport.x) / viewport.zoom, y: (box.height / 2 - viewport.y) / viewport.zoom });
  };
  const moveEnd = (_, next) => {
    shareView(next);
    moving.current = false; if (mcpLocked.current) return;
    if (openingViewDone.current) { pagePreference.current.viewports[activePageRef.current] = next; rememberPage(); }
    // The board's saved viewport remains the first page's fallback.
    if (activePageRef.current === defaultPageId) { viewport.current = next; if (loaded && !cloud) markDirty(); }
  };
  // Cards and React Flow get functions that never change identity and always run the latest code, so an editor render
  // re-renders no card by itself; changing values reach cards through the canvas store below.
  const latest = useRef(null);
  const rename = value => { if (value === null || !readOnlyRef.current) setRenaming(value); };
  latest.current = { selectObject: nodeId => editImage(nodeId, 'select'), cropImage: nodeId => editImage(nodeId, 'crop'), maskImage: nodeId => editImage(nodeId, 'mask'), resizeImage: nodeId => editImage(nodeId, 'resize'), splitImage, restoreImageSize, removeMask, renameGroup: rename, renameSection: rename, editGroup, editSection, unwrapSection, wrapInSection, sectionResizeStart, sectionResizeEnd, editAnnotation, discardText, removeNode: nodeId => removeNodes([nodeId]), resetImageWidth: nodeId => { if (mcpLocked.current || readOnlyRef.current || nodeRef.current.find(node => node.id === nodeId)?.data.width === undefined) return; checkpoint(); putNodes(current => current.map(node => { if (node.id !== nodeId) return node; const { width, ...data } = node.data; return { ...node, data }; })); markDirty(); }, fixReadiness, promptFrom, describeImage: imageId => addDescribe([imageId]), upscaleImage: imageId => addUpscale([imageId]), model3dImage: imageId => addModel3d([imageId]), videoImage: imageId => addVideo([imageId]), setVideo, setVideoSpeed, setVideoRole, disconnectVideo, learnVideoMetadata, setModeler, setModel3d, setMeshView, disconnectModel3d: disconnectVideo, splitGridImage: imageId => addSplit([imageId]), extractImage: imageId => addImageTask(extractTask, [imageId]), vectorizeImage: imageId => addImageTask(vectorizeTask, [imageId]), layersImage: imageId => addImageTask(layersTask, [imageId]), poseImage: imageId => addImageTask(poseTask, [imageId]), controlnetImage: imageId => addImageTask(controlnetTask, [imageId]), setExtract, setVectorize, setImageControl, setControlWeight:(id, source, weight) => setControlInput(id, source, 'controlWeights', weight), setControlRole:(id, source, role) => setControlInput(id, source, 'controlRoles', role), openSkeleton, setSplit, disconnectSplit: disconnectVideo, setRetopo, retopoModel: modelId => addRetopo([modelId]), convertModel: cloud ? convertModel : undefined, setMeshyTool, meshyToolModel: modelId => addMeshyTool([modelId]), setMocap, mocapVideo: videoId => addMocap([videoId]), saveModelView, turnModel, focusModelSource: id => { const source = nodeRef.current.find(node => node.id === id && ['image', 'video'].includes(node.type)); if (source) { setModelView(null); focusNode(id, source.type); } }, openModel: (id, orbit) => setModelView({ id, orbit }), setUpscale, openRunDetails, checkpoint, cancelCaption, copyImage, copyNodeId,
    // The card's Download saves the image as shown, at full size: a resized copy's original, never the smaller copy.
    downloadNodeImage: nodeId => { const node = nodeRef.current.find(item => item.id === nodeId && item.type === 'image'); if (node?.data.asset) downloadImage(downloadAsset(node), imageName(node)); },
    hasNodeSvg: id => !!nodeRef.current.find(node => node.id === id)?.data.svg?.asset,
    downloadNodeSvg: id => { const node = nodeRef.current.find(node => node.id === id); if (node?.data.svg?.asset) downloadImage(node.data.svg.asset, imageName(node)); },
    downloadImages, downloadCount: id => imagesToDownload(id).length, arrange, duplicateNode, saveTemplateFromNode, switchTemplate, setVariable, setGenerator, requestAccess, setGenerationSettings, clearFocus: () => setFocusId(null), followPeer, returnTo, setVariants, setPromptHeight, setArrowEnd, learnAspect: (asset, aspect) => setLearnedAspects(current => Math.abs((current.get(asset) || 0) - aspect) < .005 ? current : new Map(current).set(asset, aspect)), toggleNodeCollapsed, toggleGroup, ungroup, toggleSlideshow, showSlide,
    chatNode, focusNode, copyNodeLink, showPage,
    editText: (nodeId, text) => { if (mcpLocked.current) return; putNodesSoon(current => current.map(node => node.id === nodeId ? { ...node, data: { ...node.data, text } } : node)); markDirty(); },
    editCaption: (nodeId, caption) => { if (mcpLocked.current) return; putNodesSoon(current => current.map(node => node.id === nodeId ? { ...node, data: { ...node.data, caption } } : node)); markDirty(); },
    run, cancel, showRun, view: openSkeleton, viewTemplate: setTemplateDetails, fire: (...args) => effects.fire(...args), outputReady: nodeId => effects.outputReady(nodeId), outputFailed: nodeId => effects.outputFailed(nodeId),
    nodesChanged, edgesChanged, connect, connectStart, connectEnd, connectionLines, nodeDragStart, nodeDrag, nodeDragStopped, moveStart, moveEnd, paneClick: event => { setViewId(null); if (overviewRef.current) overviewClick(event); },
    marqueeDown, shiftTextClick, nodeClick, marqueeEnd: () => { marquee.current = null; } };
  const historyPeople = useMemo(() => peopleInHistory(runs), [runs]), { person: historyPerson, runs: historyRuns } = runsBy(runs, historyPeople, historyBy);
  const videoInputs = useMemo(() => new Map(nodes.filter(isVideo).map(node => [node.id, videoConnectionInputs(nodes, edges, node.id)])), [nodes, edges]);
  // Models feeding each Retopology node, in connection order.
  const retopoInputs = useMemo(() => {
    const byId = new Map(nodes.map(node => [node.id, node]));
    return new Map(nodes.filter(isRetopo).map(node => [node.id, connectedSources(edges, node.id).map(source => byId.get(source)).filter(source => source?.type === 'model')
      .map((source, index) => ({ nodeId: source.id, asset: source.data.asset, poster: source.data.poster, label: source.data.name, number: index + 1 }))]));
  }, [nodes, edges]);
  // The model and images feeding each Meshy tools node, in connection order, as graph.mjs runInputs reads them.
  const meshyToolInputs = useMemo(() => {
    const byId = new Map(nodes.map(node => [node.id, node]));
    return new Map(nodes.filter(isMeshyTool).map(node => {
      const sources = connectedSources(edges, node.id).map(source => byId.get(source));
      return [node.id, { models: sources.filter(source => source?.type === 'model').map(source => ({ ...modelSource(source), model: true })),
        images: sources.filter(source => source?.type === 'image').map(source => ({ nodeId: source.id, asset: source.data.asset, label: imageName(source) })) }];
    }));
  }, [nodes, edges]);
  // The video feeding each Mocap node (a node takes one; extra ones show as an issue on the card).
  const mocapInputs = useMemo(() => {
    const byId = new Map(nodes.map(node => [node.id, node]));
    return new Map(nodes.filter(isMocap).map(node => [node.id, connectedSources(edges, node.id).map(source => byId.get(source)).filter(source => source?.type === 'video')
      .map((source, index) => ({ ...videoSource(source), number: index + 1 }))]));
  }, [nodes, edges]);
  // Images feeding each 3D node, in the order the run numbers them (graph.mjs runInputs).
  const model3dInputs = useMemo(() => {
    const byId = new Map(nodes.map(node => [node.id, node]));
    return new Map(nodes.filter(node => node.type === 'text' && node.data?.task === model3dTask).map(node => [node.id, connectedSources(edges, node.id).map(source => byId.get(source)).filter(source => source?.type === 'image')
      .map((source, index) => { const { mask, ...image } = imageReference(source); return { ...image, number: index + 1 }; })]));
  }, [nodes, edges]);
  // Images feeding each Split grid node, numbered in connection order, with their shape for the card's grid preview.
  const splitInputs = useMemo(() => {
    const byId = new Map(nodes.map(node => [node.id, node]));
    return new Map(nodes.filter(node => node.type === 'text' && node.data?.task === splitTask).map(node => [node.id, connectedSources(edges, node.id).map(source => byId.get(source)).filter(source => source?.type === 'image')
      .map((source, index) => { const { mask, ...image } = imageReference(source); return { ...image, aspect: source.data.aspect || (source.data.pixels ? pixelAspect(source.data.pixels) : 1), number: index + 1 }; })]));
  }, [nodes, edges]);
  // Images feeding Extract, Pose and ControlNet, numbered in connection order.
  const extractInputs = useMemo(() => {
    const byId = new Map(nodes.map(node => [node.id, node]));
    return new Map(nodes.filter(node => node.type === 'text' && ([extractTask, vectorizeTask, layersTask].includes(node.data?.task) || isImageControl(node))).map(node => [node.id, connectedSources(edges, node.id).map(source => byId.get(source)).filter(source => source?.type === 'image')
      .map((source, index) => { const { mask, ...image } = imageReference(source); return { ...image, pixels: source.data.pixels, mapKind: preparedMapKind(source.data), fromPose: lookups.runById.get(source.data.runId)?.task === poseTask, number: index + 1 }; })]));
  }, [nodes, edges, lookups.runById]);
  const upscaleSources = useMemo(() => {
    const targets = new Set(nodes.filter(node => node.data?.task === upscaleTask).map(node => node.id));
    const assets = new Map(nodes.filter(node => node.type === 'image' && /\.(png|webp|gif)$/.test(node.data.asset)).map(node => [node.id, node.data.asset]));
    const sources = new Map();
    for (const { source, target } of edges) {
      const asset = assets.get(source);
      if (asset && targets.has(target)) sources.set(target, [...(sources.get(target) || []), asset]);
    }
    return new Map([...sources].map(([id, assets]) => [id, [...new Set(assets)].sort().join(' ')]));
  }, [nodes, edges]);
  const canvasState = { canSelectObject, upscaleSources, videoInputs, model3dInputs, retopoInputs, meshyToolInputs, mocapInputs, mocapReady: mocap.ready, mocapNote: mocap.note, videoIds, splitInputs, extractInputs, imageControl, splitting, videoReady: video.ready, videoNote: video.note, imageIds, modelViewIds, latestRun: lookups.latestRun, modelRuns: lookups.modelRuns, activeNodes: lookups.activeNodes, nanoKnown: !!cloudSession?.nano, codexReady: codexReadiness.key === 'ready', runById: lookups.runById, now, starting, focusId, focusControl, highlight, renaming, readinessKey: readiness.key, readinessAction: readiness.action,
    nanoSelectable: nano.selectable, nanoReady: nano.ready, nanoNote: nano.note, nanoShort: nano.short, nanoRequestable: nano.requestable, nanoBudget: nano.budget, falReady: nano.fal, model3dReady: model3d.ready, model3dNote: model3d.note, extractReady: extract.ready, extractNote: extract.note, vectorizeReady: vectorize.ready, vectorizeNote: vectorize.note, model3dTripo: cloudSession?.nano?.model3d?.tripo === true, model3dMeshy: cloudSession?.nano?.model3d?.meshy === true, gptSelectable: gpt.selectable, gptReady: gpt.ready, gptNote: gpt.note, gptShort: gpt.short, gptBudget: gpt.budget, userName: cloudSession?.user?.name, inputs: inputs.counts, templates, readOnly, effectNodes: effects.nodes, pending: effects.pending, pendingIds: [...effects.pending.keys()].join(' '), crowded, waitingVideos: waiting.enabled, reducedMotion: waiting.reducedMotion };
  const [canvasStore] = useState(() => createCanvasStore({ detail: 'full', ...canvasState }));
  const [canvas] = useState(() => ({ ...latestCommands(latest), store: canvasStore, dictationLanguage, upscale: cloud, extract: cloud, imageEditing: cloud, model3d: cloud, video: cloud, nodeLinks: !!cloudSession }));
  useLayoutEffect(() => { canvasStore.update(canvasState); });
  const flowStore = useStoreApi();
  // Zoom reaches the canvas as a CSS variable (group titles) and a detail bucket (card variants), without rendering anything.
  // The canvas element can mount after the first viewport, so it is also brought up to date when it appears.
  const showZoom = element => { if (!element) return; element.style.setProperty('--zoom', flowStore.getState().transform[2]); element.dataset.detail = canvasStore.get().detail; };
  const canvasRef = useCallback(element => { canvasElement.current = element; showZoom(element); }, []);
  useLayoutEffect(() => {
    let zoom;
    const follow = ({ transform: [, , next] }) => {
      if (next === zoom) return;
      zoom = next;
      canvasStore.update({ detail: detailLevel(next, canvasStore.get().detail) });
      showZoom(canvasElement.current);
    };
    follow(flowStore.getState());
    return flowStore.subscribe(follow);
  }, []);
  // Going into the overview hides the cards before React Flow draws a frame with all of them on screen.
  const pageSize = useRef(0); pageSize.current = displayed.nodes.length;
  const checkOverview = useRef(null);
  useLayoutEffect(() => {
    let timer = 0;
    const check = resting => {
      const next = overviewAt(pageSize.current, flowStore.getState().transform[2], overviewRef.current, resting);
      if (next === overviewRef.current) return;
      overviewRef.current = next; setOverview(next);
      if (next) { flowStore.getState().setEdges(noEdges); flowStore.getState().setNodes(hiddenNodes(pageView.current.nodes)); }
    };
    checkOverview.current = check; check(true);
    const stop = flowStore.subscribe((state, before) => {
      if (state.transform[2] === before.transform[2]) return;
      check(false); clearTimeout(timer);
      if (overviewRef.current) timer = setTimeout(check, 140, true);
    });
    return () => { stop(); clearTimeout(timer); };
  }, []);
  useLayoutEffect(() => { checkOverview.current(true); }, [displayed.nodes.length]);
  // While the selection box is out, the board selects what it touches (see marqueeDown).
  useLayoutEffect(() => flowStore.subscribe(({ userSelectionActive, userSelectionRect: box, transform: [x, y, zoom], nodeLookup }, previous) => {
    if (!userSelectionActive || !box || box === previous.userSelectionRect || !marquee.current || mcpLocked.current) return;
    const area = { x: (box.x - x) / zoom, y: (box.y - y) / zoom, width: box.width / zoom, height: box.height / zoom };
    const touched = boxTouches(overviewRef.current ? pageView.current.nodes : nodeLookup.values(), area, { x: box.startX, y: box.startY });
    // Connections it crosses, by the curves on screen: the box is in view, so every connection through it is drawn.
    for (const element of canvasElement.current?.querySelectorAll('.react-flow__edge[data-id]') || []) {
      if (element.classList.contains('pending-edge') || element.classList.contains('link-over')) continue;
      const curve = curveOf(element.querySelector('.react-flow__edge-path')?.getAttribute('d'));
      if (curve && curveTouches(curve, area)) touched.add(element.dataset.id);
    }
    marquee.current.ids = boxSelection(touched, marquee.current.base);
    boxSelect();
  }), []);
  // An output that lands off screen, inside a folded group or on a far zoomed-out crowded board is never drawn,
  // so its arrival cannot wait for the image to decode.
  useEffect(() => {
    if (!effects.pending.size) return;
    const viewport = flow.getViewport(), { width, height } = flowStore.getState(), far = crowded && canvasStore.get().detail === 'tiny';
    for (const node of view.nodes) if (effects.pending.has(node.id) && (far || overviewRef.current || node.hidden || outsideViewport(node, viewport, width, height))) effects.outputReady(node.id);
  });
  const connectionLineStyle = useMemo(() => ({ stroke: connectionColor(connectionType), strokeWidth: 2 }), [connectionType]);

  const blockWhenLocked = event => { if (mcpLocked.current) { event.preventDefault(); event.stopPropagation(); } };
  return <CanvasContext.Provider value={canvas}><div className="app-shell" data-cloud={cloud || undefined} data-view-only={readOnly || undefined} inert={mcpBusy || pairing || !!imageEdit || help === 'shortcuts' || help === 'whats_new' ? true : undefined} aria-busy={mcpBusy} onKeyDownCapture={blockWhenLocked} onClickCapture={blockWhenLocked} onDropCapture={blockWhenLocked} onInputCapture={blockWhenLocked} onBeforeInputCapture={blockWhenLocked} onPointerDownCapture={blockWhenLocked} onWheelCapture={blockWhenLocked} onPasteCapture={blockWhenLocked}>
    <style>{pendingPulseKeyframes}</style>
    <header className="app-header" data-analytics-area="top-bar">
      {cloud ? <button type="button" className="brand brand-home" data-tooltip={t('All boards')} aria-label={t('Concept Graph: all boards')} onClick={() => cloudSession.home()}><img src="/favicon.svg" alt=""/></button> : <div className="brand"><img src="/favicon.svg" alt="Concept Graph"/></div>}
      <BoardMenu board={currentBoard} boards={boards} disabled={switching || !!transfer || uploading || !!starting || !loaded} canManage={canRename}
        onSelect={changeBoard} onHome={cloud ? () => cloudSession.home() : undefined}
        onCreate={() => { setNameDraft(''); setBoardForm('create'); }}
        onRename={() => { originalBoardName.current = currentBoard?.name || ''; setNameDraft(originalBoardName.current); setBoardForm('rename'); }}
        onDelete={() => { setDeleteName(''); setBoardForm('delete'); }}
        onHistory={cloud ? cloudSession.openHistory : undefined} buttonRef={boardMenuButton}
        onExport={!cloud ? exportBoard : undefined} onImport={!cloud ? () => boardFileInput.current.click() : undefined}/>
      {/* The connection or save state shows only while something is off (connecting, offline, saving); all well, it stays quiet. */}
      <div className="save-state">{!(cloud ? cloudSession.connection === 'live' : saved === 'All changes saved' && !transfer && !switching) && <><span className="saving-dot"/><span className="save-label">{cloud ? cloudSession.connection === 'offline' ? t('Offline · edits kept in this tab') : t('Connecting…') : transfer === 'export' ? t('Exporting board…') : transfer === 'import' ? t('Importing board…') : switching ? t('Switching board…') : t(saved)}</span></>}{readOnly && <span className="view-only-badge">{t('View only')}</span>}</div>
      <div className="header-right">{cloudSession?.toolbar}<i className="header-divider" aria-hidden="true"/>
        <GenerationControl required={codexRequired} status={status} version={limitsVersion} readiness={readiness} helperNeeded={helperNeeded} paired={!helperOffline && (cloud ? cloudSession.paired : !!helperSession?.paired)} effects={effects}
          onSetup={openHelper} onDownloads={openHelperDownloads} onFix={fixReadiness} onDisconnect={cloudSession ? () => cloudSession.unpair(false) : null} loginBusy={loginBusy}
          onCheck={desktopMode && status.connected && !status.signedIn ? startLogin : checkCodex} desktopMode={desktopMode}
          sharing={cloudSession?.generationSharing} siteStatus={cloudSession?.nano} onAgentConnect={(desktopMode || cloud) ? () => setAgentConnect(true) : null}/>
        <Preferences analytics={cloud} videos={cloud} theme={theme} setTheme={setTheme} sounds={effects.sounds} toggleSounds={effects.toggleSounds} waiting={waiting} beforeSwitch={() => cloud ? syncCloud() : saveNow()} onOpenChange={setPreferencesOpen}/>
        <HelpMenu item={help} onOpen={openHelp} onClose={() => setHelp(null)} returnFocus={helpReturnFocus} readOnly={readOnly} steps={gettingStartedSteps}/>{cloudSession?.account}
      </div>
    </header>
    {cloudSession?.panels}
    <aside className="sidebar" data-analytics-area="sidebar" inert={!!transfer || switching ? true : undefined}>

      <BoardPages pages={pages} active={activePage} peers={cloudSession?.peers || []} readOnly={readOnly} disabled={!loaded || switching || !!transfer || mcpBusy} onSelect={pageId => showPage(pageId, { push: true })} onAdd={addPage} onRename={renamePage} onDelete={requestPageDelete}/>
      <div className="sidebar-tabs"><button data-tooltip={t('Show creation tools')} className={tab === 'canvas' ? 'active' : ''} onClick={() => setTab('canvas')}>{t('Create')}</button><button data-tooltip={t('View generation history')} className={tab === 'history' ? 'active' : ''} onClick={() => setTab('history')}>{t('History')} <small>{runs.length + runsComing}</small></button></div>
      {tab === 'canvas' ? <>{!readOnly && <div className="tool-list"><button disabled={!loaded || switching || !!transfer} data-tooltip={withShortcut(t('Add text prompt'), 'prompt.add', shortcuts, mac)} aria-label={t('Add text prompt')} className="add-prompt-tool" {...toolDrag({ kind: 'text' })} onClick={() => addText()}><span className="tool-icon text"><Icon name="text"/></span><span className="tool-name">{t('+ Add text prompt')}</span><span className="tool-short">{t('+ Text prompt')}</span>{shortcutHint('prompt.add', shortcuts, mac) && <kbd>{shortcutHint('prompt.add', shortcuts, mac)}</kbd>}</button><button disabled={!loaded || switching || !!transfer} data-tooltip={cloud ? t('Upload reference images or MP4 videos') : t('Upload reference images')} aria-label={t('Add reference image')} {...toolDrag({ kind: 'image' })} onClick={() => { imageDrop.current = null; fileInput.current.click(); }}><span className="tool-icon image"><Icon name="upload"/></span><span className="tool-name">{cloud ? t('Images or videos') : t('Images')}</span><span className="tool-short">{t('Media')}</span></button>{cloud && <button disabled={!loaded || switching || !!transfer} data-tooltip={t('Add 3D model files from your computer')} aria-label={t('Upload 3D model')} {...toolDrag({ kind: 'upload-model' })} onClick={() => { imageDrop.current = null; modelInput.current.click(); }}><span className="tool-icon describe mesh"><Icon name="upload"/></span><span className="tool-name">{t('3D models')}</span><span className="tool-short">{t('3D models')}</span></button>}<i className="tool-group-break" aria-hidden="true"/><button disabled={!loaded || switching || !!transfer} data-tooltip={t('Describe connected or selected images as text')} aria-label={t('Add describe image node')} {...toolDrag({ kind: 'describe' })} onClick={() => addDescribe()}><span className="tool-icon describe"><Icon name="describe"/></span><span className="tool-name">{t('Describe image')}</span><span className="tool-short">{t('Describe')}</span></button>{cloud && <button disabled={!loaded || switching || !!transfer} data-tooltip={t('Make larger copies of connected or selected images')} aria-label={t('Add upscale image node')} {...toolDrag({ kind: 'upscale' })} onClick={() => addUpscale()}><span className="tool-icon describe upscale"><Icon name="upscale"/></span><span className="tool-name">{t('Upscale image')}</span><span className="tool-short">{t('Upscale')}</span></button>}<button disabled={!loaded || switching || !!transfer} data-tooltip={t('Cut connected or selected images into a grid of panels')} aria-label={t('Add split grid node')} {...toolDrag({ kind: 'split' })} onClick={() => addSplit()}><span className="tool-icon describe upscale"><Icon name="split"/></span><span className="tool-name">{t('Split grid')}</span><span className="tool-short">{t('Split')}</span></button>{cloud && <button disabled={!loaded || switching || !!transfer} data-tooltip={t('Cut what you name out of connected or selected images, each into its own image')} aria-label={t('Add extract node')} {...toolDrag({ kind: 'extract' })} onClick={() => addImageTask(extractTask)}><span className="tool-icon describe upscale"><Icon name="extract"/></span><span className="tool-name">{t('Extract')}</span><span className="tool-short">{t('Extract')}</span></button>}{cloud && [[layersTask, 'Layers', 'Add Layers node'], [vectorizeTask, 'Vectorize', 'Add Vectorize node'], [poseTask, 'Preprocessor', 'Add preprocessor'], [controlnetTask, 'ControlNet', 'Add ControlNet node']].map(([task, title, label]) => <button key={task} disabled={!loaded || switching || !!transfer} data-tooltip={t(label)} aria-label={t(label)} {...toolDrag({ kind: task })} onClick={() => addImageTask(task)}><span className="tool-icon describe upscale"><Icon name={task}/></span><span className="tool-name">{t(title)}</span><span className="tool-short">{t(title)}</span></button>)}{cloud && <i className="tool-group-break" aria-hidden="true"/>}{cloud && <button disabled={!loaded || switching || !!transfer} data-tooltip={t('Turn connected or selected images into 3D models')} aria-label={t('Add 3D model node')} {...toolDrag({ kind: 'model3d' })} onClick={() => addModel3d()}><span className="tool-icon describe mesh"><Icon name="cube"/></span><span className="tool-name">{t('3D model')}</span><span className="tool-short">{t('3D')}</span></button>}{cloud && <button disabled={!loaded || switching || !!transfer} data-tooltip={t('Turn connected or selected dense 3D models into clean low-poly ones')} aria-label={t('Add Retopology node')} {...toolDrag({ kind: 'retopo' })} onClick={() => addRetopo()}><span className="tool-icon describe mesh"><Icon name="mesh"/></span><span className="tool-name">{t('Retopology')}</span><span className="tool-short">{t('Retopo')}</span></button>}{cloud && <button disabled={!loaded || switching || !!transfer} data-tooltip={t('Edit, retexture, rig or animate a connected 3D model with Meshy')} aria-label={t('Add Meshy tools node')} {...toolDrag({ kind: 'meshy-tool' })} onClick={() => addMeshyTool()}><span className="tool-icon describe mesh"><Icon name="cube"/></span><span className="tool-name">{t('Meshy tools')}</span><span className="tool-short">{t('Meshy')}</span></button>}{cloud && <i className="tool-group-break" aria-hidden="true"/>}{cloud && <button disabled={!loaded || switching || !!transfer} data-tooltip={t('Make a video from text, images or videos: MiniMax, Omni, Kling or Seedance')} aria-label={t('Add video node')} {...toolDrag({ kind: 'video' })} onClick={() => addVideo()}><span className="tool-icon describe video"><Icon name="film"/></span><span className="tool-name">{t('Video')}</span><span className="tool-short">{t('Video')}</span></button>}{cloud && <button disabled={!loaded || switching || !!transfer} data-tooltip={t('Turn a connected or selected video into a 3D animation (FBX)')} aria-label={t('Add Mocap node')} {...toolDrag({ kind: 'mocap' })} onClick={() => addMocap()}><span className="tool-icon describe mesh"><Icon name="mocap"/></span><span className="tool-name">{t('Mocap')}</span><span className="tool-short">{t('Mocap')}</span></button>}</div>}<CustomNodesCard cloud={cloud} hosted={hosted} readOnly={readOnly} disabled={!loaded || switching || !!transfer || mcpBusy} templates={templates} error={templatesError} retry={refreshTemplates} toolDrag={toolDrag} add={template => addText(undefined, '', template)} edit={template => setTemplateForm({ template })} view={setTemplateDetails} create={(source = 'sidebar') => { setTemplateInvitation(false); setTemplateForm({ template: null, source }); }} copy={() => setCopyTemplates(true)} invitation={templateInvitation && !readOnly && !modalOpen.current} dismiss={() => { if (cloud) track('tip_event', { tip: 'custom_nodes_invite', action: 'dismissed' }); recordDiscovery({ invitationSeen: true }); setTemplateInvitation(false); }} Icon={Icon}/></> : <div className="history-list">{!runs.length && <p className="empty-history">{t('Generations on this board will appear here.')}</p>}
        {historyPeople.length > 1 && <div className="history-people" role="group" aria-label={t('Show generations by')}><button type="button" aria-pressed={!historyPerson} onClick={() => setHistoryBy(null)}>{t('Everyone')}<small>{runs.length + runsComing}</small></button>
          {historyPeople.map(person => <button type="button" key={person.name} aria-pressed={historyPerson === person.name} onClick={() => setHistoryBy(person.name)}><i style={person.color ? { background: person.color } : undefined}/>{person.name}<small>{person.count}</small></button>)}</div>}
        {[...historyRuns].reverse().map(run => { const remains = !busy(run) && boardNodeIds ? runRemains(run, boardNodeIds) : null; return <HistoryItem key={run.id} run={run} now={busy(run) ? now : 0} page={pages.length > 1 ? pageNames.get(runPage(run.page)) : ''} canCancel={!readOnly && (!cloud || run.by?.name === cloudSession.user.name)} canvas={canvas} deleted={remains?.deleted || 0} nowhere={!!remains?.nowhere}/>; })}</div>}
    </aside>
    <main ref={canvasRef} data-board-tool={tool} data-overview={overview || undefined} style={{ '--laser-cursor': laserCursor(ownLaserColor) }} onClickCapture={annotationClick} onDoubleClickCapture={annotationClick} onTouchStartCapture={event => { if (toolRef.current !== 'select' && event.target.closest('.react-flow')) event.stopPropagation(); }} onPointerDownCapture={annotationDown} onPointerMoveCapture={annotationMove} onPointerUpCapture={event => annotationUp(event)} onPointerCancelCapture={event => annotationUp(event, true)} onLostPointerCapture={event => annotationUp(event, true)} className={`canvas${fileOver ? ' file-drag-over' : ''}`} inert={switching || !!transfer || !loaded ? true : undefined} onPointerMove={event => { mouse.current = { x: event.clientX, y: event.clientY }; mouseInside.current = true; cloudSession?.pointer(flow.screenToFlowPosition(mouse.current)); }} onPointerLeave={() => { mouseInside.current = false; cloudSession?.pointer(null); }} onDragOver={event => { event.preventDefault(); if (mcpLocked.current || readOnly) return; const types = [...event.dataTransfer.types]; if (types.includes(toolType)) event.dataTransfer.dropEffect = 'copy'; else if (types.includes('Files')) { event.dataTransfer.dropEffect = 'copy'; setFileOver(true); } }} onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFileOver(false); }} onDrop={event => { event.preventDefault(); setFileOver(false); if (mcpLocked.current || readOnly) return; const position = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }); if ([...event.dataTransfer.types].includes(toolType)) dropTool(event.dataTransfer.getData(toolType), position, event.target); else addFiles([...event.dataTransfer.files], position); }}>
      <div className="canvas-top">{loaded && <GenerationTray launching={!!starting} runs={runs} user={cloudSession?.user} viewer={viewer} onCancel={cancel} onFocus={showRun} onHistory={() => setTab('history')}/>}</div>
      <ReactFlow nodes={flowNodes} edges={flowEdges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} onlyRenderVisibleElements elevateNodesOnSelect={false} onNodesChange={canvas.nodesChanged} onEdgesChange={canvas.edgesChanged} onConnect={canvas.connect} onConnectStart={canvas.connectStart} onConnectEnd={canvas.connectEnd} connectionLineStyle={connectionLineStyle} connectionLineComponent={ConnectionLine} connectionRadius={connectionRadius} onNodeDragStart={canvas.nodeDragStart} onNodeDrag={canvas.nodeDrag} onNodeDragStop={canvas.nodeDragStopped} onMoveStart={canvas.moveStart} onMoveEnd={canvas.moveEnd} onPaneClick={canvas.paneClick} zoomOnDoubleClick={tool === 'select'} nodesDraggable={tool === 'select' && !readOnly} nodesConnectable={tool === 'select' && !readOnly} elementsSelectable={tool === 'select'} defaultEdgeOptions={defaultEdgeOptions} translateExtent={extent} minZoom={minZoom} maxZoom={2} deleteKeyCode={null} panOnScroll selectionOnDrag={tool === 'select'} selectionMode={SelectionMode.Partial} panOnDrag={panButtons} selectionKeyCode={null} multiSelectionKeyCode={multiSelectKeys} onNodeClick={canvas.nodeClick} onPointerDownCapture={canvas.marqueeDown} onClickCapture={canvas.shiftTextClick} onPointerUp={canvas.marqueeEnd} onPointerCancel={canvas.marqueeEnd} proOptions={proOptions}>
        {!readOnly && !modalOpen.current && <CustomNodeActions node={selectedCount === 1 ? view.nodes.find(node => node.selected && !node.hidden && plainPrompt(node)) : null} tip={!discovery.used && templateTip && selectedCount === 1 ? view.nodes.find(node => node.id === templateTip.id && node.selected && !node.hidden) : null} actions={canvas} onDismiss={() => { if (cloud) track('tip_event', { tip: 'duplicate_to_custom_node', action: 'dismissed' }); setTemplateTip(null); }}/>}
        {overview ? <BoardOverview view={view} page={activePage} src={assetUrl}/> : <Background color="var(--grid)" gap={24} size={1}/>}<ConnectionNumbers/><SectionTitles sections={view.sections}/><SelectionBounds nodes={view.nodes}/><DeckAnimation page={activePage} groups={scoped.groups} nodes={view.nodes} edges={scoped.edges} links={view.edges} copies={view.copies} src={assetUrl}/>{cloudSession?.cursors(peer => resolvePage(pages, peer.page) === activePage)}<StrokePreview ref={strokePreview}/><LaserLayer ref={laserLayer}/><SectionPreview ref={sectionPreview}/>
      </ReactFlow>
      {loaded && !scoped.nodes.length && !scoped.sections.length && tool === 'select' && <div className="empty-board"><div className="empty-glyph"><Icon name="branch" size={36}/></div><span className="eyebrow">{t('ONE IDEA. MANY DIRECTIONS.')}</span>{readOnly ? <><h2>{t('This page is empty')}</h2><p>{t('You can view this board but not change it.')}</p></> : <><h2>{t('What are you imagining?')}</h2><p>{t('Describe an image, then click Generate.')}</p><button className="primary-button" onClick={() => addText()}><Icon name="plus" size={16}/> {t('Add text prompt')}</button></>}</div>}
      {readOnly && <div className="view-only-banner" role="status"><Icon name="eye" size={15}/><span><strong>{t('View only.')}</strong> {cloudSession.editRequested ? t('You asked its owner for edit access. Editing turns on here as soon as they allow it.') : t('You can look around, but you can’t edit or generate on this board.')}</span>
        {!cloudSession.editRequested && <button type="button" className="view-only-ask" disabled={askingEdit} onClick={askToEdit}>{askingEdit ? t('Sending…') : t('Ask to edit')}</button>}</div>}
      {tool === 'stamp' && <StampCursor emoji={stamps[stamp]} area={canvasElement} start={mouse.current}/>}
      {(() => {
        const own = firstPrompt.current && scoped.nodes.find(node => node.id === firstPrompt.current), step = loaded && tab === 'canvas' && !modalOpen.current && !switching && firstPromptStep({ dismissed: firstHintDismissed, readOnly, emptyBoard: !scoped.nodes.length && !scoped.sections.length, done: guide.state.done, startedRuns: guide.state.ownRuns.length, ownPrompt: own });
        return step && <FirstPromptHint step={step} anchor=".add-prompt-tool" onAdd={() => addText(undefined, '', null, {}, 'first-prompt-hint')} onShow={() => focusNode(own.id, own.data.text.trim() ? 'generate' : 'text')} onDismiss={() => { dismissFirstPromptHint(); setFirstHintDismissed(true); }}/>;
      })()}
      {!readOnly && <GettingStarted effects={effects} guide={guide} helperNeeded={helperNeeded} steps={gettingStartedSteps} onStep={gettingStartedStep} onDownloadHelper={openHelperDownloads} disabled={!loaded || switching || !!transfer}/>}
      <div className="canvas-bottom"><span className="canvas-stats">{plural(scoped.nodes.length, '{count} node', '{count} nodes')} <i/> {plural(scoped.edges.length, '{count} connection', '{count} connections')}</span>
        {(!readOnly || canCompare) && <div className="board-toolbar" data-analytics-area="bottom-toolbar" role="toolbar" aria-label={t('Board tools')}>
          {canCompare && <button type="button" className="tool-button" aria-label={t('Compare images')} data-tooltip={t('Compare images')} aria-haspopup="dialog" onClick={() => setComparing(true)}><Icon name="compare" size={21}/></button>}
          {!readOnly && <><AnnotationTools tool={tool} onTool={chooseTool} pen={pen} setPen={setPen} stickyColor={stickyColor} setStickyColor={setStickyColor} stamp={stamp} setStamp={setStamp} shape={shape} setShape={setShape} arrowColor={arrowColor} setArrowColor={setArrowColor} text={textStyle} setText={setTextStyle} drag={toolDrag}/><i className="toolbar-divider"/>
          <div className="toolbar-group"><button className="tool-button" data-tooltip={withShortcut(t('Undo'), 'edit.undo', shortcuts, mac)} aria-label={t('Undo')} onClick={() => undo()}><Icon name="undo" size={19}/></button><button className="tool-button" data-tooltip={withShortcut(t('Redo'), 'edit.redo', shortcuts, mac)} aria-label={t('Redo')} onClick={() => undo(true)}><Icon name="redo" size={19}/></button>
            <button className="tool-button" data-tooltip={canAlign ? t('Align selected nodes left to right') : t('Select nodes to align them')} aria-label={t('Auto-align selected nodes')} disabled={!canAlign} onClick={autoAlign}><Icon name="align" size={20}/></button><button className="tool-button" data-tooltip={canGroup ? withShortcut(t('Group selected nodes'), 'group.create', shortcuts, mac) : t('Select 2+ ungrouped nodes')} aria-label={t('Group selected nodes')} disabled={!canGroup} onClick={groupSelected}><Icon name="group" size={20}/></button>{selectedCount > 0 && <button className="tool-button" data-tooltip={t('Delete selected')} aria-label={t('Delete selected')} onClick={removeSelected}><Icon name="trash" size={18}/></button>}</div></>}</div>}
        <div className="zoom-controls" role="group" aria-label={t('Zoom')}><button data-tooltip={t('Zoom out')} data-analytics-repeat aria-label={t('Zoom out')} onClick={() => flow.zoomOut({ duration: 150 })}><Icon name="minus" size={18}/></button><i/><button data-tooltip={fitNodes.length ? t('Fit selected nodes in view') : t('Fit all nodes in view')} aria-label={t('Fit canvas')} onClick={() => fitView({ nodes: fitNodes.length ? fitNodes : undefined, duration: 300, padding: .2, maxZoom: 1 })}><Icon name="expand" size={17}/></button><i/><button data-tooltip={t('Zoom in')} data-analytics-repeat aria-label={t('Zoom in')} onClick={() => flow.zoomIn({ duration: 150 })}><Icon name="plus" size={18}/></button></div></div>
    </main>{cloud && <input ref={modelInput} type="file" accept={modelInputAccept} multiple hidden onChange={event => { addFiles([...event.target.files], imageDrop.current || undefined); imageDrop.current = null; event.target.value = ''; }}/>}<input ref={fileInput} type="file" accept={cloud ? "image/png,image/jpeg,image/webp,image/gif,video/mp4,.mp4" : "image/png,image/jpeg,image/webp,image/gif"} multiple hidden onChange={event => { addFiles([...event.target.files], imageDrop.current || undefined); imageDrop.current = null; event.target.value = ''; }}/>
    {!cloud && <input ref={boardFileInput} type="file" accept=".conceptgraph,.zip" aria-label={t('Board archive file')} hidden onChange={event => { const file = event.target.files[0]; event.target.value = ''; importBoard(file); }}/>}
    {boardForm === 'delete' && <div className="board-modal" data-analytics-area="dialog:Delete board" role="dialog" aria-modal="true" aria-labelledby="board-delete-title"><form onSubmit={deleteBoard}><h2 id="board-delete-title">{t('Delete “{name}”?', { name: currentBoard?.name ?? '' })}</h2>
      <p className="board-delete-warning">{cloud ? t('Nobody can open the board after this. It waits in Recently deleted on your boards page for 30 days, where you can restore it, and is then erased for good.') : t('The board, its pages and its history are removed from this computer. This can’t be undone; export it first to keep a copy.')}</p>
      <label htmlFor="board-delete-name">{t('Type the board name to confirm')}</label><input id="board-delete-name" autoFocus autoComplete="off" maxLength={80} value={deleteName} onChange={event => setDeleteName(event.target.value)} placeholder={currentBoard?.name} disabled={switching}/>
      <div><button type="button" onClick={() => setBoardForm(null)} disabled={switching}>{t('Cancel')}</button><button className="danger-button" type="submit" disabled={switching || deleteName !== currentBoard?.name}>{switching ? t('Deleting…') : t('Delete board')}</button></div></form></div>}
    {boardForm && boardForm !== 'delete' && <div className="board-modal" role="dialog" aria-modal="true" aria-label={boardForm === 'create' ? t('Create board') : t('Rename board')}><form onSubmit={submitBoard}><h2>{boardForm === 'create' ? t('New board') : t('Rename board')}</h2><label htmlFor="board-name">{t('Board name')}</label><input id="board-name" aria-label={t('Board name')} autoFocus maxLength={80} value={nameDraft} onChange={event => setNameDraft(event.target.value)} placeholder={t('A new direction')} disabled={switching}/><div><button data-tooltip={t('Cancel')} type="button" onClick={() => setBoardForm(null)} disabled={switching}>{t('Cancel')}</button><button className="primary-button" data-tooltip={boardForm === 'create' ? t('Create board') : t('Save board name')} type="submit" disabled={switching || !nameDraft.trim()}>{boardForm === 'create' ? t('Create board') : t('Save name')}</button></div></form></div>}
    {bulkDelete && <div className="board-modal" data-analytics-area="dialog:Delete items" role="dialog" aria-modal="true" aria-labelledby="bulk-delete-title" onKeyDown={event => { keepDialogFocus(event); if (event.key === 'Escape') { event.stopPropagation(); setBulkDelete(null); restoreDialogFocus(bulkDelete.returnFocus); } }}><div className="login-card page-delete-card"><h2 id="bulk-delete-title">{plural(bulkDelete.count, 'Delete {count} item?', 'Delete {count} items?')}</h2><p>{cloud ? t('You can undo this. The board’s version history also keeps a copy from just before.') : t('You can undo this.')}</p><button className="primary-button danger" type="button" autoFocus onClick={() => { const { ids } = bulkDelete; setBulkDelete(null); removeNodes(ids, true); }}>{t('Delete')}</button><button type="button" onClick={() => { setBulkDelete(null); restoreDialogFocus(bulkDelete.returnFocus); }}>{t('Cancel')}</button></div></div>}
    {pageDelete && <div className="board-modal" data-analytics-area="dialog:Delete page" role="dialog" aria-modal="true" aria-labelledby="page-delete-title" onKeyDown={event => { keepDialogFocus(event); if (event.key === 'Escape') { event.stopPropagation(); setPageDelete(null); restoreDialogFocus(pageDelete.returnFocus); } }}><div className="login-card page-delete-card"><h2 id="page-delete-title">{t('Delete “{name}”?', { name: pageDelete.name })}</h2><p>{pageDelete.count ? plural(pageDelete.count, 'Its {count} node will be deleted with it.', 'Its {count} nodes will be deleted with it.') : t('This page is empty.')} {t('Generation history and image files stay. You can undo this.')}</p><button className="primary-button danger" type="button" autoFocus onClick={() => { const { id: pageId } = pageDelete; setPageDelete(null); deletePage(pageId); }}>{t('Delete page')}</button><button type="button" onClick={() => { setPageDelete(null); restoreDialogFocus(pageDelete.returnFocus); }}>{t('Cancel')}</button></div></div>}
    {diagnosticsId && runs.find(run => run.id === diagnosticsId) && <RunDiagnostics run={runs.find(run => run.id === diagnosticsId)} loadRun={loadDiagnosticRun} returnFocus={diagnosticsReturnFocus} onClose={() => setDiagnosticsId(null)}/>}
    {copyTemplates && !readOnly && <CopyCustomNodes api={api} boardId={boardId} onClose={() => setCopyTemplates(false)} onCopied={copies => { setTemplates(current => [...current.filter(item => !copies.some(copy => copy.id === item.id)), ...copies]); templateUsed(); if (cloud) for (const copy of copies) track('template_created', { source: 'copy' }); }}/>}
    {templateForm && <TemplateEditor templates={templates} template={templateForm.template} initial={templateForm.initial || templateForm.template} onClose={() => setTemplateForm(null)} onSave={saveTemplate} onDelete={deleteTemplate} onBusyChange={setTemplateBusy}/>}
    {templateDetails && <TemplateDetails template={templateDetails} library={templates.includes(templateDetails)} onClose={() => setTemplateDetails(null)}/>}
    {agentConnect && <AgentConnect cloud={cloud} onClose={() => setAgentConnect(false)}/>}
    {installCodex && <InstallCodex onClose={() => setInstallCodex(false)} onDone={async () => {
      const next = await api('/api/status', { method: 'POST', helper: cloud });
      setStatus(next); setHelperOffline(false);
      if (!next.connected) throw new Error(next.error || t('Codex could not connect after installation.'));
      setInstallCodex(false);
      if (!next.signedIn) await startLogin();
    }}/>}
    {showSignIn && <div className="board-modal" data-analytics-area="dialog:Connect ChatGPT" role="dialog" aria-modal="true" aria-labelledby="codex-welcome-title"><div className="login-card"><h2 id="codex-welcome-title">{t('Connect your ChatGPT account')}</h2><p>{t('Sign in to generate images with your Codex account. Your boards and images stay on this computer.')}</p><button className="primary-button" type="button" disabled={loginBusy} onClick={startLogin}>{t('Sign in with ChatGPT')}</button><button type="button" disabled={loginBusy} onClick={() => setDismissSignIn(true)}>{t('Not now')}</button></div></div>}
    {login && <div className="board-modal" data-analytics-area="dialog:Sign in with ChatGPT" role="dialog" aria-modal="true" aria-labelledby="codex-login-title"><div className="login-card"><h2 id="codex-login-title">{t('Sign in with ChatGPT')}</h2><p>{t('Continue in your browser to connect your account. Return here when you finish.')}</p><a className="primary-button" href={login.authUrl} target="_blank" rel="noreferrer" referrerPolicy="no-referrer">{t('Continue in browser')}</a><button type="button" disabled={loginBusy} onClick={cancelLogin}>{t('Cancel')}</button></div></div>}
    {toast && !resizeRecovery && <div className="toast" role="status" ref={keepToastRoom}>{t(toast)}<button aria-label={t('Dismiss notification')} onClick={() => setToast('')}><Icon name="close" size={14}/></button></div>}
    {modelView && nodes.some(node => node.id === modelView.id && node.type === 'model') && <ModelDialog key={modelView.id} node={nodes.find(node => node.id === modelView.id)} orbit={modelView.orbit} assetUrl={assetUrl} onClose={() => setModelView(null)} save={saveModelView} readOnly={readOnly} Icon={Icon}/>}
    {/* The close button sits in its own strip above the scrolling details (beside the image on a wide screen, under it
        on a phone), so no text can scroll beneath it. The card is keyed by image so opening an input focuses Close again. */}
    {comparing && canCompare && <CompareImages images={compareImages} assetUrl={assetUrl} onClose={() => setComparing(false)} Icon={Icon}/>}
    {viewNode && !imageEdit && <div className="lightbox" role="dialog" aria-modal="true" aria-label={t('Image details')} onClick={() => setViewId(null)}><div className="lightbox-card" key={viewNode.id} onClick={event => event.stopPropagation()}>
      <header className="lightbox-head"><span className="eyebrow">{viewInfo.kind === 'generated' ? t('GENERATED CONCEPT') : t('UPLOADED REFERENCE')}</span><button className="lightbox-close icon-button" autoFocus aria-label={t('Close image')} onClick={() => setViewId(null)}><Icon name="close"/></button></header>
      <ZoomableImage key={viewNode.data.asset} src={shownMode === 'image' ? assetUrl(viewNode.data.asset) : shownMode === 'outline' && outlineUrl ? outlineUrl : assetUrl(viewSvg)} vector={shownMode !== 'image'} outline={shownMode === 'outline' && !!outlineUrl}
        crossOrigin={hosted ? 'anonymous' : undefined} alt={imageName(viewNode)} onLoad={shownMode === 'image' ? size => setViewSize({ asset: viewNode.data.asset, ...size }) : undefined} slides={viewSlides && { index: viewSlides.index, count: viewSlides.images.length, step: stepView }} hint={!viewPaged} Icon={Icon}
        tools={viewSvg && [['image', 'PNG', 'The picture'], ['svg', 'SVG', 'The SVG, sharp at any zoom'], ['outline', t('Outlines'), 'Every shape of the SVG as a thin line']].map(([mode, label, tip]) =>
          <button key={mode} type="button" className="zoom-text" aria-pressed={shownMode === mode} data-tooltip={t(tip)} disabled={mode === 'outline' && !outlineUrl} onClick={() => setViewMode({ id: viewNode.id, mode })}>{label}</button>)}/>
      <div className="lightbox-details">
        {viewInfo.author && <div className="image-info-author"><span className="detail-label">{viewInfo.kind === 'generated' ? t('Generated by') : t('Added by')}</span><AuthorBadge author={viewInfo.author}/></div>}
        {viewInfo.caption && <h3 className="image-info-title">{viewInfo.caption}</h3>}
        {viewInfo.rows.length > 0 && <dl className="image-info">{viewInfo.rows.map(row => <div key={row.key}><dt>{row.label}</dt><dd>{row.value}{row.copy && <button type="button" className="image-info-copy" aria-label={row.copy === 'id' ? t('Copy node ID') : t('Copy file name')} data-tooltip={row.copy === 'id' ? t('Copy node ID') : t('Copy file name')} onClick={() => copyText(row.value, row.copy === 'id' ? t('ID copied.') : t('File name copied.'), t('Could not copy the ID.'), `${row.copy}_copied`)}><Icon name="copy" size={13}/></button>}{row.note && <small>{row.note}</small>}</dd></div>)}</dl>}
        {viewRun && <>{viewInfo.prompt && <><span className="detail-label">{cloud ? t('Prompt') : t('Original prompt')}</span><p className="prompt-snapshot">{viewInfo.prompt}</p></>}
          {!cloud && <><span className="detail-label">{t('Inputs at the time of this run')}</span>
          <div className="run-inputs">{viewInputs.length ? viewInputs.map((node, index) => node.type === 'image'
            ? <img key={node.id} src={assetUrl(node.data.asset)} referrerPolicy="no-referrer" crossOrigin={hosted ? 'anonymous' : undefined} alt={t('Input image {number}', { number: index + 1 })} loading="lazy"/>
            : <p key={node.id}>{node.data.text}</p>) : <p>{t('No connected inputs')}</p>}</div></>}
          {cloud && viewRunInputs && <RunInputs inputs={viewRunInputs} canOpen={id => nodes.some(node => node.id === id && node.type === 'image')} open={setViewId} assetUrl={assetUrl} Icon={Icon}/>}
          {viewRun.snapshot?.filter(node => node.type === 'text' && node.data.template).map(node => <div className="run-template" key={node.id}>
            <span className="detail-label">{t('Custom node: {name}', { name: node.data.template.name })}</span>
            {node.data.template.instructions && <p>{filledInstructions(node)}</p>}
            {node.data.template.assets?.length > 0 && <div className="run-inputs">{node.data.template.assets.map((asset, index) => <img key={`${asset}-${index}`} src={assetUrl(asset)} referrerPolicy="no-referrer" crossOrigin={hosted ? 'anonymous' : undefined} alt={t('{name} reference {number}', { name: node.data.template.name, number: index + 1 })} loading="lazy"/>)}</div>}
          </div>)}</>}
        <div className="lightbox-actions">{cloud && !readOnly && <><button type="button" onClick={() => editImage(viewNode.id, 'crop')}>{t('Crop')}</button><button type="button" onClick={() => editImage(viewNode.id, 'mask')}>{viewNode.data.mask ? t('Edit mask') : t('Mask')}</button><button type="button" onClick={() => editImage(viewNode.id, 'resize')}>{t('Resize…')}</button>{canSelectObject && <button type="button" onClick={() => editImage(viewNode.id, 'select')}>{t('Select object')}</button>}</>}{!readOnly && <button type="button" onClick={() => splitImage(viewNode.id)}>{t('Split into panels…')}</button>}{viewNode.data.svg?.asset && <button type="button" onClick={() => downloadImage(viewNode.data.svg.asset, imageName(viewNode))}>{t('Download SVG')}</button>}<button data-tooltip={t('Download original image')} onClick={() => downloadImage(originalAsset(viewNode.data))}><Icon name="download" size={17}/> {t('Download original')}</button></div>
      </div>
    </div></div>}
  </div>{resizeRecovery && <div className="toast resize-recovery" role="status" ref={keepToastRoom}><span>{t(resizeRecovery.message)}</span> <button type="button" aria-label={t('Resize all and generate')} disabled={uploading || starting || readOnly} onClick={resizeAllAndGenerate}>{t('Resize all and generate')}</button></div>}{uploading && !toast && !resizeRecovery && <div className="toast" role="status" ref={keepToastRoom}>{t('Uploading files…')}</div>}{imageEdit && !readOnly && (imageEdit.mode === 'split' ? <StoryboardSplitDialog key={`${imageEdit.node.id}:split`} {...imageEdit} assetUrl={assetUrl} upload={uploadEdit} onApply={applySplit} onClose={() => setImageEdit(null)}/>
    : cloud && imageEdit.mode === 'pose' ? <React.Suspense fallback={<div className="board-modal" role="status">{t('Loading…')}</div>}><PoseEditor key={imageEdit.node.id} {...imageEdit} assetUrl={assetUrl} onApply={applyPose} onClose={() => setImageEdit(null)}/></React.Suspense>
    : imageEdit.mode === 'resize' ? <ResizeDialog key={`${imageEdit.node.id}:resize`} {...imageEdit} assetUrl={assetUrl} upload={uploadEdit} onApply={applyImageEdit} onClose={() => setImageEdit(null)}/>
    : <ImageEditor key={`${imageEdit.node.id}:${imageEdit.mode}`} {...imageEdit} assetUrl={assetUrl} upload={uploadEdit} segment={segmentImage} onApply={imageEdit.mode === 'select' ? applyObjectEdit : applyImageEdit} onClose={() => setImageEdit(null)}/>)} {mcpBusy && <div className="toast" role="status" ref={keepToastRoom}>{t('Synchronizing the board with the agent…')}</div>}<ButtonHelp/></CanvasContext.Provider>;
}

const helperBuilds = [
  { id: 'macos-arm64', label: 'Mac with Apple silicon', detail: 'M1, M2, M3, M4 and later', family: 'macos' },
  { id: 'macos-x64', label: 'Mac with Intel', detail: 'Intel processor · preview', family: 'macos' },
  { id: 'windows-x64', label: 'Windows x64', detail: '64-bit Intel or AMD · preview', family: 'windows' },
];
const formatHelperSize = bytes => Number.isSafeInteger(bytes) && bytes > 0 ? t('{size} MB', { size: (bytes / 1_000_000).toFixed(1) }) : null;

function useHelperDownloads(cloudMode, enabled = true) {
  const [detection, setDetection] = useState(null), [manifest, setManifest] = useState(null), [manifestError, setManifestError] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    detectPlatform(navigator).then(result => {
      if (!active) return;
      setDetection(result);
    }).catch(() => { if (active) setDetection({ platform: 'unknown', architecture: 'unknown', packageId: null }); });
    fetch(cloudMode ? '/concept-graph-helper-downloads.json' : '/concept-graph-helper-manifest.json', { cache: 'no-store' }).then(response => {
      if (!response.ok) throw new Error('Manifest unavailable');
      return response.json();
    }).then(value => { if (active) setManifest(value); }).catch(() => { if (active) setManifestError(true); });
    return () => { active = false; };
  }, [cloudMode, enabled]);
  return { detection, manifest, manifestError };
}

function InstallCodex({ onClose, onDone }) {
  const [progress, setProgress] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const callbacks = useRef({ onDone }), finishing = useRef(false), submitting = useRef(false), mounted = useRef(true);
  callbacks.current = { onDone };
  useEffect(() => {
    const previous = document.activeElement;
    mounted.current = true;
    let active = true, timer;
    const refresh = async () => {
      try {
        const next = await api('/api/codex/install', { helper: cloud });
        if (!active) return;
        setProgress(next);
        if (next.state === 'done' && !finishing.current) {
          finishing.current = true;
          await callbacks.current.onDone();
          return;
        }
      } catch (failure) { if (active) { setError(failure.message); finishing.current = false; } }
      if (active) timer = setTimeout(refresh, 750);
    };
    refresh();
    return () => { active = false; mounted.current = false; clearTimeout(timer); restoreDialogFocus(previous); };
  }, []);
  const install = async () => {
    if (submitting.current) return;
    submitting.current = true; setBusy(true); setError('');
    try {
      const next = await api('/api/codex/install', { method: 'POST', helper: cloud });
      if (mounted.current) setProgress(next);
    } catch (failure) { if (mounted.current) setError(failure.message); }
    finally { submitting.current = false; if (mounted.current) setBusy(false); }
  };
  const working = busy || ['downloading', 'installing', 'done'].includes(progress?.state);
  const percent = progress?.total ? Math.min(100, Math.floor(progress.received / progress.total * 100)) : null;
  return <div className="board-modal" data-analytics-area="dialog:Install Codex" role="dialog" aria-modal="true" aria-labelledby="codex-install-title" onKeyDown={event => { keepDialogFocus(event); event.stopPropagation(); if (event.key === 'Escape') onClose(); }}>
    <div className="login-card codex-install-card"><h2 id="codex-install-title">{t('Install Codex')}</h2>
      <p>{t('Codex isn’t installed on this computer. Concept Graph can download and install it for you from OpenAI’s official GitHub release (up to 155 MiB). Then you just sign in with ChatGPT.')}</p>
      {working && <div className="codex-install-progress" role="status"><p>{progress?.state === 'installing' ? t('Installing…') : progress?.state === 'done' ? t('Connecting to Codex…') : `${t('Downloading…')}${percent === null ? '' : ` ${percent}%`}`}</p><progress aria-label={t('Codex installation')} max="100" value={progress?.state === 'downloading' ? percent ?? undefined : undefined}/></div>}
      {(error || progress?.error) && <p className="codex-install-error" role="alert">{error || progress.error}</p>}
      <button className="primary-button" type="button" autoFocus disabled={!progress?.supported || working} onClick={install}>{progress?.state === 'error' ? t('Retry') : t('Install')}</button>
      <button type="button" onClick={onClose}>{working ? t('Back to board') : t('Not now')}</button>
    </div>
  </div>;
}

function HelperConnectionDetails({ readiness, status, paired, outdated, download, manifestError, manifest, detection, onSetup, onDownloads, onFix, onDisconnect, loginBusy }) {
  return <>
    <strong>{paired ? t('Helper connected') : readiness.label}</strong>
    <p>{t('Codex: {state}', { state: status.codexMissing ? t('not installed') : !status.connected ? t('not ready') : status.signedIn ? t('signed in') : t('sign-in needed') })}</p>
    {readiness.delegate != null && <p>{readiness.label}</p>}
    {status.error && <p>{status.error}</p>}
    {paired ? <>
      <p>{t('Helper version:')} <span className="helper-version">{status.helperVersion || (status.helperVersion === null ? t('source') : t('unknown'))}</span></p>
      {outdated && <p className="helper-update-note">{t('A newer helper is available. Download it, quit the old helper, then open the new one and paste its new code.')}</p>}
      {(readiness.own || readiness).key !== 'ready' && <button type="button" disabled={loginBusy} onClick={onFix}>{(readiness.own || readiness).action}</button>}
      {download ? <a href={download.url} download={download.file}>{t('Download helper')}</a> : <button type="button" onClick={onDownloads}>{t('Download helper')}</button>}
      {cloud && (manifestError || (manifest && detection?.packageId && !download)) && <p>{t('Download unavailable. Check other versions or try again later.')}</p>}
      <button type="button" onClick={onDownloads}>{t('Other versions')}</button>
      {onDisconnect && <button type="button" onClick={onDisconnect}>{t('Disconnect')}</button>}
    </> : <button type="button" onClick={onSetup}>{t('Pair helper')}</button>}
  </>;
}

// With onClose, the screen sits over a board: Escape, a click on the empty space around the panel, the panel's close
// button and Back to board all return to it.
function HelperSetup({ code, setCode, connecting, error, connect, cloudMode = false, showAllBuilds = false, teammates = null, onClose }) {
  const { detection, manifest, manifestError } = useHelperDownloads(cloudMode);
  const [selected, setSelected] = useState(''), [showBuilds, setShowBuilds] = useState(showAllBuilds);
  const [downloading, setDownloading] = useState(''), [downloadError, setDownloadError] = useState(''), [downloaded, setDownloaded] = useState(false);
  const officialSite = cloudMode || location.origin === 'https://concept-graph-local.knifest.chatgpt.site';
  // Pasting a code in Safari can only end in a bare network failure, so the dead end is named before the attempt.
  const blockedBrowser = useMemo(() => loopbackBlocked(), []);
  const [linkCopied, setLinkCopied] = useState(false);
  // When the clipboard is refused, the address is shown instead so it can still be copied by hand.
  const copyLink = () => (navigator.clipboard?.writeText(location.href) || Promise.reject()).then(() => setLinkCopied(true), () => setLinkCopied('shown'));
  useEffect(() => { if (detection?.packageId) setSelected(current => current || detection.packageId); }, [detection]);
  const downloadHelper = async platform => {
    setDownloading(t('Preparing download…')); setDownloadError(''); setDownloaded(false);
    try {
      // The download module is shared with the build scripts, so its progress text is translated here.
      const blob = await fetchHelperArchive(platform, message => { const part = /^Downloading part (\d+) of (\d+)…$/.exec(message); setDownloading(part ? t('Downloading part {part} of {parts}…', { part: part[1], parts: part[2] }) : t(message)); });
      const url = URL.createObjectURL(blob), link = document.createElement('a');
      link.href = url; link.download = `concept-graph-helper-${platform}.zip`;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setDownloaded(true);
    } catch (failure) { setDownloadError(t(failure.message || 'Could not download the helper.')); }
    finally { setDownloading(''); }
  };
  const selectedBuild = helperBuilds.find(build => build.id === selected);
  const directDownload = cloudMode ? cloudHelperDownload(selected, manifest?.[selected]) : null;
  const isRecommended = selected && detection?.packageId === selected;
  const matchingFamily = detection?.platform === 'macos' || detection?.platform === 'windows' ? detection.platform : null;
  const orderedBuilds = matchingFamily ? [...helperBuilds].sort((a, b) => Number(b.family === matchingFamily) - Number(a.family === matchingFamily)) : helperBuilds;
  const sizeLabel = build => {
    const item = manifest?.[build.id];
    if (cloudMode && !cloudHelperDownload(build.id, item)) return manifest || manifestError ? t('Download unavailable') : t('Checking size…');
    const download = formatHelperSize(item?.size), unpacked = formatHelperSize(item?.unpackedSize);
    if (!download) return manifest || manifestError ? t('Size unavailable') : t('Checking size…');
    return `${t('{size} download', { size: download })}${unpacked ? ` · ${cloudMode && build.family === 'windows' ? t('{size} installed', { size: unpacked }) : t('{size} unpacked', { size: unpacked })}` : ''}`;
  };
  const platformMessage = t(!detection ? 'Checking your device…'
    : detection.platform === 'macos' && !detection.packageId ? 'Mac detected · choose your processor'
    : detection.platform === 'windows' && detection.architecture === 'arm64' ? 'Windows on ARM detected · no native build yet'
    : detection.platform === 'windows' && detection.architecture === 'x86' ? '32-bit Windows detected · no compatible build'
    : detection.platform === 'windows' && !detection.packageId ? 'Windows detected · choose a compatible build'
    : detection.platform === 'linux' ? 'Linux detected · no build available yet'
    : detection.platform === 'mobile' ? 'Open this page on your computer to get started'
    : detection.packageId ? 'Detected for this device' : 'Choose a build for your computer');
  const openHint = cloudMode ? selectedBuild?.family === 'macos' ? rich('Open the downloaded file, drag {app} to Applications, then open it.', { app: <strong>Concept Graph Helper</strong> })
    : selectedBuild?.family === 'windows' ? rich('Run the installer. If Windows warns you, choose {choice}.', { choice: <strong>{t('More info → Run anyway')}</strong> })
    : t('Choose your computer’s version, then open the downloaded helper.')
    : manifest?.[selected]?.kind === 'app' ? rich('Unzip it and open {app}.', { app: <strong>Concept Graph Helper.app</strong> })
    : rich('Unzip it and run {file}.', { file: <strong>{selectedBuild?.family === 'windows' ? 'Start Concept Graph.cmd' : 'Start Concept Graph.command'}</strong> });
  const codeInput = useRef(null), connectRef = useRef(connect);
  connectRef.current = connect;
  const pasted = value => { const text = value.trim(); setCode(text); if (/^[\da-f]{64}$/i.test(text) && officialSite) connectRef.current(text); };
  // A pasted pairing code connects at once, wherever the user pastes it on this screen.
  useEffect(() => {
    const paste = event => { if (event.target.closest?.('input,textarea')) return; const text = event.clipboardData?.getData('text') || ''; if (!text.trim()) return; event.preventDefault(); pasted(text); codeInput.current?.focus(); };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  }, []);
  const closeRef = useRef(onClose), pressedOutside = useRef(false); closeRef.current = onClose;
  useEffect(() => {
    if (!onClose) return;
    const key = event => { if (event.key === 'Escape' && !event.defaultPrevented) { event.preventDefault(); closeRef.current?.(); } };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [!onClose]);
  // A press that starts in the panel (selecting text, say) and ends outside it does not close.
  const outside = event => !event.target.closest?.('.helper-panel');
  return <main className="helper-startup" onPointerDown={event => { pressedOutside.current = !!onClose && outside(event); }} onClick={event => { if (pressedOutside.current && outside(event)) onClose(); pressedOutside.current = false; }}>
    <section className="helper-panel" aria-labelledby="helper-title">
      <header className="helper-panel-head">{onClose && <button type="button" className="helper-panel-close icon-button" aria-label={t('Back to board')} data-tooltip={t('Back to board')} onClick={onClose}><Icon name="close" size={18}/></button>}<div className="helper-brand"><img src="/favicon.svg" alt=""/><strong>Concept Graph</strong></div><h2 id="helper-title">{t('Connect Codex to generate images')}</h2><p>{cloudMode ? t('Images are generated by Codex on your computer. A small helper app links it to this board.') : t('A small helper app links this canvas to Codex on your computer.')}</p></header>
      {teammates}
      {blockedBrowser && <div className="helper-browser-warning" role="alert" data-analytics-notice="helper_browser_compatibility"><p><strong>{t('Open this page in Chrome')}</strong>{t('Safari and in-app browsers such as Telegram’s block websites from reaching the helper on your computer, so pairing cannot work here.')}{linkCopied === 'shown' && <code className="helper-browser-link">{location.href}</code>}</p>{linkCopied !== 'shown' && <button type="button" onClick={copyLink}>{linkCopied ? t('Link copied') : t('Copy page link')}</button>}</div>}
      {!officialSite && <p className="helper-error" role="alert">{t('Open this app at its official site address to connect your local helper.')}</p>}
      <form onSubmit={event => { event.preventDefault(); connect(code); }}>
        <div className="helper-step">
          <div className="helper-step-marker">1</div>
          <div className="helper-step-content">
            <h3>{t('Download and open the helper')}</h3>
            {(!detection || !detection.packageId) && <div className="helper-device-status"><span className="helper-status-dot"/>{platformMessage}</div>}
            {selectedBuild && <div className="helper-selected">
              <div className="helper-selected-info"><span className="helper-device-icon"><Icon name="download" size={17}/></span><span><strong>{t(selectedBuild.label)}</strong><small>{sizeLabel(selectedBuild)}{isRecommended ? ` · ${t('recommended')}` : ''}</small></span></div>
              {cloudMode ? directDownload && officialSite ? <a className="helper-primary" href={directDownload.url} download={directDownload.file}><Icon name="download" size={16}/> {t('Download')}</a> : <button className="helper-primary" type="button" disabled><Icon name="download" size={16}/> {t('Download')}</button> : <button className="helper-primary" type="button" disabled={!!downloading || !officialSite} onClick={() => downloadHelper(selectedBuild.id)}><Icon name="download" size={16}/> {t('Download')}</button>}
            </div>}
            {(!selectedBuild || showBuilds) && <div className="helper-build-list" aria-label={t('Available helper versions')}>
              {orderedBuilds.map(build => <button key={build.id} type="button" className={`helper-build-option ${selected === build.id ? 'selected' : ''}`} onClick={() => { setSelected(build.id); setShowBuilds(false); setDownloaded(false); setDownloadError(''); }}><span><strong>{t(build.label)}</strong><small>{t(build.detail)}</small></span><span className="helper-build-size">{sizeLabel(build)}</span></button>)}
            </div>}
            <p className="helper-open-hint">{openHint} {t('Already installed? Just open it.')}{selectedBuild && <> <button type="button" className="helper-change" aria-expanded={showBuilds} onClick={() => setShowBuilds(value => !value)}>{showBuilds ? t('Hide other versions') : t('Other versions')}</button></>}</p>
            {detection?.platform === 'macos' && !detection.packageId && (!selectedBuild || showBuilds) && <p className="helper-space-note">{t('Not sure which Mac you have? Apple menu → About This Mac → Chip.')}</p>}
            {selectedBuild && selectedBuild.id !== 'macos-arm64' && <p className="helper-space-note">{t('This build is a preview and has not yet been tested on its platform.')}</p>}
            {cloudMode && manifestError && <p className="helper-space-note">{rich('Start the helper for this site with {command} from the project folder.', { command: <code>CONCEPT_GRAPH_SITE={location.origin} npm run helper</code> })}</p>}
            {downloading && <p className="helper-download-status" role="status">{downloading}</p>}
            {downloaded && <p className="helper-download-status" role="status">{t('Download started. Check your Downloads folder.')}</p>}
            {downloadError && <p className="helper-error" role="alert">{downloadError}</p>}
          </div>
        </div>
        <div className="helper-step helper-step-last">
          <div className="helper-step-marker">2</div>
          <div className="helper-step-content">
            <h3>{t('Paste the code from the helper window')}</h3>
            <div className="helper-code-box">
              <label className="helper-input-label" htmlFor="helper-code">{t('The helper shows a pairing code. Copy it and paste it here.')}</label>
              <div className="helper-connect"><input ref={codeInput} id="helper-code" type="password" autoComplete="off" spellCheck="false" value={code} onChange={event => setCode(event.target.value)} onPaste={event => { const text = event.clipboardData.getData('text'); if (text.trim()) { event.preventDefault(); pasted(text); } }} placeholder={t('Paste pairing code')} required/><button className="helper-primary" type="submit" disabled={connecting || !code.trim() || !officialSite}>{connecting ? t('Connecting…') : t('Connect')} <Icon name="arrow" size={15}/></button></div>
              {error && <p className="helper-error" role="alert">{error}</p>}
            </div>
            <p className="helper-step-note">{t('Pair in Chrome: Safari cannot connect to the helper. If Chrome asks about local network access, allow it. Next you’ll be guided to install Codex if needed and sign in with ChatGPT.')}</p>
          </div>
        </div>
      </form>
    </section>
  </main>;
}

function Workspace() {
  const [boards, setBoards] = useState([]), [boardId, setBoardId] = useState(null), [error, setError] = useState('');
  const [mcpEnabled, setMcpEnabled] = useState(false);
  const [code, setCode] = useState(() => hosted ? sessionStorage.getItem('concept-graph-helper-token') || '' : '');
  const [connecting, setConnecting] = useState(false), [pairing, setPairing] = useState(false), [pairCancel, setPairCancel] = useState(0), [helperStatus, setHelperStatus] = useState(null);
  const [showAllBuilds, setShowAllBuilds] = useState(false);
  const helperSession = useRef({});
  Object.assign(helperSession.current, { paired: !!helperToken, pairing, pairCancel, status: helperStatus, openPair: (downloads = false) => { setShowAllBuilds(downloads); setPairing(true); } });
  const closePair = () => { setPairing(false); setPairCancel(value => value + 1); };
  const [theme, updateTheme] = useThemePreference();
  const desktopPreferences = useRef(null), preferenceWrites = useRef(Promise.resolve()), pendingMcpSelection = useRef(null);
  const savePreferences = next => {
    desktopPreferences.current = next;
    const operation = preferenceWrites.current.catch(() => {}).then(() => api('/api/desktop/preferences', jsonOptions('PUT', next)));
    preferenceWrites.current = operation;
    operation.catch(() => {});
  };
  const openWorkspace = async token => {
    const previousToken = helperToken;
    if (hosted) helperToken = token.trim();
    setError(''); setConnecting(true);
    try {
      const workspace = await api('/api/workspace');
      setMcpEnabled(workspace.mcpEnabled === true);
      if (hosted) { setHelperStatus(workspace.status); setPairing(false); }
      if (hosted) sessionStorage.setItem('concept-graph-helper-token', helperToken);
      setBoards(workspace.boards);
      const preferences = workspace.desktopPreferences;
      const remembered = preferences ? preferences.boardId : localStorage.getItem('concept-graph-board');
      if (preferences) {
        desktopPreferences.current = { theme: preferences.theme, boardId: workspace.boards.some(b => b.id === remembered) ? remembered : null, ...(preferences.shortcuts ? { shortcuts: preferences.shortcuts } : {}) };
        updateTheme(preferences.theme);
        replaceShortcutOverrides(preferences.shortcuts);
      }
      setBoardId(current => workspace.boards.some(board => board.id === current) ? current : workspace.boards.some(b => b.id === remembered) ? remembered : workspace.defaultBoardId);
    } catch (failure) {
      if (hosted) {
        helperToken = previousToken;
        setError(failure.status === 403 ? t('The pairing code was not accepted. Check the terminal and try again.')
          : loopbackBlocked() ? t('This browser cannot reach the local helper. Open this page in Chrome and paste the code there.')
            : t('Could not reach the local helper. Start it, allow local network access if prompted, and try again.'));
      } else setError(failure.message);
    } finally { setConnecting(false); }
  };
  useEffect(() => { if (!hosted) openWorkspace(''); }, []);
  // The desktop page opens on a new port each launch, so its shortcuts are saved with the other desktop preferences.
  useEffect(() => subscribeShortcutOverrides(() => {
    if (!desktopPreferences.current) return;
    const { shortcuts: saved, ...rest } = desktopPreferences.current, shortcuts = savedShortcuts(getShortcutOverrides());
    if (JSON.stringify(saved) !== JSON.stringify(shortcuts)) savePreferences({ ...rest, ...(shortcuts ? { shortcuts } : {}) });
  }), []);
  const selectBoard = (next, mcpRequestId) => {
    if (mcpRequestId) pendingMcpSelection.current = { id: mcpRequestId, boardId: next };
    localStorage.setItem('concept-graph-board', next);
    if (desktopPreferences.current) savePreferences({ ...desktopPreferences.current, boardId: next });
    setBoardId(next);
  };
  const editorReadyCallback = async editorId => {
    const pending = pendingMcpSelection.current;
    if (!pending || pending.boardId !== boardId) return;
    try {
      await preferenceWrites.current;
      await api('/api/desktop/ui-results', jsonOptions('POST', { editorId, id: pending.id, boardId }));
    } catch {
      await api('/api/desktop/ui-results', jsonOptions('POST', { editorId, id: pending.id, error: 'The board is open, but the selection could not be saved. Do not repeat before checking the window.' })).catch(() => {});
    }
    finally { if (pendingMcpSelection.current === pending) pendingMcpSelection.current = null; }
  };
  const setTheme = next => {
    if (desktopPreferences.current) savePreferences({ ...desktopPreferences.current, theme: next });
    updateTheme(next);
  };
  if (!boardId && hosted) return <HelperSetup code={code} setCode={setCode} connecting={connecting} error={error} connect={openWorkspace}/>;
  if (!boardId) return <div className="startup">{error || t('Opening your boards…')}</div>;
  return <><ReactFlowProvider key={boardId}><App boardId={boardId} boards={boards} updateBoards={setBoards} selectBoard={selectBoard} theme={theme} setTheme={setTheme} waitForPreferences={() => preferenceWrites.current} desktopMode={!!desktopPreferences.current} mcpEnabled={mcpEnabled} editorReadyCallback={editorReadyCallback} helperSession={hosted ? helperSession.current : undefined}/></ReactFlowProvider>
    {hosted && pairing && <div className="helper-pair-overlay" role="dialog" aria-modal="true" aria-label={t('Connect local helper')} onKeyDown={keepDialogFocus}><button className="helper-pair-close" autoFocus onClick={closePair}><Icon name="back" size={16}/>{t('Back to board')}</button><HelperSetup showAllBuilds={showAllBuilds} code={code} setCode={setCode} connecting={connecting} error={error} connect={openWorkspace} onClose={closePair}/></div>}
  </>;
}
const cloudServices = {
  api, request,
  unpair: () => { helperToken = ''; sessionStorage.removeItem('concept-graph-helper-token'); },
  helperApi: (url, options = {}) => api(url, { ...options, helper: true }),
  helperRequest: (url, options = {}) => request(url, { ...options, helper: true }),
  pair: async token => {
    const previous = helperToken;
    helperToken = token.trim();
    try {
      const status = await api('/api/status', { method: 'POST', helper: true });
      sessionStorage.setItem('concept-graph-helper-token', helperToken);
      return status;
    } catch (error) { helperToken = previous; throw error; }
  },
};
installBackdropClose();
createRoot(document.getElementById('root')).render(cloud ? <React.Suspense fallback={<div className="startup">{t('Opening cloud workspace…')}</div>}><UpdateNotice/><CloudWorkspace Editor={App} HelperSetup={HelperSetup} services={cloudServices}/></React.Suspense> : <Workspace/>);

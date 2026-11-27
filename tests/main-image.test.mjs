import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { addEdge } from '@xyflow/react';
import { transformWithEsbuild } from 'vite';
import * as graph from '../graph.mjs';
import { nameImageConnections } from '../graph.mjs';
import { isRetopo } from '../graph.mjs';
import { lodHandleProps } from '../src/canvas.mjs';
import { captureHistory } from '../src/history.mjs';
import { t } from '../src/i18n.mjs';

const source = await readFile(new URL('../src/main.jsx', import.meta.url), 'utf8');
const prompt = () => ({ id: 'p', type: 'text', position: { x: 0, y: 0 }, data: { text: 'Edit', generator: 'gpt-image' } });
const image = id => ({ id, type: 'image', position: { x: 0, y: 0 }, data: { asset: '12345678-1234-1234-1234-123456789abc.png', caption: id } });

// Until Nov 27 2026 a GPT Image prompt grew a second input, Main image, as soon as GPT Image was chosen. OpenAI treats the
// first image specially only for a mask, which already goes first, so prompts now keep one input for every model.

test('every prompt has one input dot, with no Main image label, whichever model it uses', async () => {
  const component = source.slice(source.indexOf('function PromptInputs('), source.indexOf('\nfunction FullTextNode('));
  const { code } = await transformWithEsbuild(component, 'ports.jsx', { loader: 'jsx', jsx: 'transform' });
  const Handle = ({ type, position, ...props }) => React.createElement('i', { ...props, 'data-port': props.id || 'default' });
  const Inputs = new Function('React', 'Handle', 'Position', 'lodHandleProps', 't', `${code}; return PromptInputs;`)(React, Handle, { Left: 'left' }, lodHandleProps, t);
  for (const light of [false, true]) {
    const html = renderToStaticMarkup(React.createElement(Inputs, { light }));
    assert.equal((html.match(/<i /g) || []).length, 1); assert.doesNotMatch(html, /main|Main image/);
  }
  assert.doesNotMatch(source, /Main image|mainImage|targetHandle === 'main'/);
  assert.equal(graph.mainImageFor, undefined);
});

test('connecting images to a GPT Image prompt adds plain connections in one undo step each and leaves an old Main image choice alone', () => {
  const handler = source.slice(source.indexOf('  const connect = connection => {'), source.indexOf('  const connectEnd ='));
  const nodeRef = { current: [{ ...prompt(), data: { ...prompt().data, mainImage: 'a' } }, image('a'), image('b')] }, edgeRef = { current: [{ id: 'ap', source: 'a', target: 'p' }] };
  const checkpoints = [], notifications = [];
  const checkpoint = () => checkpoints.push(captureHistory({ nodes: nodeRef.current, edges: edgeRef.current, groups: [] }));
  const connect = new Function('mcpLocked', 'slideSource', 'nodeRef', 'edgeRef', 'notify', 't', 'isRetopo', 'checkpoint', 'addEdge', 'id', 'cloud', 'track', 'effects', 'putNodes', 'nameImageConnections', 'putEdges', 'markDirty', `${handler}; return connect;`)(
    { current: false }, id => id, nodeRef, edgeRef, message => notifications.push(message), t, isRetopo, checkpoint, addEdge, () => 'bp', false, () => {}, { createEdges() {} },
    update => { nodeRef.current = update(nodeRef.current); }, nameImageConnections, edges => { edgeRef.current = edges; }, () => {});
  // A connection that still names the old dot connects like any other.
  connect({ source: 'b', target: 'p', targetHandle: 'main' });
  assert.equal(edgeRef.current.length, 2); assert.equal(checkpoints.length, 1); assert.deepEqual(notifications, []);
  assert.ok(edgeRef.current.every(edge => Object.keys(edge).sort().join() === 'id,source,target'));
  connect({ source: 'a', target: 'p', targetHandle: null });
  assert.equal(edgeRef.current.length, 2); assert.equal(nodeRef.current[0].data.mainImage, 'a');
  edgeRef.current = [{ id: 'pa', source: 'p', target: 'a' }]; checkpoints.length = 0; connect({ source: 'a', target: 'p' });
  assert.equal(checkpoints.length, 0); assert.match(notifications.pop(), /loop/);
});

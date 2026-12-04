import test from 'node:test';
import assert from 'node:assert/strict';
import { poseParts, movedPoint, partView } from '../src/pose-points.mjs';
import { validateGraph, duplicateNodes } from '../graph.mjs';
import { imageControlRequest, imageControlInput } from '../cloud/image-control.mjs';

const landmarks = count => Array.from({length:count}, (_,i) => ({x:.25+i*.0002, y:.55-i*.0005, visibility:.9}));
const photo = '10000000-0000-4000-8000-000000000001.jpg', png = '20000000-0000-4000-8000-000000000002.png';
const parts = [...poseParts('body',[landmarks(33)]),...poseParts('hand',[landmarks(21)]),...poseParts('face',[landmarks(478)])];

test('editable pose retains 18 body joints, 21 finger points and 70 face points, including the pupils', () => {
  assert.deepEqual(parts.map(p=>p.points.length),[18,21,70]);
  const raw = landmarks(33); raw[12].visibility = .05; raw[28].x = -1;
  const [body] = poseParts('body',[raw]); assert.equal(body.points[2],null); assert.equal(body.points[1],null); assert.equal(body.points[10],null);
  const next = movedPoint(parts,1,8,.35,.8,374,375);
  assert.deepEqual(next[1].points[8],[.35,.8]); assert.deepEqual(next[1].points[9],parts[1].points[9]); assert.equal(next[2],parts[2]);
  const wrist = movedPoint(parts,0,4,.4,.4,374,375);
  assert.notDeepEqual(wrist[1].points[8],parts[1].points[8]); assert.equal(wrist[2],parts[2]);
  assert.ok(partView(parts[2],374,375)[2] < 374);
});

test('saved pose map survives board duplication and is submitted directly, including without run history', () => {
  const pos = {x:0,y:0};
  const source = {id:'photo', type:'image',position:pos,data:{asset:photo}};
  const map = {id:'map',type:'image',position:pos,data:{asset:png,poseMap:{sourceId:source.id,sourceAsset:photo,parts}}};
  const target = {id:'control',type:'text',position:pos,data:{task:'controlnet',text:'portrait'}};
  const graph = {nodes:[source,map,target],edges:[{id:'connection',source:'map',target:'control'}],groups:[],runs:[]};
  validateGraph(graph);
  const copy = duplicateNodes(graph,['photo','map']); assert.equal(copy.nodes[1].data.poseMap.sourceId,copy.nodes[0].id);
  const request = imageControlRequest(graph,'control');
  assert.equal(request.images[0].asset,png); assert.equal(request.sources[0].preprocessor,null);
  assert.equal(imageControlInput(request,0,{mimeType:'image/png',data:'AA=='}).controlnet_unions[0].controls[0].control_image_url,'data:image/png;base64,AA==');
  map.data.poseMap.parts = [{kind:'face',points:Array(70).fill([Infinity,.5])}];
  assert.throws(()=>validateGraph(graph),/Invalid editable pose map/);
});

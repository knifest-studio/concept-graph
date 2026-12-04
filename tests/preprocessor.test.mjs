import test from 'node:test';
import assert from 'node:assert/strict';
import { selectedMaps, preprocessMaps, connectionProblem, normalControlnet, validateGraph, duplicateNodes } from '../graph.mjs';
import { skeletonInput } from '../src/pose-points.mjs';
import { depthPixels, edgePixels } from '../src/map-pixels.mjs';
import { imageControlRequest, imageControlInput } from '../cloud/image-control.mjs';
import { nanoPrompt } from '../cloud/nano-banana.mjs';
import { gptImagePrompt } from '../cloud/gpt-image.mjs';

const position = {x:0,y:0}, pixels = {width:64,height:64};
const png = '20000000-0000-4000-8000-000000000002.png';
const body = {kind:'body',points:Array(18).fill([.5,.5])};
const hand = {kind:'hand',points:Array(21).fill([.7,.3])};

test('preprocessor accepts any subset, including an empty selection, and preserves older Pose settings', () => {
  const data = {task:'pose',text:''}, graph={nodes:[{id:'p',type:'text',data,position}],edges:[]};
  assert.deepEqual(selectedMaps(data),['pose']);
  for (const choices of [[],['normal'],[...preprocessMaps]]) { data.outputMaps=choices; validateGraph(graph); assert.deepEqual(selectedMaps(data),choices); }
  for (const choices of [['pose','pose'],['foo'],true]) { data.outputMaps=choices; assert.throws(()=>validateGraph(graph),/outputs/); }
});

test('each map is an image reference, with typed control weights and independently editable skeleton coordinates', () => {
  for (const kind of preprocessMaps) {
    const data={asset:png,pixels,...(kind==='pose'?{poseMap:{parts:[body,hand]}}:{mapKind:kind})};
    const source={id:'map',type:'image',position,data};
    const target={id:'target',type:'text',position,data:{text:'portrait',task:'controlnet',controlMode:'canny'}};
    const graph={nodes:[source,target],edges:[{id:'edge',source:source.id,target:target.id}]};
    validateGraph(graph); assert.equal(connectionProblem(source,target),null);
    const request=imageControlRequest(graph,'target'); assert.equal(request.sources[0].preprocessor,null);
    const payload=imageControlInput(request,0,{mimeType:'image/png',data:'AA=='});
    const control=kind==='normal'?payload.controlnets[0]:payload.controlnet_unions[0].controls[0];
    assert.equal(control.control_image_url,'data:image/png;base64,AA==');
    if(kind==='normal')assert.equal(control.path,normalControlnet);else assert.equal(control.control_mode,kind);
    delete target.data.task; delete target.data.controlMode;
    for(const prompt of [nanoPrompt,gptImagePrompt])assert.equal(prompt(graph,'target').images[0].asset,png);
    if(kind==='pose') {
      assert.deepEqual(skeletonInput(source),{pixels,parts:[body,hand]});
      assert.deepEqual(skeletonInput(source,false).parts,[body]);
    }
  }
});

test('depth and normals agree on flat and sloped surfaces, and Canny finds a contrast boundary', () => {
  const field=new Float32Array([0,1,2,0,1,2,0,1,2]);
  const depth=depthPixels(field,3,3,false), normals=depthPixels(field,3,3,true);
  assert.deepEqual([...depth.slice(0,12)],[0,0,0,255,128,128,128,255,255,255,255,255]);
  assert.ok(normals[16]<128 && normals[18]>128); assert.equal(normals[17],128);
  assert.deepEqual([...depthPixels(new Float32Array(9),3,3,true).slice(0,4)],[128,128,255,255]);
  const side=32, rgba=new Uint8ClampedArray(side*side*4);
  for(let i=0;i<side*side;i++) rgba.fill(i%side<16?0:255,i*4,i*4+3);
  const edges=edgePixels(rgba,side,side);
  for(let y=2;y<side-2;y++) {
    const row=Array.from({length:side},(_,x)=>edges[(y*side+x)*4]);
    assert.equal(row.filter(Boolean).length,1); assert.ok([15,16].includes(row.indexOf(255)));
  }
});

test('combined map strengths follow the source through copying, and separate mode keeps its shared strength', () => {
  const position = {x:0, y:0};
  const nodes = [
    {id:'pose',type:'image',position,data:{asset:png,poseMap:{parts:[body]},pixels}},
    {id:'normal',type:'image',position,data:{asset:png,mapKind:'normal',pixels}},
    {id:'cn',type:'text',position,data:{text:'portrait',task:'controlnet',controlCombine:true,controlWeights:{pose:0,normal:.9}}},
  ];
  const graph = {nodes, edges:[{id:'a',source:'pose',target:'cn'},{id:'b',source:'normal',target:'cn'}]};
  const refs = ['first','second'].map(data => ({mimeType:'image/png',data}));
  validateGraph(graph);
  const target = nodes[2];
  const payload = imageControlInput(imageControlRequest(graph,'cn'),0,refs);
  assert.equal(payload.controlnets[0].conditioning_scale,.9);
  assert.equal(payload.controlnet_unions[0].controls[0].conditioning_scale,0);
  assert.match(payload.controlnets[0].control_image_url,/second$/);
  assert.match(payload.controlnet_unions[0].controls[0].control_image_url,/first$/);
  const ids = new Map(nodes.map(node => [node.id,node.id+'-copy']));
  const copy = duplicateNodes(graph,[...ids.keys()],{ids});
  assert.deepEqual(copy.nodes.find(node => node.id==='cn-copy').data.controlWeights,{'pose-copy':0,'normal-copy':.9});
  target.data.controlCombine = false;
  assert.equal(imageControlInput(imageControlRequest(graph,'cn'),1,refs[1]).controlnets[0].conditioning_scale,.75);
  target.data.controlWeights.pose=1.1;
  assert.throws(() => validateGraph(graph),/strength/);
});

test('ordinary image files can be assigned independent map types without changing their pixels', () => {
  const sources = ['A','B'].map(id => ({id, type:'image', position, data:{asset:png, pixels}}));
  const data = {task:'controlnet', text:'Portrait', controlCombine:true, controlWeights:{A:.81, B:.49}};
  const graph = {nodes:[...sources,{id:'cn',type:'text',position,data}], edges:sources.map(n => ({id:'to-'+n.id,source:n.id,target:'cn'}))};
  const refs = ['AQ==','Ag=='].map(value => ({mimeType:'image/png',data:value}));
  for (const role of preprocessMaps) {
    data.controlRoles = {A:role, B:'depth'};
    validateGraph(graph);
    const request = imageControlRequest(graph,'cn');
    assert.deepEqual(request.sources.map(s => [s.mode,s.preprocessor]), [[role,null],['depth',null]]);
    const payload = imageControlInput(request,0,refs);
    const controls = payload.controlnet_unions[0].controls;
    const first = role==='normal' ? payload.controlnets[0] : controls[0];
    assert.equal(first.control_image_url,'data:image/png;base64,AQ==');
    assert.equal(first.conditioning_scale,.81);
    assert.deepEqual(controls.at(-1),{control_mode:'depth',control_image_url:'data:image/png;base64,Ag==',conditioning_scale:.49,end_percentage:.8});
  }
  const ids = new Map(graph.nodes.map(n => [n.id,n.id+'-copy']));
  const copy = duplicateNodes(graph,[...ids.keys()],{ids});
  assert.deepEqual(copy.nodes.find(n => n.id==='cn-copy').data.controlRoles,{'A-copy':'normal','B-copy':'depth'});
  sources[0].data.mapKind='canny';
  data.controlRoles={A:'extract-depth',B:'pose'};
  data.controlCombine=false;
  const separate = imageControlRequest(graph,'cn');
  assert.match(separate.sources[0].preprocessor,/depth-anything/);
  assert.equal(imageControlInput(separate,1,refs[1]).controlnet_unions[0].controls[0].control_mode,'pose');
  delete data.controlRoles.A;
  assert.equal(imageControlRequest(graph,'cn').sources[0].mode,'canny');
  data.controlRoles.A='unknown';
  assert.throws(() => validateGraph(graph),/input role/);
});

test('FLUX uses the character photo for appearance across calls, independent of input order and map strength', () => {
  const sources = ['photo','pose','depth'].map(id => ({
    id, type:'image', position, data:{asset:png, pixels:id === 'photo' ? {width:64,height:128} : {width:128,height:64}},
  }));
  const data = {task:'controlnet', text:'Same character', controlCount:2, controlStrength:.3,
    controlRoles:{photo:'reference', pose:'pose', depth:'depth'}, controlWeights:{photo:0, pose:.8}};
  const edges = sources.map(source => ({id:'to-'+source.id, source:source.id, target:'cn'}));
  const graph = {nodes:[...sources,{id:'cn',type:'text',position,data}], edges};
  const refs = ['AQ==','Ag==','Aw=='].map(value => ({mimeType:'image/png',data:value}));
  function payloads() {
    const request = imageControlRequest(graph,'cn');
    return request.groups.map((group, i) => imageControlInput(request,i,group.map(index => refs[index])));
  }
  for (const combined of [true,false]) {
    data.controlCombine = combined;
    const calls = payloads();
    assert.equal(calls.length,combined ? 1 : 2);
    for (const call of calls) {
      assert.equal(call.reference_image_url,'data:image/png;base64,AQ==');
      assert.equal(call.reference_strength,0);
      assert.equal(call.num_images,2);
      assert.ok(call.image_size.width > call.image_size.height);
    }
    const maps = calls.flatMap(call => call.controlnet_unions[0].controls);
    assert.deepEqual(maps.map(c => [c.control_mode,c.conditioning_scale,c.control_image_url]),[
      ['pose',combined ? .8 : .3,'data:image/png;base64,Ag=='], ['depth',.3,'data:image/png;base64,Aw=='],
    ]);
  }
  assert.ok(!('seed' in payloads()[0]));
  data.controlSeed = 0;
  assert.equal(payloads()[0].seed,0);
  data.controlSeed = -1;
  assert.throws(payloads,/seed/);
  data.controlSeed = 571203;
  assert.ok(payloads().every(call => call.seed === 571203));
  delete data.controlWeights.photo;
  assert.equal(payloads()[0].reference_strength,.65);
  data.controlModel = 'z-image';
  assert.throws(payloads,/Select FLUX/);
  data.controlModel = 'flux';
  data.controlRoles.depth = 'reference';
  assert.throws(payloads,/one character reference/);
  graph.edges = edges.slice(0,1);
  const [alone] = payloads();
  assert.equal(alone.reference_image_url,'data:image/png;base64,AQ==');
  assert.equal(alone.controlnet_unions,undefined);
  assert.ok(alone.image_size.width < alone.image_size.height);
});

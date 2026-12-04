import test from 'node:test';
import assert from 'node:assert/strict';
import { poseDetectorOf, validateGraph } from '../graph.mjs';
import { decodePose, poseCrop, personBoxes } from '../src/dwpose-points.mjs';

test('DWPose maps a padded off-centre crop back to the photo and keeps editor point slots', () => {
  const box = {left:320,top:120,right:480,bottom:440};
  const crop = poseCrop(box);
  assert.deepEqual(crop,{left:250,top:80,width:300,height:400});
  function axis(bins, index) {
    const data=new Float32Array(133*bins);
    for(let i=0;i<133;i++) data[i*bins + index] = .8;
    return {data,dims:[1,133,bins]};
  }
  const x = axis(576,288), y = axis(768,384);
  x.data[6*576+288]=.2; // The right shoulder is below the confidence threshold.
  const parts=decodePose(x,y,crop,800,400,true);
  assert.deepEqual(parts.map(p=>[p.kind,p.points.length]),[['body',18],['hand',21],['hand',21],['face',70]]);
  assert.deepEqual(parts[0].points[0],[.5,.7]);
  assert.equal(parts[0].points[2],null); assert.equal(parts[0].points[1],null);
  assert.deepEqual(parts[3].points.slice(-2),[null,null]);
  assert.deepEqual(decodePose(x,y,crop,800,400,false),parts.slice(0,1));
  assert.deepEqual(decodePose(x,y,{...crop,top:401},800,400,true),[]);
});

test('YOLOX keeps distinct people and removes overlapping detections at different strides', () => {
  const out=new Float32Array(3549*85);
  function put(row,cx,cy,w,h,score) { out.set([cx,cy,Math.log(w),Math.log(h),1,score],row*85); }
  put(0,3,3,6,6,.99);
  put(52*52,1.5,1.5,3,3,.95);
  put(20,0,3,5,6,.85);
  assert.equal(personBoxes(out,1).length,2);
  assert.deepEqual(personBoxes(new Float32Array(out.length),1),[]);
});

test('new and existing preprocessors default to DWPose and preserve an explicit MediaPipe selection', () => {
  const node={id:'p',type:'text',position:{x:0,y:0},data:{text:'',task:'pose'}};
  const graph={nodes:[node],edges:[]};
  assert.equal(poseDetectorOf(node.data),'dwpose');
  node.data.poseDetector='mediapipe';validateGraph(graph);assert.equal(poseDetectorOf(node.data),'mediapipe');
  node.data.poseDetector='dwpose';validateGraph(graph);
  node.data.poseDetector='unknown';assert.throws(()=>validateGraph(graph),/pose detector/);
  node.data.poseDetector='dwpose';delete node.data.task;assert.throws(()=>validateGraph(graph),/pose detector/);
});

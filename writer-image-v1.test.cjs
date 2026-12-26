const assert=require('node:assert/strict');
const test=require('node:test');
require('./writer-image-v1.js');
const W=globalThis.WriterImageV1;
test('landscape / portrait / square / no upscale',()=>{
 assert.deepEqual(W.dimensions(2400,1800),{width:1280,height:960,scaled:true});
 assert.deepEqual(W.dimensions(800,2560),{width:600,height:1920,scaled:true});
 assert.deepEqual(W.dimensions(2000,2000),{width:1280,height:1280,scaled:true});
 assert.deepEqual(W.dimensions(640,480),{width:640,height:480,scaled:false});
 assert.throws(()=>W.dimensions(0,1));
});
test('GIF detected as preserve-or-reject, JPEG recognized',()=>{
 const gif=new Uint8Array([71,73,70,56,57,97,1,0,2,0]);
 const f=W.formatInfo(gif);assert.equal(f.gif,true);assert.equal(f.animated,true);assert.equal(f.sourceHeight,2);
 assert.equal(W.formatInfo(Uint8Array.of(255,216,255)).jpeg,true);
});
test('PNG structured parser rejects malformed length; APNG is not silently flattened',()=>{
 const p=new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,1,97,99,84,76,9]);
 assert.equal(W.formatInfo(p).malformed,true);
 const valid=Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,0,97,99,84,76,0,0,0,0,0,0,0,0,73,69,78,68,0,0,0,0]);
 assert.equal(W.formatInfo(valid).animated,true);assert.equal(W.formatInfo(valid).malformed,false);
});

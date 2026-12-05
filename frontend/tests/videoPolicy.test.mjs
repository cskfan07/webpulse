import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { videoPolicy, needsFragment, validVideoAsset, autoplayDecision, previewControl } from '../dist-tests/features/video/videoPolicy.js';
const now=100000;
const base={optimizationEnabled:true,monitoring:true,latestSample:{reachable:true,browserOnline:true,timestamp:now},forecast:{preventiveActionRecommended:false,issuedAt:now},prediction:{state:'healthy'}};
const warning={...base,forecast:{preventiveActionRecommended:true,issuedAt:now}};
test('shadow mode retains high quality and normal buffer even with a warning',()=>{
  const p=videoPolicy({...warning,optimizationEnabled:false},now,false); assert.equal(p.quality,'high'); assert.equal(p.targetSeconds,4); assert.equal(p.hold,false);
});
test('fresh warning expands only active video lookahead and lowers quality',()=>{
  const p=videoPolicy(warning,now,true); assert.equal(p.quality,'low'); assert.equal(p.targetSeconds,8); assert.equal(p.predictive,true);
  assert.equal(videoPolicy(warning,now+16000,true).predictive,false);
  assert.equal(videoPolicy({...warning,monitoring:false},now,true).predictive,false);
});
test('unreachable holds downloads and observed degradation uses lower standard lookahead',()=>{
  assert.equal(videoPolicy(base,now,false).hold,true);
  assert.equal(videoPolicy({...base,latestSample:{...base.latestSample,reachable:false}},now,true).hold,true);
  const p=videoPolicy({...base,prediction:{state:'degrading'}},now,true); assert.equal(p.quality,'low'); assert.equal(p.targetSeconds,4);
});
test('lookahead stops at buffer target and never downloads beyond final fragment',()=>{
  assert.equal(needsFragment(2,18,2,0,4),false); assert.equal(needsFragment(2,18,2,0,8),true); assert.equal(needsFragment(18,18,2,35,8),false);
});
test('video allowlist excludes external, private and oversized assets',()=>{
  assert.equal(validVideoAsset({path:'/media/video/laptop/high/seg-01.m4s',bytes:1024}),true);
  for(const path of ['/api/account/me','https://example.com/media/video/laptop/high/init.mp4','/media/video/laptop/high/../init.mp4','/media/video/laptop/high/init.mp4?x=1']) assert.equal(validVideoAsset({path,bytes:1}),false);
  assert.equal(validVideoAsset({path:'/media/video/laptop/high/init.mp4',bytes:1024*1024+1}),false);
});
const manifestText=readFileSync(new URL('../src/features/video/videoManifest.ts',import.meta.url),'utf8');
const manifest=JSON.parse(manifestText.split(' = ')[1].trim().replace(/;$/,''));
function boxes(data,start=0,end=data.length){const out=[];for(let p=start;p+8<=end;){const size=data.readUInt32BE(p); assert.ok(size>=8&&p+size<=end);out.push({name:data.toString('ascii',p+4,p+8),start:p+8,end:p+size});p+=size;}return out;}
function readAsset(asset){assert.ok(validVideoAsset(asset));const file=readFileSync(new URL('../../backend'+asset.path,import.meta.url));assert.equal(file.length,asset.bytes);return file;}
test('real bundled MP4 fragments have measured sizes and aligned decode times',()=>{
  assert.equal(Object.keys(manifest).length,4);
  for(const video of Object.values(manifest)){
    assert.equal(video.high.mime,video.low.mime);assert.equal(video.duration,36);assert.equal(video.high.segments.length,18);assert.equal(video.low.segments.length,18);
    const times={};const sizes={};
    for(const q of ['high','low']){
      assert.ok(boxes(readAsset(video[q].init)).some(x=>x.name==='moov'));
      times[q]=video[q].segments.map(asset=>{const data=readAsset(asset);const root=boxes(data);assert.ok(root.some(x=>x.name==='mdat'));const moof=root.find(x=>x.name==='moof');const traf=boxes(data,moof.start,moof.end).find(x=>x.name==='traf');const tfdt=boxes(data,traf.start,traf.end).find(x=>x.name==='tfdt');return data[tfdt.start]===1?Number(data.readBigUInt64BE(tfdt.start+4)):data.readUInt32BE(tfdt.start+4);});
      sizes[q]=video[q].segments.reduce((sum,x)=>sum+x.bytes,video[q].init.bytes);
    }
    assert.deepEqual(times.high,times.low);assert.equal(times.high[0],0);assert.ok(times.high.every((t,i)=>i===0||t>times.high[i-1]));assert.ok(sizes.low<sizes.high);
  }
});

test('delivery estimates use actual completed-body time and expire', async()=>{
  const {observeDelivery,estimatedDeliveryMs}=await import('../dist-tests/features/video/videoPolicy.js');
  const d=observeDelivery(20000,2000,now);
  assert.equal(estimatedDeliveryMs(30000,d,now+1000),3000);
  assert.equal(estimatedDeliveryMs(30000,d,now+15001),null);
  assert.equal(estimatedDeliveryMs(30000,d,now-1),null);
  assert.equal(observeDelivery(20000,0,now),null);
});
test('active modes downgrade before state change when fragment delivery threatens buffer',async()=>{
  const {bufferedVideoPolicy}=await import('../dist-tests/features/video/videoPolicy.js');
  assert.equal(bufferedVideoPolicy(base,now,true,.5,2,'high',2200).quality,'low');
  assert.equal(bufferedVideoPolicy(base,now,true,3,2,'high',500).quality,'high');
  assert.equal(bufferedVideoPolicy(base,now,true,0,2,null,null).quality,'high');
  assert.equal(bufferedVideoPolicy({...base,optimizationEnabled:false},now,true,0,2,'low',5000,true).quality,'high');
  assert.equal(bufferedVideoPolicy(warning,now,true,3,2,'high',100).targetSeconds,8);
  assert.equal(bufferedVideoPolicy(base,now,false,3,2,'high',100).hold,true);
});
test('quality recovery requires fresh healthy probe, buffer and delivery headroom',async()=>{
  const {bufferedVideoPolicy}=await import('../dist-tests/features/video/videoPolicy.js');
  assert.equal(bufferedVideoPolicy(base,now,true,.5,2,'low',500).quality,'low');
  assert.equal(bufferedVideoPolicy(base,now,true,3,2,'low',1500).quality,'low');
  assert.equal(bufferedVideoPolicy({...base,prediction:{state:'warming-up'}},now,true,3,2,'low',500).quality,'low');
  assert.equal(bufferedVideoPolicy(base,now,true,3,2,'low',500).quality,'high');
  assert.equal(bufferedVideoPolicy(base,now,true,3,2,'low',null).quality,'low');
  assert.equal(bufferedVideoPolicy(base,now,true,3,2,'high',500,true).quality,'low');
});
test('replacement accounts for remaining bytes, both RTTs and buffer; complete bodies retained',async()=>{
  const {shouldReplaceHighTransfer}=await import('../dist-tests/features/video/videoPolicy.js');
  const p={received:4096,total:40000,elapsedMs:500};
  assert.equal(shouldReplaceHighTransfer(p,7000,.1,400),true);
  assert.equal(shouldReplaceHighTransfer({...p,received:39000},7000,.1,400),false);
  assert.equal(shouldReplaceHighTransfer({...p,received:40000},7000,.1,400),false);
  assert.equal(shouldReplaceHighTransfer(p,7000,8,400),false);
  assert.equal(shouldReplaceHighTransfer(p,7000,.1,3000),false);
  assert.equal(shouldReplaceHighTransfer({...p,received:1024},7000,.1,400),false);
  assert.equal(shouldReplaceHighTransfer({...p,elapsedMs:100},7000,.1,400),false);
});

test('dynamic upload manifest permits only aligned immutable local renditions', async()=>{
  const {validUploadedVideo}=await import('../dist-tests/features/video/videoPolicy.js');
  const root='/media/video/upload-'+'a'.repeat(32);
  const rendition=(q,h)=>({height:h,mime:'video/mp4; codecs="avc1.42c01f"',init:{path:`${root}/${q}/init.mp4`,bytes:100},segments:[{path:`${root}/${q}/seg-01.m4s`,bytes:1000}]});
  const v={duration:2,segmentSeconds:2,illustration:false,high:rendition('high',720),low:rendition('low',360)};
  assert.ok(validUploadedVideo(v));assert.ok(validVideoAsset(v.high.init));
  assert.equal(validUploadedVideo({...v,duration:4}),false);
  assert.equal(validUploadedVideo({...v,duration:62}),false);
  assert.equal(validUploadedVideo({...v,low:{...v.low,init:{...v.low.init,path:v.low.init.path.replace('a'.repeat(32),'b'.repeat(32))}}}),false);
  assert.equal(validUploadedVideo({...v,high:{...v.high,segments:[{path:'/api/account/me',bytes:20}]}}),false);
  assert.equal(validUploadedVideo({...v,high:{...v.high,segments:[{path:v.high.segments[0].path,bytes:1048577}]}}),false);
  assert.equal(validUploadedVideo({...v,low:{...v.low,segments:[null]}}),false);
});

test('uploaded muxed H264 AAC manifest must use identical supported codecs', async()=>{
  const {validUploadedVideo}=await import('../dist-tests/features/video/videoPolicy.js');
  const root='/media/video/upload-'+'b'.repeat(32);
  const mime='video/mp4; codecs="avc1.42c01f, mp4a.40.2"';
  const rendition=(q,h)=>({height:h,mime,init:{path:`${root}/${q}/init.mp4`,bytes:100},segments:[{path:`${root}/${q}/seg-01.m4s`,bytes:1000}]});
  const v={duration:2,segmentSeconds:2,illustration:false,high:rendition('high',720),low:rendition('low',360)};
  assert.ok(validUploadedVideo(v));
  assert.equal(validUploadedVideo({...v,low:{...v.low,mime:'video/mp4; codecs="avc1.42c01f"'}}),false);
  assert.equal(validUploadedVideo({...v,high:{...v.high,mime:'audio/mpeg'},low:{...v.low,mime:'audio/mpeg'}}),false);
});

const previewContext = {online:true,visible:true,reducedMotion:false,saveData:false};
const previewSamples = [{timestamp:now-5000,reachable:true,browserOnline:true,responseMs:40},{timestamp:now,reachable:true,browserOnline:true,responseMs:45}];
const previewSignals = {...base,latestSample:previewSamples[1],recentSamples:previewSamples,signals:{bandwidth:{timestamp:now,mbps:5}}};
test('autoplay admits only fresh stable network with actual download headroom',()=>{
  assert.equal(autoplayDecision(previewSignals,manifest.laptop,now,previewContext).allowed,true);
  assert.equal(autoplayDecision({...previewSignals,signals:{bandwidth:null}},manifest.laptop,now,previewContext).allowed,false);
  assert.equal(autoplayDecision({...previewSignals,signals:{bandwidth:{timestamp:now,mbps:.05}}},manifest.laptop,now,previewContext).allowed,false);
  assert.equal(autoplayDecision(previewSignals,manifest.laptop,now+21000,previewContext).allowed,false);
  assert.equal(autoplayDecision({...previewSignals,recentSamples:[previewSamples[1]]},manifest.laptop,now,previewContext).allowed,false);
  assert.equal(autoplayDecision({...previewSignals,recentSamples:[{...previewSamples[0],reachable:false},previewSamples[1]]},manifest.laptop,now,previewContext).allowed,false);
});
test('autoplay is held for predicted degradation, offline, shadow and accessibility preferences',()=>{
  for(const change of [{optimizationEnabled:false},{prediction:{state:'degrading'}},{forecast:warning.forecast},{monitoring:false}]) assert.equal(autoplayDecision({...previewSignals,...change},manifest.laptop,now,previewContext).allowed,false);
  for(const change of [{online:false},{visible:false},{reducedMotion:true},{saveData:true}]) assert.equal(autoplayDecision(previewSignals,manifest.laptop,now,{...previewContext,...change}).allowed,false);
});


test('gallery hides manual launch while an eligible automatic preview is pending',()=>{
  for(const selected of [true,false]){
    assert.equal(previewControl(true,true,true,selected),'preparing');
    assert.equal(previewControl(true,false,true,selected),'manual');
    assert.equal(previewControl(false,true,true,selected),'none');
  }
  assert.equal(previewControl(true,true,false,false),'none');
  assert.equal(previewControl(true,true,false,true),'manual'); // explicit close retains control
});
test('a fresh healthy recovery can admit preview after the former twelve-second window',()=>{
  const later=now+45000;
  const recovered=previewSamples.map(p=>({...p,timestamp:p.timestamp+45000}));
  assert.equal(autoplayDecision({...previewSignals,prediction:{state:'degrading'}},manifest.laptop,now,previewContext).allowed,false);
  const decision=autoplayDecision({...previewSignals,latestSample:recovered[1],recentSamples:recovered,signals:{bandwidth:{timestamp:later,mbps:5}}},manifest.laptop,later,previewContext);
  assert.equal(decision.allowed,true);
  assert.equal(previewControl(true,decision.allowed,true,false),'preparing');
});

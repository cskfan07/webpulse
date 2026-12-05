import test from 'node:test';
import assert from 'node:assert/strict';
import { galleryMedia, galleryIndex, adjacentMedia } from '../dist-tests/features/products/galleryMedia.js';

const product = {id:'laptop', high_image:'/media/laptop-high.webp', media:[{id:'overview',label:'Overview'},{id:'detail',label:'Detail crop'}]};
function uploaded(c) {
  const root='/media/video/upload-'+c.repeat(32);
  const rendition=(q,h)=>({height:h,mime:'video/mp4; codecs="avc1.42c01f, mp4a.40.2"',init:{path:`${root}/${q}/init.mp4`,bytes:100},segments:[{path:`${root}/${q}/seg-01.m4s`,bytes:1000}]});
  return {duration:2,segmentSeconds:2,illustration:false,high:rendition('high',720),low:rendition('low',360)};
}
test('unified gallery retains images and bundled clip, navigates across media types with bounded ends',()=>{
  const items=galleryMedia(product);
  assert.deepEqual(items.map(i=>i.kind),['image','image','video']);
  assert.equal(items[2].manifest.illustration,true);
  assert.equal(adjacentMedia(items,items[0].id,-1),undefined);
  assert.equal(adjacentMedia(items,items[1].id,1),items[2].id);
  assert.equal(adjacentMedia(items,items[2].id,-1),items[1].id);
  assert.equal(adjacentMedia(items,items[2].id,1),undefined);
});
test('uploaded clips replace bundled clip, preserve order, deduplicate and reject invalid media',()=>{
  const a=uploaded('a'), b=uploaded('b');
  const items=galleryMedia({...product,videos:[a,{duration:4},b,a]});
  assert.deepEqual(items.slice(2).map(i=>i.manifest),[a,b]);
  assert.equal(galleryIndex(items,items[3].id),3);
  assert.deepEqual(galleryMedia({...product,video:a}).slice(2).map(i=>i.manifest),[a]);
  assert.equal(galleryMedia({...product,videos:[a],video_disabled:true}).length,2);
});
test('missing images and removed selections use a safe fallback without reviving disabled or invalid clips',()=>{
  const items=galleryMedia({...product,media:[],video_disabled:true});
  assert.equal(items.length,1);
  assert.equal(items[0].kind,'image');
  assert.equal(galleryIndex(items,'video:removed'),0);
  assert.equal(galleryMedia({...product,high_image:'/media/changed-high.webp'}).length,2);
  assert.equal(galleryMedia({...product,video:{duration:3}}).length,2);
});

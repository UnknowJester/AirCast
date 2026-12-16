import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {videoLimits} from './profiles.mjs'
import {makeAudioPacer,packetMs,encodeVerbatim} from './audio-transport.mjs'

test('Full HD 60 negotiates receiver limits and keeps both 30 fps profiles',()=>{
 assert.deepEqual(videoLimits('1080-60',60),{width:1920,height:1080,fps:60})
 for(const rate of [24,30,50,59.94])assert.equal(videoLimits('1080-60',rate).fps,rate)
 for(const rate of [undefined,0,120])assert.equal(videoLimits('1080-60',rate).fps,60)
 assert.deepEqual(videoLimits('1080',60),{width:1920,height:1080,fps:30})
 assert.deepEqual(videoLimits('720',60),{width:1280,height:720,fps:30})
})
test('ALAC payload matches bitwise reference including edges and channel ordering',()=>{
 let seed=127
 for(let k=0;k<32;k++){
  const pcm=Buffer.alloc(1408)
  for(let i=0;i<704;i++){
   seed=(Math.imul(seed,1664525)+1013904223)>>>0
   pcm.writeUInt16LE(k<4?[0,32767,32768,65535][k]:seed>>>16,i*2)
  }
  let bits='001'+'0'.repeat(19)+'1'
  for(let j=0;j<pcm.length;j+=2)bits+=pcm.readUInt16LE(j).toString(2).padStart(16,'0')
  bits+='111000000'
  const expected=Buffer.from(bits.match(/.{8}/g).map(s=>parseInt(s,2)))
  assert.deepEqual(encodeVerbatim(pcm),expected)
 }
})
test('sporadic batches drain at the 44.1 kHz cadence, without accumulating delay',()=>{
 let clock=0,timer=null
 const deliveries=[]
 const p=makeAudioPacer(i=>deliveries.push({i,t:clock}),()=>clock,(cb,ms)=>(timer={cb,at:clock+ms}),()=>timer=null)
 function advance(t){
  while(timer && timer.at<=t){const a=timer;timer=null;clock=a.at;a.cb()}
  clock=t
 }
 for(let i=0;i<3000;i+=3){
  advance(i*packetMs)
  p.push(i);p.push(i+1);p.push(i+2)
 }
 advance(3010*packetMs)
 assert.equal(deliveries.length,3000)
 for(let i=0;i<deliveries.length;i++){
   assert.equal(deliveries[i].i,i)
   assert.ok(Math.abs(deliveries[i].t-(i+2)*packetMs)<1)
 }
 p.push(3000);p.close();advance(3030*packetMs);assert.equal(deliveries.length,3000)
})

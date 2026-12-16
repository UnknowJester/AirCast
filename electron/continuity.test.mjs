import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {makeAudioPacer,packetMs} from './audio-transport.mjs'

const block=(value=1)=>({data:new Uint8Array(1408).fill(value)})
function simulation(cinema){
  let time=0,timer=null,sent=0,padding=0,markers=0,maxGap=0,prev=null
  function later(fn,ms){
    assert.equal(timer,null,'duplicate timer')
    return timer={fn,at:time+ms}
  }
  function cancel(id){assert.equal(id,timer);timer=null}
  const pacer=makeAudioPacer(p=>{
    if(prev!==null)maxGap=Math.max(maxGap,time-prev)
    prev=time
    sent++
    if(p.padding){
      assert(!p.data.some(Boolean))
      assert(!p.resync)
      padding++
    }
    if(p.resync){assert(p.data.some(Boolean));markers++}
  },()=>time,later,cancel,cinema,true)
  const advance=ms=>{
    const goal=time+ms
    while(timer && timer.at<=goal){
      time=timer.at
      const {fn}=timer
      timer=null
      fn()
    }
    time=goal
  }
  function play(count,value=1){
    for(let i=0;i<count;i++){pacer.push(block(value));advance(packetMs)}
  }
  return {advance,play,pacer,stats:()=>({sent,padding,markers,maxGap,armed:!!timer})}
}
for(const cinema of [true,false]){
 test('missing callbacks preserve the stream and restart once per pause, cinema='+cinema,()=>{
   const {advance,play,pacer,stats}=simulation(cinema)
   advance(20000)
   assert.equal(stats().sent,0)
   play(500)
   assert.equal(stats().padding,0)
   let markers=0
   for(const pause of [10,30,60,120]){
     const {padding}=stats()
     advance(pause*1000)
     assert(stats().padding-padding>pause*124-20)
     assert(pacer.stats().filling)
     assert.equal(stats().markers,markers)
     play(250)
     assert(!pacer.stats().filling)
     assert.equal(stats().markers,++markers)
     assert.equal(pacer.stats().dropped,0)
     assert(stats().maxGap<52)
   }
   advance(150)
   pacer.close()
   const end=stats()
   assert(!end.armed)
   play(5)
   advance(5000)
   assert.deepEqual(stats(),end)
 })
 test('silent PCM is valid input and a graph restart reanchors only once, cinema='+cinema,()=>{
   const {play,pacer,stats}=simulation(cinema)
   play(200)
   play(50,0)
   play(80)
   assert.equal(stats().markers,0)
   play(1600,0)
   assert.equal(stats().markers,0)
   play(80)
   assert.equal(stats().markers,1)
   pacer.push({...block(0),restart:true})
   play(20,0)
   assert.equal(stats().markers,1)
   play(200)
   assert.equal(stats().markers,2)
   assert.equal(stats().padding,0)
   pacer.close()
 })
}
test('empty worklet inputs advance the sample index without repeating old sound',()=>{
 const ctx={AudioWorkletProcessor:class{port={}},currentFrame:0,registerProcessor(_,Ctor){ctx.processor=new Ctor()}}
 runInNewContext(readFileSync(new URL('../src/capture.worklet.js',import.meta.url),'utf8'),ctx)
 const out=[]
 ctx.processor.port.onmessage({data:{postMessage:p=>out.push(p)}})
 for(let i=0;i<11;i++){
   ctx.currentFrame=i*128
   assert.equal(ctx.processor.process(i===0||i===10?[[new Float32Array(128).fill(.25)]]:[[]]),true)
 }
 assert.deepEqual(out.map(p=>p.start),[0,352,704,1056])
 const pcm=out.flatMap(p=>Array.from(p.samples))
 assert(pcm.slice(0,256).every(v=>v===.25))
 assert(pcm.slice(256,-256).every(v=>v===0))
 assert(pcm.slice(-256).every(v=>v===.25))
})

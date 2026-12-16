import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {makeProcessor,makeConverter,sample16,makeSampleClock} from './cinema-audio.mjs'
import {makeAudioPacer,packetMs} from './audio-transport.mjs'

test('a late first device callback cannot introduce a permanent 450 ms audio lead',()=>{
 const origin=1700000000000
 const clock=makeSampleClock(44100,origin)
 clock.input(0,352,origin+450+packetMs)
 const first=clock.next()
 assert.ok(Math.abs(first-(origin+450)*1000)<=1)
 clock.input(352,352,origin+1500)
 assert.ok(Math.abs(clock.next()-first-packetMs*1000)<1)
})

test('capture timestamps are monotonic through batched worker delivery and a real input gap',()=>{
 const origin=1700000000100.125
 const clock=makeSampleClock(48000,origin)
 let samples=0
 const times=[]
 const convert=makeProcessor(48000,0,()=>times.push(clock.next()))
 for(let i=0;i<4000;i++){
   if(i===1300)samples+=24000
   clock.input(samples,352)
   convert.push(new Float32Array(704))
   samples+=352
 }
 assert.equal(times[0],Math.round(origin*1000))
 const deltas=times.slice(1).map((t,i)=>t-times[i])
 assert.equal(deltas.filter(dt=>dt>500000).length,1)
 assert(deltas.every(dt=>dt===7981||dt===7982||dt===507981||dt===507982))
 assert(Math.abs((times.at(-1)-times[0])-(times.length-1)*352e6/44100-500000)<1.1)
})

test('worklet, transferred blocks and worker preserve stereo at 44100 Hz',()=>{
 const src=readFileSync(new URL('../src/capture.worklet.js',import.meta.url),'utf8')
 let Worklet
 const packets=[]
 const dsp=makeProcessor(44100,0,b=>packets.push(new Int16Array(b.buffer)))
 const scope={currentFrame:0,AudioWorkletProcessor:class{port={}},registerProcessor:(name,C)=>{Worklet=C}}
 runInNewContext(src,scope)
 const w=new Worklet()
 let samples=0
 w.port.onmessage({data:{postMessage:m=>{assert.equal(m.start,samples);samples+=352;dsp.push(m.samples)}}})
 for(let n=0;n<110;n++){
   const l=Float32Array.from({length:128},(_,i)=>(n*128+i)/32767)
   const r=Float32Array.from({length:128},(_,i)=>-(n*128+i)/32768)
   scope.currentFrame=n*128;w.process([[l,r]])
 }
 assert.equal(packets.length,40)
 packets.forEach((p,k)=>{
   assert.equal(p.byteLength,1408)
   for(let j=0;j<352;j++){
     const v=k*352+j; assert.equal(p[2*j],v);assert.equal(p[2*j+1],v===0?0:-v)
   }
 })
})
test('rate conversion is continuous and suppresses foldover without mixing channels',()=>{
 // Two independent laboratory probes. No sound device or file playback.
 let count=0,power=0,rejected=0,residual=0
 const convert=makeConverter(48000,(l,r)=>{
   if(count>256){
     power+=l*l
     rejected+=r*r
     residual+=(l-.45*Math.sin(2*Math.PI*1000*count/44100))**2
   }
   count++
 })
 for(let t=0;t<48000;t+=128){
   const b=new Float32Array(256)
   for(let j=0;j<128;j++){
     b[2*j]=.45*Math.sin(2*Math.PI*1000*(t+j)/48000)
     b[2*j+1]=.45*Math.sin(2*Math.PI*23400*(t+j)/48000)
   }
   convert(b)
 }
 assert.equal(count,Math.ceil((48000-32)*44100/48000))
 const snr=10*Math.log10(power/residual),rejection=10*Math.log10(power/rejected)
 assert.ok(snr>70,'SNR '+snr)
 assert.ok(rejection>60,'Rejection '+rejection)
 console.log('SNR '+snr.toFixed(1)+' dB; rejection '+rejection.toFixed(1)+' dB')
})
test('phase and channel order at 32, 48 and 96 kHz are independent of input block size',()=>{
 for(const rate of [32000,48000,96000]){
   let i=0
   const convert=makeConverter(rate,(l,r)=>{
     if(i>100){assert.ok(Math.abs(l-.25)<1e-5);assert.ok(Math.abs(r+.375)<1e-5)}
     i++
   })
   for(const count of [129,351,1500,377,33]){
     convert(Float32Array.from({length:count*2},(_,i)=>i%2?-.375:.25))
   }
   assert.equal(i,Math.ceil((2390-32)*44100/rate))
 }
})
test('positive and zero offsets delay exactly the intended samples and mute clears history',()=>{
 for(const delay of [0,10,120,500]){
   const out=[]
   const dsp=makeProcessor(44100,delay,frame=>out.push(...new Int16Array(frame.buffer)))
   const data=new Float32Array(352*2*66)
   data[0]=1;data[1]=-1
   dsp.push(data)
   assert.equal(out.findIndex(x=>x!==0),Math.round(44.1*delay)*2)
   assert.equal(out[Math.round(44.1*delay)*2],32767)
   assert.equal(out[Math.round(44.1*delay)*2+1],-32768)
   dsp.push(data.fill(.5))
   dsp.mute(true);out.length=0;dsp.push(data)
   assert(out.every(x=>x===0))
   dsp.mute(false);dsp.offset(0);dsp.push(data)
   assert.equal(out.at(-1),sample16(.5))
 }
})
test('adaptive buffer handles scheduler stalls, drains on time and closes without sending stale samples',()=>{
 let time=0,timer=null
 const deliveries=[]
 const p=makeAudioPacer(i=>deliveries.push(i),()=>time,(cb,ms)=>(timer={cb,at:time+ms}),()=>timer=null,true)
 function advance(t){
   while(timer && timer.at<=t){const a=timer;timer=null;time=a.at;a.cb()}
   time=t
 }
 let high=0
 for(let i=0;i<3200;i++){
   const packetTime=i*packetMs
   const batch=i<500?Math.floor(i/4)*4*packetMs:packetTime
   advance(batch)
   p.push(i)
   high=Math.max(high,p.stats().targetMs)
 }
 advance(3240*packetMs)
 assert.equal(p.stats().dropped,0)
 assert.equal(deliveries.length,3200)
 assert.ok(high>p.stats().targetMs)
 assert.ok(deliveries.every((value,i)=>value===i))
 for(let i=0;i<60;i++)p.push(i)
 assert.equal(p.stats().queued,16);assert.equal(p.stats().dropped,44)
 p.close();advance(time+500);assert.equal(deliveries.length,3200)
})

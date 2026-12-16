import {makeProcessor,makeSampleClock} from '../electron/cinema-audio.mjs'
let dsp
self.onmessage=({data})=>{
 if(data.kind==='offset'){dsp?.offset(data.value);return}
 if(data.kind==='mute'){dsp?.mute(data.value);return}
 const {port,rate,offset,epoch}=data
 const clock=makeSampleClock(rate,epoch)
 // Audio and video use the same epoch. Derive subsequent audio timing from
 // sample counts, independently of message batching on the renderer thread.
 dsp=makeProcessor(rate,offset,(bytes,clips)=>{
   self.postMessage({data:bytes,timestamp:clock.next(),clips},[bytes.buffer])
 })
 port.onmessage=({data:{samples,start}})=>{
   clock.input(start,samples.length/2,performance.timeOrigin+performance.now())
   dsp.push(samples)
 }
 self.postMessage({ready:true})
}

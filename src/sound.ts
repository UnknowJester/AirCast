import CinemaWorker from './cinema-worker.mjs?worker&inline'

export const musicConstraints:MediaTrackConstraints={
  channelCount:{ideal:2},echoCancellation:false,autoGainControl:false,noiseSuppression:false
}

import workletURL from './capture.worklet.js?url&no-inline'

export type SoundState='starting'|'running'|'recovering'|'failed'|'ended'
export type SoundControl={
 stop:()=>void
 adjust:(ms:number)=>void
 mute:(on:boolean)=>void
 recover:()=>void
}
type Packet={data:Uint8Array,timestamp:number,clips:number,restart?:boolean}

// The display stream owns the track. Only the graph is disposable.
export function captureSound(stream:MediaStream,initial:number,report:(info:string)=>void,state:(value:SoundState)=>void):SoundControl{
 const track=stream.getAudioTracks()[0]
 let offset=initial, muted=false, closed=false, generation=0, attempts=0
 let graph:ReturnType<typeof createGraph>|undefined
 let last=0, runningSince=0, status:SoundState='starting', restart=false
 function update(value:SoundState){
   if(status!==value){status=value;state(value)}
 }
 function release(){
   generation++
   graph?.stop()
   graph=undefined
 }
 function ended(){release();update('ended')}
 function begin(){
   if(closed)return
   if(!track || track.readyState==='ended'){ended();return}
   release()
   const id=generation
   restart=id>1
   last=performance.now()
   runningSince=0
   update(restart?'recovering':'starting')
   try{
     graph=createGraph(track,()=>offset,()=>muted,info=>{if(id===generation)report(info)},packet=>{
       if(id!==generation || track.readyState==='ended')return
       last=performance.now()
       if(!runningSince)runningSince=last
       if(last-runningSince>5000)attempts=0
       if(muted)packet.data.fill(0)
       if(restart){packet.restart=true;restart=false}
       ;(window as any).airspanDesktop.sendAirPlayAudioFrame(packet)
       update('running')
     },()=>{if(id===generation)failed()})
   }catch{failed()}
 }
 function failed(){
   release()
   last=performance.now()
   update(attempts>=2?'failed':'recovering')
 }
 function recover(){
   if(closed || status==='recovering')return
   attempts=0
   begin()
 }
 const check=()=>{
   if(closed || status==='ended'||status==='failed')return
   if(!track || track.readyState==='ended'){ended();return}
   const age=performance.now()-last
   if(graph && age<1000)return
   graph?.resume()
   // A muted track can be healthy for minutes. Only missing callbacks on
   // a live, unmuted track indicate a possible processing stall.
   if(graph && (track.muted || age<(status==='running'?2500:6500)))return
   if(!graph && age<750*(attempts+1))return
   if(attempts>=2){failed();return}
   attempts++
   begin()
 }
 const wake=()=>{last=performance.now();graph?.resume()}
 track?.addEventListener('ended',ended)
 track?.addEventListener('unmute',wake)
 const timer=window.setInterval(check,500)
 begin()
 return {
   stop(){if(closed)return;closed=true;clearInterval(timer);track?.removeEventListener('ended',ended);track?.removeEventListener('unmute',wake);release()},
   adjust(value){offset=value;graph?.adjust(value)},
   mute(value){muted=value;graph?.mute(value)},
   recover
 }
}

function createGraph(track:MediaStreamTrack,getOffset:()=>number,getMuted:()=>boolean,report:(info:string)=>void,push:(p:Packet)=>void,failed:()=>void){
 let stopped=false,ctx:AudioContext|undefined,source:MediaStreamAudioSourceNode|undefined
 let worker:Worker|undefined,channel:MessageChannel|undefined,node:AudioWorkletNode|ScriptProcessorNode|undefined
 const stop=()=>{
   if(stopped)return
   stopped=true
   source?.disconnect();node?.disconnect()
   if(node && 'port' in node)node.port.close()
   else if(node)node.onaudioprocess=null
   channel?.port1.close();channel?.port2.close();worker?.terminate()
   void ctx?.close().catch(()=>{})
 }
 const error=()=>{if(!stopped)failed()}
 async function start(){
   try{await track.applyConstraints(musicConstraints)}catch{/* Some drivers expose read-only audio settings. */}
   if(stopped)return
   const settings=track.getSettings()
   try{ctx=new AudioContext({sampleRate:settings.sampleRate||48000,latencyHint:'interactive'})}
   catch{ctx=new AudioContext({latencyHint:'interactive'})}
   source=ctx.createMediaStreamSource(new MediaStream([track]))
   const processorWorker=worker=new CinemaWorker()
   const pipe=channel=new MessageChannel()
   processorWorker.onerror=error
   processorWorker.onmessageerror=error
   processorWorker.onmessage=({data})=>{if(!stopped&&!data.ready)push(data)}
   await ctx.resume()
   if(stopped)return
   const epoch=performance.timeOrigin+performance.now()-ctx.currentTime*1000
   processorWorker.postMessage({port:pipe.port2,rate:ctx.sampleRate,offset:getOffset(),epoch},[pipe.port2])
   if(getMuted())processorWorker.postMessage({kind:'mute',value:true})
   try{
     await ctx.audioWorklet.addModule(workletURL)
     if(stopped)return
     const processor=new AudioWorkletNode(ctx,'aircast-capture',{numberOfInputs:1,numberOfOutputs:0})
     node=processor
     processor.onprocessorerror=error
     processor.port.postMessage(pipe.port1,[pipe.port1])
   }catch{
     if(stopped)return
     // Fallback still uses the same worker, resampler and sample clock.
     const processor=ctx.createScriptProcessor(512,2,2)
     node=processor
     const rate=ctx.sampleRate
     processor.onaudioprocess=e=>{
       const b=e.inputBuffer,l=b.getChannelData(0),r=b.numberOfChannels>1?b.getChannelData(1):l
       const samples=new Float32Array(l.length*2)
       for(let i=0;i<l.length;i++){samples[2*i]=l[i];samples[2*i+1]=r[i]}
       const start=Math.max(0,Math.round(e.playbackTime*rate)-l.length)
       pipe.port1.postMessage({samples,start},[samples.buffer])
     }
     // The unfilled output stays silent. Never play captured PCM locally.
     processor.connect(ctx.destination)
   }
   source.connect(node)
   await ctx.resume()
   if(stopped)return
   const effects=[settings.echoCancellation,settings.autoGainControl,settings.noiseSuppression]
   const filter=effects.some(x=>x===true)?'filtri attivi':effects.every(x=>x===false)?'filtri disattivati':'filtri non dichiarati'
   const channels=settings.channelCount===2?'Stereo':settings.channelCount?settings.channelCount+' canali':'Canali non dichiarati'
   report((node && 'port' in node?'AudioWorklet':'Compatibilità')+' · '+channels+' · '+(settings.sampleRate||ctx.sampleRate)/1000+' → 44,1 kHz · '+filter)
 }
 void start().catch(error)
 return {stop,resume(){if(ctx?.state==='suspended')void ctx.resume().catch(error)},
   adjust(value:number){worker?.postMessage({kind:'offset',value})},
   mute(value:boolean){worker?.postMessage({kind:'mute',value})}}
}

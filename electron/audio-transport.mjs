// AirPlay screen audio uses 352 stereo samples at 44.1 kHz.
export const packetMs=352000/44100

// ALAC verbatim stereo, 23-bit prefix, big-endian samples and 3-bit END.
// The samples are packed one bit off a byte boundary.
export function encodeVerbatim(pcm) {
  if (pcm.byteLength!==1408) throw new RangeError('Unexpected packet size')
  const bytes=new Uint8Array(pcm.buffer,pcm.byteOffset,pcm.byteLength)
  const out=Buffer.alloc(1412)
  out[0]=0x20
  out[2]=2
  for(let i=0;i<1408;i+=2){
    const high=bytes[i+1], low=bytes[i]
    out[i+2]|=high>>>7
    out[i+3]=(high<<1)|(low>>>7)
    out[i+4]=low<<1
  }
  out[1410]|=1
  out[1411]=0xc0
  return out
}

// Anchor transmission to the sample count, not the arrival time of an IPC batch.
// Cap the backlog so a stalled renderer cannot create a lasting audio delay.
export function makeAudioPacer(send, now=()=>performance.now(), later=setTimeout, cancel=clearTimeout, cinema=false, continuous=false){
  const queue=[]
  let due=null, timer=null, closed=false
  // The desktop profile keeps the two-packet lead from AirCast 1.2.
  const floor=cinema?4:2, ceiling=cinema?9:2
  let target=floor, last=null, lastChange=0, jitter=0, gaps=0, dropped=0, peak=0
  let applied=target,depth=target
  let silentSince=null, resync=false, padding=0, filling=false, resumeAt=0
  const zeros=new Uint8Array(1408)
  function deliver(frame,at){
    if(continuous){
      if(frame.data.some(byte=>byte!==0)){
        if(resync || (silentSince!==null && at-silentSince>=750))frame.resync=true
        silentSince=null
        resync=false
      }else silentSince??=at
    }
    send(frame)
  }
  function pump(){
    timer=null
    if(closed)return
    let at=now()
    // Allow ordinary IPC jitter. If the source goes away, reuse this single
    // scheduler and advance RTP in silence until the normal lead is restored.
    if(continuous && (!queue.length || (filling && at<resumeAt))){
      const next=filling?due:due+40
      if(at>=next-.35){
        filling=true
        padding++
        deliver({data:zeros,padding:true},at)
        due=Math.max(next+packetMs,at+1)
      }
      if(!closed)timer=later(pump,Math.max(1,Math.round((filling?due:next)-at)))
      return
    }
    if(!queue.length)return
    filling=false
    if(at-due>packetMs*8){due=at-packetMs;gaps++}
    // A coarse timer may wake two packets late. Never drain an entire burst.
    for(let n=0;n<2 && queue.length && due<=at+0.35 && !closed;n++){
      const frame=queue.shift()
      // Re-center after a delayed callback, even when the queue never empties.
      // The receiver plays by RTP sample index, not by UDP arrival spacing.
      depth+=(queue.length-depth)/48
      const excess=depth-applied
      const trim=!cinema||Math.abs(excess)<1.5?0:Math.min(.035,Math.max(-.012,excess*.006))
      due+=packetMs*(1-trim)
      // Move the deadline gradually. Do not stretch, truncate or replay samples.
      const step=Math.max(-.01,Math.min(.08,target-applied))
      due+=step*packetMs
      applied+=step
      deliver(frame,at)
      at=now()
    }
    if(!closed && (continuous || queue.length))timer=later(pump,Math.max(1,Math.round(due-at+(queue.length?0:40))))
  }
  return {
    push(frame){
      if(closed)return
      const at=now()
      // Wake a pending silence deadline immediately when real data returns.
      if(continuous && !queue.length && !filling && timer!==null){
        cancel(timer)
        timer=null
      }
      if(frame.restart){
        resync=true
        queue.length=0
      }
      if(filling && !queue.length){
        resumeAt=at+target*packetMs
        applied=depth=target
        last=null
      }
      if(last!==null){
        const delta=at-last
        const error=Math.abs(delta-packetMs)
        jitter+=(error-jitter)/32
        if(delta>packetMs*4)gaps++
        if(at-lastChange>1000 && jitter>5 && target<ceiling){target++;lastChange=at}
        else if(at-lastChange>8000 && jitter<3 && target>floor){target--;lastChange=at}
      }
      last=at
      if(due===null || (!filling && !queue.length && at-due>packetMs*3)){
        due=at+packetMs*target
        applied=target;depth=target
      }
      if(queue.length>=16){queue.shift();dropped++}
      queue.push(frame)
      peak=Math.max(peak,queue.length)
      if(timer===null)pump()
    },
    stats(){return {padding,filling,queued:queue.length,peak,targetMs:Math.round(applied*packetMs),jitterMs:Math.round(jitter*10)/10,gaps,dropped}},
    close(){
      closed=true
      if(timer!==null)cancel(timer)
      timer=null
      queue.length=0
    }
  }
}

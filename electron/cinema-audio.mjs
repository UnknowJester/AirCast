// Windowed-sinc polyphase conversion. Skip filtering entirely at the AirPlay rate.
const RATE=44100, HALF=32, PHASES=512, SIZE=HALF*2

// The clock is anchored in AudioContext sample time, never in the worker
// delivery time. A delayed batch must not rewind the presentation clock.
export function makeSampleClock(rate,epoch){
  let base,expected=0,packets=0
  return {
    input(start,count,arrival){
      if(base===undefined){
        base=epoch+start*1000/rate
        // A newly resumed context may wait for its first device callback.
        // Reject a stale startup epoch only once. Never move a running clock.
        const firstBlockAt=arrival-count*1000/rate
        if(Number.isFinite(firstBlockAt) && (firstBlockAt-base>80 || base-firstBlockAt>10))
          base=firstBlockAt
      }
      else if(start>expected)base+=(start-expected)*1000/rate
      expected=Math.max(expected,start+count)
    },
    next(){return Math.round((base+packets++*352000/RATE)*1000)}
  }
}
const sinc=x=>Math.abs(x)<1e-10?1:Math.sin(Math.PI*x)/(Math.PI*x)
function filters(rate){
  const cutoff=Math.min(1,RATE/rate)*.935
  return Array.from({length:PHASES+1},(_,phase)=>{
    const h=new Float64Array(SIZE)
    let sum=0
    for(let i=0;i<SIZE;i++){
      const d=i-HALF+1-phase/PHASES
      const w=.42+.5*Math.cos(Math.PI*d/HALF)+.08*Math.cos(2*Math.PI*d/HALF)
      h[i]=cutoff*sinc(d*cutoff)*w
      sum+=h[i]
    }
    for(let i=0;i<SIZE;i++)h[i]/=sum
    return h
  })
}
export function makeConverter(rate,output){
  if(rate===RATE)return samples=>{for(let i=0;i<samples.length;i+=2)output(samples[i],samples[i+1])}
  if(!Number.isFinite(rate)||rate<8000||rate>384000)throw Error('Frequenza non valida')
  const bank=filters(rate), history=new Float32Array(512)
  let written=0, next=0
  return samples=>{
    for(let j=0;j<samples.length;j+=2){
      const offset=2*(written&255)
      history[offset]=samples[j];history[offset+1]=samples[j+1];written++
      while(Math.floor(next/RATE)+HALF<written){
        const center=Math.floor(next/RATE)
        const kernel=bank[Math.round((next%RATE)*PHASES/RATE)]
        let left=0,right=0
        for(let i=0;i<SIZE;i++){
          const idx=2*((center-HALF+1+i)&255)
          left+=history[idx]*kernel[i];right+=history[idx+1]*kernel[i]
        }
        output(left,right)
        next+=rate
      }
    }
  }
}

export const sample16=x=>Math.max(-32768, Math.min(32767, Math.round(x*(x<0?32768:32767))))
// Positive offset holds PCM in a bounded ring. Crossfade between taps rather
// than changing sample speed or pitch while the user adjusts the slider.
export function makeProcessor(rate,offset,emit){
  const ring=new Float32Array(65536)
  const tap=ms=>Math.round(Math.max(0,Math.min(500,ms||0))*RATE/1000)
  let pos=0,delay=tap(offset),desired=delay,previous=delay,fade=0,used=0,muted=false,clips=0
  let pcm=new Int16Array(704)
  const convert=makeConverter(rate,(l,r)=>{
    if(Math.abs(l)>1||Math.abs(r)>1)clips++
    ring[pos]=muted?0:l;ring[pos+1]=muted?0:r
    if(!fade&&delay!==desired){previous=delay;delay=desired;fade=441}
    const a=(pos-delay*2)&65535,b=(pos-previous*2)&65535
    const alpha=fade/441
    pcm[used++]=sample16(ring[a]*(1-alpha)+ring[b]*alpha)
    pcm[used++]=sample16(ring[a+1]*(1-alpha)+ring[b+1]*alpha)
    if(fade)fade--
    pos=(pos+2)&65535
    if(used===704){emit(new Uint8Array(pcm.buffer),clips);used=0;pcm=new Int16Array(704)}
  })
  return {push:convert,offset(ms){desired=tap(ms)},mute(value){muted=value;if(value){ring.fill(0);pcm.fill(0)}}}
}

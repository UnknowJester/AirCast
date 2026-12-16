class AirCastCapture extends AudioWorkletProcessor {
 constructor(){
  super()
  this.i=0
  this.chunk=new Float32Array(704)
  this.port.onmessage=e=>{this.pipe=e.data}
 }
 process(inputs){
  if(!this.pipe)return true
  const input=inputs[0],left=input&&input[0]
  const right=input?.[1]||left
  // An empty input is still one render quantum on the same sample clock.
  const length=left?.length||globalThis.renderQuantumSize||128
  for(let n=0;n<length;n++){
   this.chunk[this.i++]=left?.[n]??0
   this.chunk[this.i++]=right?.[n]??0
   if(this.i===704){
    // Attach the sample index before crossing threads. Delivery can be bursty.
    this.pipe.postMessage({samples:this.chunk,start:currentFrame+n+1-352},[this.chunk.buffer])
    this.i=0;this.chunk=new Float32Array(704)
   }
  }
  return true
 }
}
registerProcessor("aircast-capture",AirCastCapture)

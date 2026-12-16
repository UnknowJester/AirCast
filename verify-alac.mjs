// Independent off-line decode check. Only synthetic data in memory.
import {spawnSync} from 'node:child_process'
import {strict as assert} from 'node:assert'
import {encodeVerbatim} from './electron/audio-transport.mjs'
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
const fourcc=id=>Buffer.from(id,'ascii')
const chunk=(id,...parts)=>{
 const raw=Buffer.concat(parts)
 return Buffer.concat([fourcc(id),u32(0),u32(raw.length),raw])
}
const rate=Buffer.alloc(8)
rate.writeDoubleBE(44100)
const desc=chunk('desc',rate,fourcc('alac'),u32(1),u32(1412),u32(352),u32(2),u32(0))
const config=Buffer.concat([u32(352),Buffer.from([0,16,40,10,14,2,0,255]),u32(1412),u32(1411200),u32(44100)])
const cookie=chunk('kuki',u32(12),fourcc('frma'),fourcc('alac'),u32(36),fourcc('alac'),u32(0),config)
let seed=47
const frame=()=>{const b=Buffer.alloc(1408);for(let n=0;n<1408;n++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;b[n]=seed>>>24}return b}
const blocks=Array.from({length:128},frame)
const raw=Buffer.concat(blocks)
const input=Buffer.concat([fourcc('caff'),u32(65536),desc,cookie,chunk('data',u32(0),...blocks.map(encodeVerbatim))])
const result=spawnSync('ffmpeg',['-hide_banner','-v','error','-f','caf','-i','pipe:0','-f','s16le','pipe:1'],{input,maxBuffer:2**21,windowsHide:true})
if(result.error)throw result.error
assert.equal(result.status,0,result.stderr.toString())
assert.equal(result.stdout.length,raw.length)
assert(result.stdout.equals(raw),'Decoded audio samples differ')
console.log('Verified',blocks.length,'ALAC packets in FFmpeg, byte-exact PCM:',raw.length)

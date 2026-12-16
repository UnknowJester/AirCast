import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {captureOptions,preferences,timing,offsetMs} from './profiles.mjs'
const main=readFileSync(new URL('./main.mjs',import.meta.url),'utf8')
const media=readFileSync(new URL('../src/media.ts',import.meta.url),'utf8')
test('audio routes include video-only without touching the endpoint',()=>{
 const video={id:'monitor'}
 assert.deepEqual(captureOptions(video,true,true),{video,audio:'loopbackWithMute'})
 assert.deepEqual(captureOptions(video,true,false),{video,audio:'loopback'})
 for(const option of [false,true])assert.deepEqual(captureOptions(video,false,option),{video})
 assert.match(main,/callback\(captureOptions\(video,choice.audio && req.audioRequested,choice.tvOnly\)\)/)
})
test('Cinema is the migration default and data never contains pairing secrets',()=>{
 const cinema={mode:'cinema',sync:0,quality:'1080-60',audio:true,tvOnly:true}
 assert.deepEqual(preferences(undefined),cinema)
 assert.deepEqual(preferences({tvOnly:true,lowLatency:true}),cinema)
 assert.deepEqual(preferences({sync:Infinity,quality:'bad',mode:1,tvOnly:7}),cinema)
 for(const sync of [-500,-10,0,10,500])for(const mode of ['cinema','fast']){
   const expected={mode,sync,quality:'720',audio:false,tvOnly:false}
   const value=preferences({...expected,pin:'dummy',device:'dummy'})
   assert.deepEqual(preferences(JSON.parse(JSON.stringify(value))),expected)
 }
 assert.equal(offsetMs(196),200)
 assert.equal(offsetMs(-512),-500)
 assert.equal(offsetMs(512),500)
})
test('timing profile follows setup, codec data, subsequent frames and encoder admission',()=>{
 assert.deepEqual(timing(true),{videoMs:40,audioMs:215,queueLimit:1})
 assert.deepEqual(timing(false),{videoMs:50,audioMs:225,queueLimit:2})
 assert.equal(timing(true).audioMs-timing(true).videoMs,timing(false).audioMs-timing(false).videoMs)
 assert.equal(Math.floor(44100*timing(true).audioMs/1000),9481)
 assert.equal(Math.floor(44100*timing(false).audioMs/1000),9922)
 assert.match(main,/AIRPLAY_AUDIO_SAMPLE_RATE \*\s*controlChannel\.profile\.audioMs/)
 assert.match(main,/latencyMs:\s*controlChannel\.profile\.videoMs/)
 assert.equal(main.match(/captureTimestampUs,\s*channel\.profile\.videoMs,/g).length,2)
 assert.match(media,/blocked \|\| encoder\.encodeQueueSize >= queueLimit/)
 assert.ok(media.indexOf('"prefer-hardware"')<media.indexOf('"prefer-software"'))
})
test('sender clock on identical captured frames shifts by 10 ms and stays monotonic',()=>{
 const part=(from,to)=>main.slice(main.indexOf('function '+from+'('),main.indexOf('function '+to+'('))
 const source=part('compactAirPlayMilliseconds','initializeAirPlayMediaClock')+
   part('getAirPlayMediaTimestamp','buildAirPlayAvcC')+';getAirPlayMediaTimestampForCapture'
 const stamp=runInNewContext(source,{Date:{now:()=>10000},performance:{now:()=>5000}})
 const channel=fast=>({profile:timing(fast),video:{},mediaClock:{anchorLocalMs:4000,anchorTimestamp:0n,timelineID:4n}})
 const a=channel(true),b=channel(false)
 for(const age of [90,40,10,0]){
   const input=(10000-age)*1000
   const x=stamp(a,input),y=stamp(b,input)
   assert.equal(x.timelineID,4n)
   assert.equal(x.captureAgeMs,age)
   assert.ok(Math.abs(Number(y.timestamp-x.timestamp)*1000/2**32-10)<0.00001)
   assert.ok(stamp(a,input).timestamp>x.timestamp)
 }
})

test('negative offsets shift the video timeline, positive offsets leave it intact',()=>{
 const part=(from,to)=>main.slice(main.indexOf('function '+from+'('),main.indexOf('function '+to+'('))
 const source=part('compactAirPlayMilliseconds','initializeAirPlayMediaClock')+
   part('getAirPlayMediaTimestamp','buildAirPlayAvcC')+';getAirPlayMediaTimestampForCapture'
 const stamp=runInNewContext(source,{Date:{now:()=>10000},performance:{now:()=>5000}})
 function get(syncMs){return stamp({profile:timing(false),video:{},syncMs},10000000).timestamp}
 assert.equal(get(500),get(0))
 assert.ok(Math.abs(Number(get(-500)-get(0))*1000/2**32-500)<.00001)
})

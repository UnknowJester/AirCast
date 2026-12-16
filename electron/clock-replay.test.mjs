import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {timing} from './profiles.mjs'
import {encodeVerbatim,packetMs} from './audio-transport.mjs'
import {chacha20poly1305} from '@noble/ciphers/chacha.js'
const src=readFileSync(new URL('./main.mjs',import.meta.url),'utf8')
function part(first,next){
 const a=src.indexOf('function '+first+'('),b=src.indexOf('function '+next+'(',a)
 assert(a>=0&&b>a)
 return src.slice(a,b).trim().replace(/async$/,'')
}
const replay=part('compactAirPlayMilliseconds','initializeAirPlayMediaClock')+
 part('getAirPlayMediaTimestamp','buildAirPlayAvcC')+
 part('airPlayPtpNanoseconds','setupAirPlaySilentScreenAudio')+
 ';({sendAirPlayAudioPacket,getAirPlayMediaTimestampForCapture})'
for(const protocol of ['PTP','NTP']){
 test('sender uses the common capture clock and correct sample intervals ('+protocol+')',()=>{
  let t=1000
  const wall=1720000000000
  const {sendAirPlayAudioPacket,getAirPlayMediaTimestampForCapture}=runInNewContext(replay,{
    Buffer,encodeVerbatim,airPlayDiagnostic(){},chacha20poly1305,
    AIRPLAY_AUDIO_SAMPLE_RATE:44100,AIRPLAY_AUDIO_SAMPLES_PER_FRAME:352,
    Date:{now:()=>wall+t},performance:{timeOrigin:wall,now:()=>t}
  })
  const sync=[],sent=[]
  const profile=timing(false)
  const a={
   dataSocket:{send:p=>sent.push(p)},controlSocket:{send:p=>sync.push(p)},
   remoteDataPort:1,remoteControlPort:2,timingProtocol:protocol,
   history:new Map(),audioKey:new Uint8Array(32).fill(52),latencySamples:Math.floor(44100*profile.audioMs/1000),
   sequence:65500,syncSequence:1,rtpTimestamp:0xffffff00,packetsSent:0,payloadBytes:0,lastSyncAt:0,lastPacketAt:0
  }
  const channel={audioSetup:a,video:{codecSent:true},profile,mediaClock:{anchorTimestamp:0n,anchorLocalMs:0,timelineID:protocol==='PTP'?77n:0n}}
  const dummy=Buffer.alloc(1408)
  for(let n=0;n<800;n++){
    t=1000+n*packetMs
    const capture=(wall+t-40)*1000
    assert(sendAirPlayAudioPacket(channel,dummy,capture))
    assert.equal(sent[n].readUInt32BE(4),(0xffffff00+n*352)>>>0)
    assert.equal(sent[n].readUInt16BE(2),(65500+n)&65535)
    const v=getAirPlayMediaTimestampForCapture(channel,capture)
    assert.ok(Math.abs(Number(v.timestamp)*1000/2**32-(t-40+profile.videoMs))<2)
  }
  const first=sync[0]
  assert.equal(first[0],0x90)
  const pts=first.readBigUInt64BE(8)
  const converted=protocol==='PTP'?Number(pts)/1e6:Number(pts)*1000/2**32
  assert.ok(Math.abs(converted-960)<1.01)
  assert.equal(first.readUInt32BE(protocol==='PTP'?16:4),(0xffffff00-a.latencySamples)>>>0)
  assert.equal(a.history.size,512)
  assert.equal(a.packetsSent,800)
  t+=1000
  assert(sendAirPlayAudioPacket(channel,dummy,(wall+t-40)*1000))
  assert.equal(sent.at(-1)[1],0xe0)
  assert.equal(sync.at(-1)[0],0x90)
  assert.equal(sent.at(-1).length,1448)
  // Silent packets kept RTP advancing, so there is no wall-clock gap.
  const before=sync.length
  t+=packetMs
  assert(sendAirPlayAudioPacket(channel,dummy,undefined))
  assert.equal(sent.at(-1)[1],0x60)
  t+=packetMs
  assert(sendAirPlayAudioPacket(channel,dummy,(wall+t-30)*1000,true))
  assert.equal(sent.at(-1)[1],0xe0)
  assert.equal(sync.length,before+1)
  assert.equal(sync.at(-1)[0],0x90)
  assert.equal(sent.at(-1).readUInt32BE(4),(0xffffff00+802*352)>>>0)
  assert(Math.abs(a.captureAgeMs-30)<0.01)
  t+=packetMs
  assert(sendAirPlayAudioPacket(channel,dummy,(wall+t-30)*1000))
  assert.equal(sent.at(-1)[1],0x60)
 })
}

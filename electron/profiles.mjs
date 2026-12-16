// One immutable set of parameters per negotiated session.
const fast = Object.freeze({videoMs:40, audioMs:215, queueLimit:1})
const cinema = Object.freeze({videoMs:50, audioMs:225, queueLimit:2})

export function offsetMs(ms){
  return Number.isFinite(ms)?Math.max(-500,Math.min(500,Math.round(ms/10)*10)):0
}

export function videoLimits(quality, maxFPS) {
  const requested = quality === '1080-60' ? 60 : 30
  const ceiling = Number(maxFPS)
  const fps = Number.isFinite(ceiling) && ceiling > 0 ? Math.min(requested, ceiling) : requested
  return {width:quality==='720'?1280:1920,height:quality==='720'?720:1080,fps}
}

export function preferences(value) {
  return {
    tvOnly: value?.tvOnly !== false,
    mode: value?.mode==='fast'?'fast':'cinema',
    sync:offsetMs(value?.sync),
    quality:['1080-60','1080','720'].includes(value?.quality)?value.quality:'1080-60',
    audio:value?.audio!==false,
  }
}

export function timing(lowLatency) {
  return lowLatency === true ? fast : cinema
}

export function captureOptions(video, audio, tvOnly) {
  if (!audio) return {video}
  return {video, audio: tvOnly === false ? 'loopback' : 'loopbackWithMute'}
}

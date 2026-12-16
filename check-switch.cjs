const {app,BrowserWindow,ipcMain}=require('electron')
const fs=require('node:fs'),path=require('node:path')
const longTest=process.argv.includes('--soak')
const packed=process.argv.includes('--packed')
const dist=process.argv.includes('--final')?'dist-131':'dist'
app.setPath('userData',path.resolve(__dirname,'../switch-probe131'))
const delay=ms=>new Promise(r=>setTimeout(r,ms))
let boundaries=0, pin=true,frames=0,audio=0,resolution='',stops=0
let makeAudioPacer,encodeVerbatim,pacer,total=0,stamp=0,errors=0,sync=0
const assert=require('node:assert/strict')
let prefs={tvOnly:true,mode:'cinema',sync:40,audio:true,quality:'1080-60'},mode,choice,nonSilent=0
handle('cast:preferences',()=>prefs)
handle('cast:save-preferences',(_,value)=>{prefs=value})
let tv={id:'mock',name:'Samsung 7 Series',paired:false}
function handle(name,fn){ipcMain.handle(name,fn)}
handle('cast:displays',()=>[{id:'1',label:'Monitor',primary:true,w:1920,h:1080},{id:'2',label:'Secondo',primary:false,w:1280,h:720}])
handle('cast:stats',()=>({active:true,frames,audio,buffer:pacer?.stats(),resends:0,videoDrops:0,pending:0,clips:0}))
ipcMain.on('cast:sync',(_,ms)=>{sync=ms})
handle('cast:choose',(_,id,enabled,tvOnly)=>{choice=[id,enabled,tvOnly];return true})
handle('airspan:get-airplay-devices',()=>[tv])
handle('airspan:connect-airplay-device',(_,device)=>{mode=device.mode;return pin?{videoTarget:{width:3840,height:2160,maxFPS:60}}:{requiresPin:true}})
handle('airspan:submit-airplay-pin',(_,c)=>{if(c!=='4242')throw Error('wrong dummy code');pin=true;tv.paired=true;return {ok:true}})
handle('airspan:disconnect-airplay-device',()=>{stops++;pacer?.close();pacer=null;stamp=0})
handle('airspan:forget-airplay-device',()=>{pin=false;tv.paired=false})
ipcMain.on('airspan:airplay-video-codec',(_,p)=>{resolution=p.width+'x'+p.height})
ipcMain.on('airspan:airplay-video-frame',()=>{frames++})
ipcMain.on('airspan:airplay-audio-frame',(_,p)=>{
  pacer??=makeAudioPacer(packet=>{
    if(encodeVerbatim(packet.data).length!==1412||(!packet.padding && packet.timestamp<=stamp && !packet.resync))errors++
    if(packet.resync)boundaries++
    if(!packet.padding)stamp=packet.timestamp
    audio++;if(packet.data.some(v=>v!==0))nonSilent++
  },undefined,undefined,undefined,mode==='cinema',true)
  pacer.push(p);total++})

const results=[]
function log(msg){results.push(msg);fs.writeFileSync('../switch131.log',results.join('\n'))}
const run=async()=>{
 ({makeAudioPacer,encodeVerbatim}=await import('./electron/audio-transport.mjs'))
 const w=new BrowserWindow({show:false,width:972,height:806,autoHideMenuBar:true,webPreferences:{backgroundThrottling:false,preload:path.resolve(packed?dist+'/win-unpacked/resources/preload.cjs':'electron/preload.cjs')}})
 w.removeMenu()
 w.webContents.setAudioMuted(true)
 const wc=w.webContents,js=s=>wc.executeJavaScript(s,true)
 wc.on('console-message',(_e,d,msg)=>{const line=d?.message||msg||'';if(/\\bError\\b|WARN|AudioWorklet|Content Security|worker script/i.test(line))log(line.slice(0,260))})

 const tools=require('node:child_process')
 function ffmpeg(args,input){
    const r=tools.spawnSync('ffmpeg',['-hide_banner','-v','error','-threads','2',...args],{input,windowsHide:true,maxBuffer:40*1024*1024})
    if(r.error)throw r.error
    if(r.status!==0)throw Error(r.stderr.toString())
    return r.stdout
 }

 const fixture=ffmpeg(['-f','lavfi','-i','color=gray:s=320x180:r=12:d=4',
 '-f','lavfi','-i','anoisesrc=color=white:sample_rate=48000:amplitude=0.08:d=4:seed=9',
 '-map','0:v','-map','1:a','-ac','2','-c:a','libopus','-c:v','libvpx','-deadline','realtime','-threads','2','-f','webm','pipe:1'])
 log('Switch test · synthetic video and noise · isolated receiver')
 const wait=async s=>{for(let i=0;i<100;i++){if(await js(s))return;await delay(200)}throw Error('Timeout: '+s+' '+await js('document.body.innerText'))}
 await w.loadFile(path.resolve(packed?dist+'/win-unpacked/resources/app.asar/web-dist/index.html':'web-dist/index.html'))
 await wait('!!document.querySelector(".device") && !document.querySelector(".start").disabled')
 const blob=await js('URL.createObjectURL(new Blob([Uint8Array.from(atob("'+fixture.toString('base64')+'"),x=>x.charCodeAt(0))],{type:"video/webm"}))')

 await js('window.fixture='+JSON.stringify(blob)+';navigator.mediaDevices.getDisplayMedia = '+(async()=>{
   window.calls=(window.calls||0)+1
   const context=new AudioContext(),dest=context.createMediaStreamDestination()
   window.players=[0,1].map(()=>{
     const video=document.createElement('video')
     video.loop=true;video.src=fixture;video.preload='auto'
     document.body.append(video)
     context.createMediaElementSource(video).connect(dest)
     return video
   })
   await context.resume()
   await players[0].play()
   const canvas=document.createElement('canvas')
   canvas.width=1920;canvas.height=1080
   const pen=canvas.getContext('2d')
   const draw=()=>{pen.fillRect(0,0,1920,1080);pen.drawImage(players.find(v=>!v.paused)||players[0],0,0);pen.fillStyle='white';pen.fillText(String(performance.now()),50,50);pen.fillStyle='black'}
   draw()
   window.drawTimer=setInterval(draw,100)
   window.fixtureCtx=context
   window.graphs=[]
   window.AudioContext=class extends AudioContext{constructor(...a){super(...a);graphs.push(this)}}
   const stream=window.shared=new MediaStream([canvas.captureStream(10).getVideoTracks()[0],dest.stream.getAudioTracks()[0]])
   return stream
 }).toString()+';void 0')
 await js('document.querySelector(".start").click()')
 await wait('!!document.querySelector(".recover")')
 await js('document.querySelector("details").open=true')
 const verify=async()=>{
   assert.equal(await js('window.calls'),1)
   assert(await js('shared.getTracks().every(t=>t.readyState==="live") && !document.querySelector(".error")'))
   assert.equal(await js('document.querySelector("input[type=range]").value'),'40')
   assert.equal(mode,'cinema');assert.deepEqual(choice,['1',true,true]);assert.equal(stops,0)
 }
 const sound=async previous=>{
   for(let i=0;i<80;i++){if(nonSilent>=previous+25)return;await delay(100)}
   throw Error('Missing audio '+await js('document.body.innerText'))
 }
 await sound(0)
 const short=process.argv.includes('--quick')
 let active=0
 await delay(short?1000:30000)
 await verify()
 log(JSON.stringify({initial:true,frames,audio,nonSilent,resolution,errors}))
 for(const seconds of (short?[2,2]:[10,30,60,120])){
   await js('players['+active+'].pause()')
   await delay(550)
   const prev=[audio,nonSilent,frames,boundaries]
   await delay(seconds*1000)
   await verify()
   assert(audio-prev[0]>seconds*90)
   assert.equal(nonSilent,prev[1]);assert(frames>prev[2])
   active=1-active
   await js('players['+active+'].play()')
   await sound(prev[1]);await verify()
   assert.equal(boundaries,prev[3]+1)
   log(JSON.stringify({seconds,active,audio,nonSilent,frames,boundaries,errors,graphs:await js('graphs.length')}))
   await delay(1200)
 }
 assert.equal(await js('graphs.length'),1)
 await js('graphs[0].close()')
 await delay(1000)
 assert(pacer.stats().filling,'missing fallback packets')
 await sound(nonSilent);await verify()
 assert.equal(await js('graphs.length'),2)
 log('Stalled graph recovered. Silent packets: '+pacer.stats().padding)
 await js('document.querySelector(".switch").click()')
 await delay(600)
 const silence=nonSilent
 await js('document.querySelector(".recover").click()')
 await wait('graphs.length===3 && !document.querySelector(".recover").disabled')
 await delay(900)
 assert.equal(nonSilent,silence)
 await js('document.querySelector(".switch").click()')
 await sound(silence);await verify()
 assert(await js('graphs.slice(0,-1).every(g=>g.state==="closed")'))
 log('Manual recovery preserved mute, TV-only, sync and capture')
 await js('document.querySelector(".end").click();players.forEach(v=>v.pause());clearInterval(drawTimer);fixtureCtx.close();void 0')
 await wait('shared.getTracks().every(t=>t.readyState==="ended") && graphs.every(g=>g.state==="closed")')
 const final=audio
 await delay(1000)
 assert.equal(audio,final);assert.equal(stops,1);assert.equal(errors,0)
 log('OK stop and release '+JSON.stringify({frames,audio,nonSilent,boundaries,errors}))
 w.destroy();app.exit(0)
}
app.whenReady().then(run).catch(e=>{log(e.stack);for(const w of BrowserWindow.getAllWindows())w.destroy();app.exit(1)})

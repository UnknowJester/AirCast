const {app,BrowserWindow,ipcMain}=require('electron')
const fs=require('node:fs'),path=require('node:path')
const longTest=process.argv.includes('--soak')
const packed=process.argv.includes('--packed')
const dist=process.argv.includes('--final')?'dist-131':'dist'
app.setPath('userData',path.resolve(__dirname,'../cinema-video-probe'))
const delay=ms=>new Promise(r=>setTimeout(r,ms))
let pin=true,frames=0,audio=0,resolution='',stops=0
let makeAudioPacer,encodeVerbatim,pacer,total=0,stamp=0,errors=0,sync=0
const assert=require('node:assert/strict')
let prefs={tvOnly:true,mode:'cinema',sync:0,audio:true,quality:'1080-60'},mode,choice,nonSilent=0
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
    if(encodeVerbatim(packet.data).length!==1412||packet.timestamp<=stamp)errors++
    stamp=packet.timestamp
    audio++;if(packet.data.some(v=>v!==0))nonSilent++
  },undefined,undefined,undefined,mode==='cinema')
  pacer.push(p);total++})
const applyOffset=process.argv.includes('--offset')
const results=[]
function log(msg){results.push(msg);fs.writeFileSync(applyOffset?'../offset13.log':'../playback13.log',results.join('\n'))}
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
 const frameTimes=[],hits=[],stream=[]
 const prefix=Buffer.from([0,0,0,1])
 let previous=-Infinity
 ipcMain.on('airspan:airplay-video-codec',(_,p)=>{
   const avcc=Buffer.from(p.data)
   let pos=6
   function parameterSet(){
     const len=avcc.readUInt16BE(pos);pos+=2
     stream.push(prefix,avcc.subarray(pos,pos+len));pos+=len
   }
   for(let i=0;i<(avcc[5]&31);i++)parameterSet()
   const pps=avcc[pos++]
   for(let i=0;i<pps;i++)parameterSet()
 })
 ipcMain.on('airspan:airplay-video-frame',(_,p)=>{
   const data=Buffer.from(p.data)
   for(let pos=0;pos+4<=data.length;){
     const n=data.readUInt32BE(pos);pos+=4
     stream.push(prefix,data.subarray(pos,pos+n));pos+=n
   }
   frameTimes.push(p.timestamp/1000)
 })
 ipcMain.on('airspan:airplay-audio-frame',(_,p)=>{
   const l=new Int16Array(p.data.buffer,p.data.byteOffset,704)
   if(p.timestamp/1000-previous<1000)return
   for(let i=0;i<704;i+=2)if(Math.abs(l[i])>450){
     previous=p.timestamp/1000+i*500/44100
     hits.push(previous)
     break
   }
 })
 const fixture=ffmpeg(['-f','lavfi','-i','color=black:s=1920x1080:r=24:d=13,drawbox=x=0:y=0:w=280:h=200:color=white:t=fill:enable=\'between(mod(t,3),2,2.4)\'',
 '-f','lavfi','-i',"anoisesrc=color=white:sample_rate=48000:amplitude=0.16:d=13:seed=9,volume='if(between(mod(t,3),2,2.25),1,0)':eval=frame",
 '-map','0:v','-map','1:a','-ac','2','-c:a','libopus','-c:v','libvpx','-deadline','realtime','-cpu-used','8','-threads','2','-f','webm','pipe:1'])
 const local=path.join(fs.mkdtempSync(path.resolve('../aircast-film-')),'test.webm')
 fs.writeFileSync(local,fixture)
 log('Synthetic local WebM fixture: '+fixture.length+' bytes, 24 fps, 48 kHz')
 const wait=async s=>{for(let i=0;i<100;i++){if(await js(s))return;await delay(200)}throw Error('Timeout: '+s+' '+await js('document.body.innerText'))}
 await w.loadFile(path.resolve(packed?dist+'/win-unpacked/resources/app.asar/web-dist/index.html':'web-dist/index.html'))
 await wait('!!document.querySelector(".device") && !document.querySelector(".start").disabled')
 const fileUrl=require('node:url').pathToFileURL(local).href
 const blob=await js('URL.createObjectURL(new Blob([Uint8Array.from(atob("'+fixture.toString('base64')+'"),x=>x.charCodeAt(0))],{type:"video/webm"}))')
 async function trial(profile,src,label){
   frameTimes.length=hits.length=stream.length=0;previous=-Infinity
   Object.assign(prefs,{mode:profile,quality:'1080-60'})
   frames=audio=total=stamp=nonSilent=errors=0
   await js('document.querySelectorAll("select")[2].value="'+profile+'";document.querySelectorAll("select")[2].dispatchEvent(new Event("change",{bubbles:true}));void 0')
   await js('window.locationTest='+JSON.stringify(src)+';navigator.mediaDevices.getDisplayMedia = '+(async opts=>{
     const video=document.createElement('video')
     video.width=64;video.height=36;video.preload='auto'
     video.src=window.locationTest
     document.body.append(video)
     const context=new AudioContext(),audio=context.createMediaElementSource(video),dest=context.createMediaStreamDestination()
     audio.connect(dest)
     await context.resume()
     await video.play()
     const s=video.captureStream()
     const out=new MediaStream([s.getVideoTracks()[0],dest.stream.getAudioTracks()[0]])
     window.sourceTest={video,context,stream:out}
     return out
   }).toString()+';void 0')
   if(applyOffset){
     await js('slider=document.querySelector("input[type=range]");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(slider,"20");slider.dispatchEvent(new Event("input",{bubbles:true}));void 0')
     await delay(350)
     assert.equal(prefs.sync,20)
   }
   await js('document.querySelector(".start").click()')
   await wait('!!document.querySelector(".end")')
   await wait('sourceTest.video.currentTime>11.65')
   const metadata=await js('document.querySelector("details p")?.textContent')
   const diag=pacer?.stats()
   await js('document.querySelector(".end").click();sourceTest.video.pause();sourceTest.context.close();sourceTest.video.remove();void 0')
   await wait('!document.querySelector(".start").disabled')
   const decoded=ffmpeg(['-f','h264','-i','pipe:0','-an','-vf','crop=16:16:20:20,scale=1:1,format=gray','-fps_mode','passthrough','-f','rawvideo','pipe:1'],Buffer.concat(stream))
   const flashes=[]
   decoded.forEach((v,i)=>{if(v>150&&(!i||decoded[i-1]<150))flashes.push(frameTimes[i])})
   const skew=flashes.map(t=>Math.round(hits.reduce((a,b)=>Math.abs(t-a)<Math.abs(t-b)?a:b,Infinity)-t)).filter(v=>Math.abs(v)<500)
   log(JSON.stringify({profile,label,offset:prefs.sync,metadata,frames,audio,errors,decoded:decoded.length,flashes:flashes.length,hits:hits.length,skewMs:skew,diag}))
   assert.equal(mode,profile)
   assert.equal(decoded.length,frames);assert.equal(resolution,'1920x1080')
   assert(nonSilent&&audio>500&&flashes.length>=3&&hits.length>=3&&skew.length>=3)
   const errorsMs=skew.map(Math.abs).sort((a,b)=>a-b)
   assert(errorsMs[Math.floor(errorsMs.length/2)]<=100,'Persistent A/V offset above 100 ms')
   assert.equal(errors,0)
 }
 await trial('cinema',fileUrl,'local file')
 await trial('fast',fileUrl,'local file')
 await trial('cinema',blob,'browser blob')
 log('OK local and browser playback')
 w.destroy();app.exit(0)
}
app.whenReady().then(run).catch(e=>{log(e.stack);for(const w of BrowserWindow.getAllWindows())w.destroy();app.exit(1)})

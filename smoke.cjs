const {app,BrowserWindow,ipcMain}=require('electron')
const fs=require('node:fs'),path=require('node:path')
const longTest=process.argv.includes('--soak')
const packed=process.argv.includes('--packed')
const dist=process.argv.includes('--final')?'dist-131':'dist'
app.setPath('userData',path.resolve(__dirname,longTest?'../cinema-duration-13':'../cinema-short'))
const delay=ms=>new Promise(r=>setTimeout(r,ms))
let pin=false,frames=0,audio=0,resolution='',stops=0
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
const results=[]
function log(msg){results.push(msg);fs.writeFileSync(longTest?'../soak13clock.log':'../smoke13.log',results.join('\n'))}
const run=async()=>{
 ({makeAudioPacer,encodeVerbatim}=await import('./electron/audio-transport.mjs'))
 const w=new BrowserWindow({show:false,width:972,height:806,autoHideMenuBar:true,webPreferences:{backgroundThrottling:false,preload:path.resolve(packed?dist+'/win-unpacked/resources/preload.cjs':'electron/preload.cjs')}})
 w.removeMenu()
 const wc=w.webContents,js=s=>wc.executeJavaScript(s,true)
 wc.on('console-message',(_e,d,msg)=>{const line=d?.message||msg||'';if(/\bError\b|WARN|AudioWorklet|Content Security|worker script/i.test(line))log(line.slice(0,260))})
 const snapshot=async name=>fs.writeFileSync('../'+name+(longTest?'13-long':'13')+'.png',(await wc.capturePage()).toPNG())
 const wait=async s=>{for(let i=0;i<70;i++){if(await js(s))return;await delay(200)}throw Error('Timeout '+s+': '+await js('document.body.innerText'))}
 await w.loadFile(path.resolve(packed?dist+'/win-unpacked/resources/app.asar/web-dist/index.html':'web-dist/index.html'))
 await wait('!!document.querySelector(".device")');await delay(350)
 await snapshot('ui');log('Monitor e TV visibili')

 if(packed||longTest||process.argv.includes('--clocked')){
  await js('navigator.mediaDevices.getDisplayMedia = '+(async opts=>{
    window.reqFps=opts.video.frameRate.max
    window.audioOpts=opts.audio
    const generator=new MediaStreamTrackGenerator({kind:'video'})
    const writer=generator.writable.getWriter()
    const stream=window.testStream=new MediaStream([generator])
    const pixels=new Uint8Array(1920*1080*3/2).fill(128)
    const pool=Array.from({length:12},(_,k)=>{
      pixels.fill(80,0,1920*1080);pixels.fill(216,1920*(50+k*75),1920*(160+k*75))
      return new VideoFrame(pixels,{format:'I420',codedWidth:1920,codedHeight:1080,timestamp:0})})
    const start=performance.now()
    const frameMs=1000/window.reqFps
    let i=0
    window.produced=0
    async function send(){
      if(generator.readyState!=='live'){pool.forEach(f=>f.close());return}
      i=Math.max(i,Math.floor((performance.now()-start)/frameMs));const frame=new VideoFrame(pool[i%12],{timestamp:Math.round(i++*frameMs*1000)})
      try{await writer.write(frame);window.produced++}catch{return}finally{frame.close()}
      setTimeout(send,Math.max(1,start+i*frameMs-performance.now()))
    }
    send()
    if(opts.audio){
      const ctx=new AudioContext(),dest=ctx.createMediaStreamDestination(),src=ctx.createConstantSource()
      src.offset.value=0.07;src.connect(dest);src.start();await ctx.resume()
      stream.addTrack(dest.stream.getAudioTracks()[0]);window.keep=[ctx,dest,src]
    }
    return stream
  }).toString()+';void 0')
 }else
 await js('navigator.mediaDevices.getDisplayMedia = async opts=>{window.reqFps=opts.video.frameRate.max;const c=document.createElement("canvas");c.width=1920;c.height=1080;const g=c.getContext("2d");setInterval(()=>{g.fillStyle="hsl("+Date.now()%360+",50%,50%)";g.fillRect(0,0,c.width,c.height)},Math.floor(1000/reqFps)); const s=window.testStream=c.captureStream(reqFps); if(opts.audio){const ctx=new AudioContext(),dest=ctx.createMediaStreamDestination();const src=ctx.createConstantSource();src.offset.value=0.07;src.connect(dest);src.start();await ctx.resume();s.addTrack(dest.stream.getAudioTracks()[0]);window.keep=[ctx,dest,src]};return s};void 0')
 const click=async selector=>js('document.querySelector("'+selector+'").click()')
 const code=async c=>{await wait('!!document.querySelector("form input")');await js('constfield=document.querySelector("form input");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(constfield,"'+c+'");constfield.dispatchEvent(new Event("input",{bubbles:true}))');await delay(100);await click('form .start')}
 assert.equal(await js('document.querySelectorAll("select")[1].value'),'1080-60')
 await click('.start');await code('0000');await wait('!!document.querySelector(".error") && !document.querySelector(".start").disabled')
 log('PIN errato gestito')
 await click('.start');await code('4242')
 await wait('!!document.querySelector(".end")')
 for(let n=0;n<60&&(!audio||frames<10);n++)await delay(200)
 assert.equal(await js('window.reqFps'),60)
 await wait('document.querySelector("footer").innerText.includes("Invio dal PC")')
 const p0=await js('window.produced||0'),t0=performance.now(),f0=frames,a0=audio
 await delay(5000);const seconds=(performance.now()-t0)/1000,encoded=frames-f0,produced=await js('window.produced||0')-p0;await snapshot('live')
 const engine=await js('document.querySelector("details p")?.textContent')
 log('Acquisizione: '+engine)
 assert.match(engine,/AudioWorklet/)
 const info=await js('document.querySelector(".hero p").textContent')
 log(JSON.stringify({profile:info,testFps:encoded/seconds,generatedFps:produced?produced/seconds:null,audioPackets:audio-a0}))
 assert.match(info,/60 fps/)
 log(JSON.stringify({resolution,frames,audio,stats:pacer?.stats(),errors}))
 if(!frames||resolution!=='1920x1080'||!audio)throw Error('Media test')
 if(packed||longTest||process.argv.includes('--clocked'))assert.deepEqual(await js('window.audioOpts'),{echoCancellation:false,autoGainControl:false,noiseSuppression:false,channelCount:{ideal:2}})
 assert.equal(mode,'cinema');assert.deepEqual(choice,['1',true,true])
 if(longTest){
  const start=Date.now()
  let prevFrames=frames,prevAudio=audio
  while(Date.now()-start<900000){
   await delay(15000)
   log(JSON.stringify({sec:Math.floor((Date.now()-start)/1000),frames,audio,total,errors,...pacer.stats()}))
   assert(frames>prevFrames&&audio>prevAudio,'stream stalled')
   prevFrames=frames;prevAudio=audio
  }
 }
 const tune=async n=>{await js('range=document.querySelector("input[type=range]");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(range,"'+n+'");range.dispatchEvent(new Event("input",{bubbles:true}))');await delay(400);assert.equal(sync,n);assert.equal(prefs.sync,n)}
 await tune(150);await tune(-30);await click('.reset');await delay(500);assert.equal(prefs.sync,0)
 log('Regolazione audio e video, azzeramento e persistenza OK')
 if(packed){
    await js('document.querySelector("details").open=true')
    await delay(500)
    await snapshot('details')
    await js('document.querySelector("details").open=false')
 }
 wc.send('cast:video-flow',true);await delay(600)
 const frozen=frames;await delay(400);assert.equal(frames,frozen)
 wc.send('cast:video-flow',false);await delay(1200);assert(frames>frozen)
 log('Pausa e ripresa del codificatore verificate')
 await js('keep[2].offset.value=0.1');await delay(1000)
 assert(nonSilent>0)
 await click('.switch');await delay(700)
 const mutedAt=nonSilent,packets=audio
 await delay(600);assert.equal(nonSilent,mutedAt);assert(audio>packets)
 assert(await js('window.testStream.getAudioTracks()[0].enabled'))
 await click('.switch');await delay(900);assert(nonSilent>mutedAt)
 log('Silenzio e ripresa audio senza rilascio del loopback')
 wc.send('airspan:airplay-state',{status:'offline',deviceId:'mock'})
 await wait('!!document.querySelector(".error") && window.testStream.getTracks().every(t=>t.readyState==="ended")')
 log('Disconnessione e arresto tracce verificati')
 await js('modeSelect=document.querySelectorAll("select")[2];modeSelect.value="fast";modeSelect.dispatchEvent(new Event("change",{bubbles:true}))')
 await click('button[aria-label=\'Audio solo sulla TV\']')
 await delay(200);assert.equal(prefs.mode,'fast');assert.equal(prefs.tvOnly,false)
 await js('q=document.querySelectorAll("select")[1];q.value="720";q.dispatchEvent(new Event("change",{bubbles:true}))')
 frames=0;await delay(100);await click('.start')
 await wait('!!document.querySelector(".end")')
 assert.equal(await js('window.reqFps'),30)
 log('Reconnect '+resolution)
 if(resolution!=='1280x720')throw Error('Quality')
 assert.equal(mode,'fast');assert.deepEqual(choice,['1',true,false])
 await click('.end');await wait('!!document.querySelector(".forget")');await click('.forget');await delay(100);await click('form .start')
 await wait('!document.querySelector(".forget")')
 assert.equal(errors,0);log('OK stop, forget '+stops+'; sample clock / packet errors: '+errors);w.destroy();app.exit(0)
}
app.whenReady().then(run).catch(e=>{log(e.stack);for(const w of BrowserWindow.getAllWindows())w.destroy();app.exit(1)})

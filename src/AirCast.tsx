import {useEffect,useRef,useState} from 'react'
import {Airplay,Monitor,RefreshCw,Tv,Check,Volume2,VolumeX,ChevronDown,Wifi,ShieldCheck,LoaderCircle,Square,AlertCircle,X,Radio,Trash2,SlidersHorizontal} from 'lucide-react'
import {chooseAirPlayH264Config, startH264EncoderProbe, type AirPlayVideoTarget} from './media'
import './cast.css'
import {Film,Speaker,TimerReset} from 'lucide-react'
import {captureSound,musicConstraints,type SoundControl,type SoundState} from './sound'
import {preferences,videoLimits} from '../electron/profiles.mjs'
type Preferences=ReturnType<typeof preferences>

type Device={id:string,name:string,paired:boolean,model?:string}
type Display={id:string,label:string,w:number,h:number,primary:boolean}
type Phase='idle'|'connecting'|'pin'|'checking'|'starting'|'live'|'stopping'
type Bridge={
  displays():Promise<Display[]>; choose(id:string,audio:boolean,tvOnly:boolean):Promise<void>
  sync(ms:number):void
  preferences():Promise<Preferences>;savePreferences(value:Preferences):Promise<void>
  refresh():Promise<Device[]>;getAirPlayDevices():Promise<Device[]>
  onAirPlayDevices(f:(d:Device[])=>void):()=>void
  onAirPlayState(f:(s:{status:string,deviceId:string})=>void):()=>void
  onDiscoveryError(f:()=>void):()=>void
  connectAirPlayDevice(d:{id:string,mode:string,sync:number}):Promise<{requiresPin:boolean,videoTarget?:AirPlayVideoTarget}>
  disconnectAirPlayDevice():Promise<void>;forgetAirPlayDevice(id:string):Promise<void>
  submitAirPlayPin(code:string):Promise<{ok:boolean}>
  stats():Promise<{active:boolean,frames:number,audio:number,pending:number,videoDrops:number,resends:number,clips:number,buffer?:{filling?:boolean,targetMs:number,queued:number,peak:number,jitterMs:number,gaps:number,dropped:number}}>
}
const bridge=(window as any).airspanDesktop as Bridge
const labels={idle:'Avvia trasmissione',connecting:'Connessione alla TV…',pin:'Inserisci il codice',checking:'Verifica del codice…',starting:'Avvio video…',live:'Interrompi',stopping:'Disconnessione…'}
function Art({live}:{live:boolean}){
 return <svg className="art" viewBox="0 0 310 120" aria-hidden="true">
 <defs>
 <linearGradient id="sky" x2="1" y2="1"><stop stopColor="#73e8ff"/><stop offset=".55" stopColor="#5085ff"/><stop offset="1" stopColor="#5943da"/></linearGradient>
 <linearGradient id="wave" x2=".95" y2=".6"><stop stopColor="#053cbd"/><stop offset="1" stopColor="#488dfa"/></linearGradient>
 <g id="wall"><rect width="100" height="58" rx="3" fill="url(#sky)"/><path d="M0 50Q26 10 54 29T100 18V58H0Z" fill="#bcf8ff" opacity=".65"/><path d="M0 47C35 49 51 3 100 29V58H0Z" fill="url(#wave)"/><path d="M0 54Q40 26 70 42T100 38V58H0Z" fill="#4745dd" opacity=".86"/></g>
 </defs>
 <ellipse cx="70" cy="102" rx="64" ry="5" fill="#c7d9f9"/><ellipse cx="242" cy="102" rx="67" ry="5" fill="#c7d9f9"/>
 <path d="M120 59H190" stroke="#6793ea" strokeWidth="2.5" strokeDasharray="3 5"/>
 <g className={live?'beam on':'beam'}><circle cx="155" cy="59" r="15" fill="white"/><path d="M148 59H162M156 53L162 59L156 65" stroke="#245af0" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round"/></g>
 <path d="M64 87L61 99H79L76 87" fill="#8099cf"/><path d="M52 100H88" stroke="#486196" strokeWidth="3" strokeLinecap="round"/>
 <rect x="14" y="21" width="112" height="69" rx="7" fill="#243760"/><use href="#wall" x="20" y="26"/>
 <path d="M203 89L195 100M281 89L289 100" stroke="#2b4378" strokeWidth="4" strokeLinecap="round"/>
 <rect x="181" y="14" width="122" height="77" rx="5" fill="#182949"/><use href="#wall" transform="translate(185 18) scale(1.14 1.17)"/>
 </svg>
}

export function AirCast(){
 const [devices,setDevices]=useState<Device[]>([]),[displays,setDisplays]=useState<Display[]>([])
 const [dest,setDest]=useState(''),[source,setSource]=useState('')
 const [capture,setCapture]=useState('')
 const [streamStats,showStats]=useState<Awaited<ReturnType<Bridge['stats']>>|null>(null)
 const [sending,setSending]=useState({bitrate:0,skips:0})
 const sound=useRef<SoundControl|null>(null),overloaded=useRef(false)
 const [sentRate,setSentRate]=useState<number|null>(null)
 const [phase,setPhase]=useState<Phase>('idle'),[error,setError]=useState(''),[pin,setPin]=useState('')
 const [search,setSearch]=useState(true),[actual,setActual]=useState(''),[confirm,setConfirm]=useState(false)
 const [muted,setMuted]=useState(false),[elapsed,setElapsed]=useState(0),[soundState,setSoundState]=useState<SoundState>('starting')
 const [transportStalled,setTransportStalled]=useState(false)
 const soundWarning=soundState==='failed'||soundState==='ended'||transportStalled
 const [resume,setResume]=useState<null|(()=>void)>(null)
 const [prefs,setPrefs]=useState<Preferences>(()=>preferences(null))
 const pendingPrefs=useRef(prefs)
 const [ready,setReady]=useState(false)
 const {audio,quality,sync,mode}=prefs
 function save(patch:Partial<Preferences>){
   const next=preferences({...pendingPrefs.current,...patch})
   pendingPrefs.current=next;setPrefs(next)
   if(patch.sync!==undefined){
     sound.current?.adjust(next.sync)
     if(live)bridge.sync(next.sync)
   }
   void bridge.savePreferences(next).catch(()=>setError('Preferenze valide solo fino alla chiusura. Salvataggio non riuscito.'))
 }
 const current=useRef<Phase>('idle'),run=useRef(0),stream=useRef<MediaStream|null>(null)
 const cleanup=useRef<(()=>void)[]>([]),time=useRef(0),watchdog=useRef<number>(0)
 const tv=devices.find(d=>d.id===dest),monitor=displays.find(d=>d.id===source)
 const idle=phase==='idle',live=phase==='live',pending=!idle&&!live
 const change=(p:Phase)=>{current.current=p;setPhase(p)}
 const clear=()=>{clearTimeout(watchdog.current);sound.current=null;overloaded.current=false;stream.current?.getTracks().forEach(t=>t.stop());stream.current=null;for(const f of cleanup.current.splice(0))try{f()}catch{}}
 const update=(list:Device[])=>{setDevices(list);if(current.current==='idle')setDest(s=>list.some(d=>d.id===s)?s:list.length===1?list[0].id:'')}
 async function stop(msg=''){
   if(current.current==='stopping')return
   ++run.current;change('stopping');clear();setResume(null);setPin('');setError(msg);showStats(null);setCapture("");setMuted(false);setSoundState('starting');setTransportStalled(false)
   try{await bridge.disconnectAirPlayDevice()}catch{setError('Chiusura della connessione non riuscita. Riavvia AirCast.')}
   change('idle');void bridge.getAirPlayDevices().then(update).catch(()=>{})
 }
 function deadline(ms:number,msg:string){clearTimeout(watchdog.current);watchdog.current=window.setTimeout(()=>void stop(msg),ms)}
 useEffect(()=>{
  let alive=true
  void bridge.preferences().then(value=>{
    if(alive){
      pendingPrefs.current=preferences(value)
      setPrefs(pendingPrefs.current)
    }
  })
    .catch(()=>setError('Preferenze non disponibili. Uso le opzioni predefinite.')).finally(()=>setReady(true))
  const release=()=>{++run.current;clear()}
  window.addEventListener('pagehide',release)
  function load(){void bridge.displays().then(ds=>{
    if(!alive)return
    setDisplays(ds);setSource(s=>ds.some(d=>d.id===s)?s:current.current==='idle'?ds[0]?.id||'':s)
  }).catch(()=>setError('Impossibile leggere i monitor di Windows.'))}
  load();const timer=setInterval(load,3000)
  const wait=setTimeout(()=>setSearch(false),4200)
  const a=bridge.onAirPlayDevices(update)
  const b=bridge.onAirPlayState(s=>{
    if(current.current==='idle'||current.current==='stopping')return
    if(s.status==='offline'||(s.status==='disconnected'&&['live','starting'].includes(current.current)))void stop('La TV si è disconnessa. Controlla la rete e riprova.')
  })
  const c=bridge.onDiscoveryError(()=>setError('Ricerca AirPlay non disponibile. Controlla la connessione di rete.'))
  void bridge.getAirPlayDevices().then(update).catch(()=>setError('Ricerca non riuscita. Premi Aggiorna.'))
  return ()=>{alive=false;clearInterval(timer);clearTimeout(wait);a();b();c();window.removeEventListener('pagehide',release);release()}
 },[])
 useEffect(()=>{
   if(!live && phase!=='starting')return
   const token=run.current
   let lastAudio=0,lastProgress=Date.now(),gaps=0,drops=0,requests=0
   let sample:{frames:number,at:number}|undefined
   const interval=setInterval(async()=>{
     try{
       const stats=await bridge.stats()
       if(token!==run.current)return
       showStats(stats)
       const b=stats.buffer, interrupts=b?.gaps||0
       overloaded.current=stats.pending>200000||interrupts>gaps||stats.videoDrops>drops||stats.resends>requests+2
       gaps=interrupts;drops=stats.videoDrops;requests=stats.resends
       if(!stats.active){void stop('Connessione interrotta. Seleziona di nuovo la TV.');return}
       if(stats.frames>0&&current.current==='starting'){clearTimeout(watchdog.current);time.current=Date.now();setElapsed(0);change('live')}
       if(current.current==='live'){
        const now=performance.now()
        if(!sample)sample={at:now,frames:stats.frames}
        else if(now-sample.at>=2000){
          setSentRate(Math.max(0,Math.round((stats.frames-sample.frames)*1000/(now-sample.at))))
          sample={at:now,frames:stats.frames}
        }
        const s=Math.floor((Date.now()-time.current)/1000);setElapsed(s)
        if(audio){
          if(stats.audio>lastAudio){lastAudio=stats.audio;lastProgress=Date.now()}
          setTransportStalled(Date.now()-lastProgress>5000)
        }
       }
     }catch{if(token===run.current)void stop('Impossibile verificare lo stato della trasmissione.')}
   },500)
   return ()=>clearInterval(interval)
 },[phase,audio])
 async function connect(code?:string){
   if(!tv||!monitor||(!code&&current.current!=='idle')||(code&&current.current!=='pin'))return
   const token=++run.current,valid=()=>run.current===token
   setError('');setConfirm(false);setPin('');change(code?'checking':'connecting')
   deadline(40000,'La TV non ha risposto in tempo. Controlla AirPlay e riprova.')
   let fail=code?'Codice non accettato o scaduto. Riavvia la trasmissione per richiederne un altro.':'Connessione non riuscita. Verifica che la TV sia accesa e AirPlay attivo.'
   try{
    if(code){
     const result=await bridge.submitAirPlayPin(code)
     if(!valid())return
     if(!result.ok)throw Error()
     change('connecting');fail='Abbinamento salvato. Riprova a collegarti alla TV.'
    }
    const result=await bridge.connectAirPlayDevice({id:tv.id,mode,sync:audio?sync:0})
    if(!valid())return
    if(result.requiresPin){change('pin');deadline(120000,'Il codice è scaduto. Riprova.');return}
    const target=result.videoTarget
    if(!target)throw Error('no-video')
    fail='Acquisizione non riuscita. Controlla il monitor e riprova anche senza audio.'
    await bridge.choose(monitor.id,audio,prefs.tvOnly)
    if(!valid())return
    const limits=videoLimits(quality,target.maxFPS)
    const grab=()=>navigator.mediaDevices.getDisplayMedia({video:{
      frameRate:{ideal:limits.fps,max:limits.fps},
      width:{max:limits.width},height:{max:limits.height}
    },audio:audio?musicConstraints:false})
    let media:MediaStream
    try{media=await grab()}catch(e){
      if(!valid()||!(e instanceof DOMException)||!['NotAllowedError','InvalidStateError'].includes(e.name))throw e
      deadline(30000,'Conferma scaduta. Riprova a collegarti.')
      media=await new Promise<MediaStream>((resolve,reject)=>setResume(()=>()=>{
        setResume(null)
        void bridge.choose(monitor.id,audio,prefs.tvOnly).then(()=>valid()?grab():Promise.reject()).then(resolve,reject)
      }))
    }
    if(!valid()){media.getTracks().forEach(t=>t.stop());return}
    stream.current=media
    const track=media.getVideoTracks()[0]
    track.onended=()=>{if(valid())void stop('Il monitor non è più disponibile.')}
    const settings=track.getSettings()
    fail='Il PC non riesce a codificare il video per questa TV. Prova il profilo leggero.'
    const cfg=await chooseAirPlayH264Config({...target,width:Math.min(target.width,limits.width),height:Math.min(target.height,limits.height),maxFPS:limits.fps},settings.width||monitor.w,settings.height||monitor.h,Math.min(settings.frameRate||limits.fps,limits.fps))
    if(!valid())return
    if(!cfg)throw Error()
    if(audio){
     const handle=captureSound(media,sync,info=>{if(valid())setCapture(info)},state=>{if(valid())setSoundState(state)})
     sound.current=handle
     cleanup.current.push(handle.stop)
    }
    const end=await startH264EncoderProbe(media,cfg,mode==="fast",()=>{
      if(valid())void stop('Codifica interrotta. Prova Full HD a 30 fps.')
    },(bitrate,skips)=>{if(valid())setSending({bitrate,skips})},()=>overloaded.current)
    if(!valid()){end();return}
    cleanup.current.push(end)
    setSentRate(null)
    setActual(cfg.width+' × '+cfg.height+' · fino a '+Math.round(cfg.framerate)+' fps')
    change('starting');deadline(12000,'Nessun fotogramma inviato. Prova il profilo leggero o riconnetti la TV.')
   }catch(e){if(valid())void stop(e instanceof Error&&e.message==='no-video'?'La TV non ha comunicato un profilo video compatibile.':fail)}
 }
 async function refresh(){
  setSearch(true);setError('');setConfirm(false)
  try{update(await bridge.refresh())}catch{setError('Aggiornamento non riuscito. Controlla la rete locale.')}
  finally{setTimeout(()=>setSearch(false),2800)}
 }
 async function forget(){
  setConfirm(false);setError('')
  try{await bridge.forgetAirPlayDevice(dest);update(await bridge.getAirPlayDevices())}catch{setError('Non è stato possibile rimuovere l’abbinamento.')}
 }
 const duration=[Math.floor(elapsed/60),elapsed%60].map(n=>String(n).padStart(2,'0')).join(':')
 return <main>
  <header><div className="brand"><span><Airplay size={22}/></span>AirCast<small>1.3.1</small></div>
   <div className={'status '+(live?'live':'')}><i/>{live?'In trasmissione · '+duration:pending?'Connessione in corso':devices.length?'AirPlay disponibile':search?'Ricerca in corso':'In attesa di una TV'}</div>
  </header>
  <section className="hero"><div><h1>{live?'Schermo condiviso':'Trasmetti lo schermo'}</h1>
   <p>{live?actual+' · '+tv?.name:mode==='cinema'?'Cinema · Audio e video sincronizzati per film e serie.':'Bassa latenza · Risposta rapida per il desktop.'}</p></div><Art live={live}/></section>
  <div className="panels">
   <section className="card receivers"><div className="title"><Tv/>Dispositivi<span className="count">{devices.length}</span>
    <button className="refresh" aria-label="Aggiorna" title="Aggiorna" disabled={!idle||search} onClick={refresh}><RefreshCw className={search?'spin':''}/></button></div>
    {!devices.length?<div className="empty"><div className="radar"><Radio/></div><b>{search?'Cerco le TV vicine…':'Nessuna TV trovata'}</b>
      <p>{search?'I dispositivi AirPlay appariranno qui.':'Accendi la TV, attiva Apple AirPlay e verifica che sia sulla stessa rete del PC.'}</p></div>:
     <div className="list">{devices.map(d=><button key={d.id} className={'device '+(dest===d.id?'selected':'')} disabled={!idle} aria-pressed={dest===d.id} onClick={()=>{setDest(d.id);setError('');setConfirm(false)}}>
      <Tv/><span><b>{d.name}</b><small>{dest===d.id&&live?'In trasmissione':d.paired?'Abbinamento salvato':'Disponibile'}</small></span><i>{dest===d.id&&<Check/>}</i></button>)}</div>}
    {tv?.paired&&idle&&<button className="forget" onClick={()=>setConfirm(true)}><Trash2/>Dimentica dispositivo</button>}
   </section>
   <section className="card controls"><div className="title"><SlidersHorizontal/>Trasmissione</div>
    <label><Monitor/>Schermo<div className="select"><select aria-label="Schermo" disabled={!idle} value={source} onChange={e=>setSource(e.target.value)}>
    {displays.map((d,i)=><option key={d.id} value={d.id}>{d.primary?'Principale':('Monitor '+(i+1))}{displays.length>1?' · '+d.label:''} ({d.w} × {d.h})</option>)}</select><ChevronDown/></div></label>
    <label><Airplay/>Qualità<div className="select"><select aria-label="Qualità" disabled={!idle} value={quality} onChange={e=>save({quality:e.target.value})}><option value="1080-60">Full HD · 1080p / 60 fps</option><option value="1080">Full HD · 1080p / 30 fps</option><option value="720">Leggera · 720p / 30 fps</option></select><ChevronDown/></div></label>
    <label>{(audio&&!muted)?<Volume2/>:<VolumeX/>}Audio del PC<button className="switch" aria-label="Audio del PC" role="switch" aria-checked={audio&&!muted} disabled={pending||(live&&(!audio||soundWarning))} onClick={()=>{
      if(!live)save({audio:!audio});else{sound.current?.mute(!muted);setMuted(!muted)}
    }}><i/></button></label>
    <label title="Silenzia gli altoparlanti del PC durante la trasmissione"><Speaker/>Audio solo sulla TV<button className="switch" aria-label="Audio solo sulla TV" role="switch" aria-checked={audio&&prefs.tvOnly} disabled={!ready||!idle||!audio} onClick={()=>save({tvOnly:!prefs.tvOnly})}><i/></button></label>
    <label><Film/>Modalità<div className="select"><select aria-label="Modalità" disabled={!ready||!idle} value={mode} onChange={e=>save({mode:e.target.value})}><option value="cinema">Cinema</option><option value="fast">Bassa latenza</option></select><ChevronDown/></div></label>
   </section>
  </div>
  <section className="card sync">
    <div><strong>Sincronizzazione audio</strong>
    <small>{!audio?'Audio disattivato':sync===0?'Se la voce arriva prima, sposta a destra.':sync>0?'Ritardo della voce':'Ritardo del video'}</small></div>
    <div className="track"><input type="range" min="-500" max="500" step="10" aria-label="Sincronizzazione audio" aria-valuetext={sync+' ms'} disabled={!ready||pending||!audio||soundWarning} value={sync} onChange={e=>save({sync:Number(e.target.value)})}/>
    <div><span>−500 ms</span><output>{sync>0?'+':''}{sync} ms</output><span>+500 ms</span></div></div>
    <button className="reset" disabled={!ready||pending||sync===0} onClick={()=>save({sync:0})}><TimerReset/>Azzera</button>
  </section>
  {(error||live&&soundWarning&&!muted)&&<div className="error" role="alert"><AlertCircle/>{error||(soundState==='ended'?'Traccia audio terminata. Riavvia la trasmissione per acquisirla di nuovo.':'Audio interrotto. Apri i dettagli e premi “Ripristina audio”.')}</div>}
  <button className={'start '+(live?'end':'')} disabled={!live&&(!ready||!idle||!tv||!monitor||confirm)} onClick={()=>live?void stop():void connect()}>
    {pending?<LoaderCircle className="spin"/>:live?<Square fill="currentColor"/>:<Airplay/>}{labels[phase]}</button>
  <footer><span><Wifi/>Rete locale</span>{live&&sentRate!==null&&<span title="Media degli ultimi due secondi. Può scendere se lo schermo è fermo.">Invio dal PC · {sentRate} fps</span>}<span><ShieldCheck/>Nessuna registrazione</span></footer>
  {live&&streamStats&&<details className="metrics"><summary>Dettagli della trasmissione</summary>
   {audio&&<div className="recovery"><button className="reset recover" disabled={['starting','recovering','ended'].includes(soundState)} onClick={()=>sound.current?.recover()}><RefreshCw className={soundState==='recovering'?'spin':''}/>Ripristina audio</button>
    <span role="status">{soundState==='ended'?'Traccia terminata':soundState==='recovering'?'Riavvio audio…':soundWarning?'Audio interrotto':muted?'Audio disattivato':soundState==='starting'?'Avvio audio…':streamStats.buffer?.filling?'In attesa di campioni':'Acquisizione attiva'}</span></div>}
   <p>{audio?capture||'In attesa di audio':'Solo video'} · {mode==='cinema'?'Cinema':'Bassa latenza'}</p>
   <p>Video · {(sending.bitrate/1e6).toFixed(1)} Mbit/s impostati · {sending.skips+(streamStats.videoDrops||0)} fotogrammi scartati per carico</p>
   {audio&&<><p>Audio · {streamStats.audio} pacchetti inviati · {streamStats.resends||0} richiesti di nuovo · {streamStats.clips||0} campioni oltre soglia</p>
   {streamStats.buffer&&<p>Buffer · obiettivo {streamStats.buffer.targetMs} ms · {streamStats.buffer.queued}/16 pacchetti in coda · variazione {streamStats.buffer.jitterMs} ms · {streamStats.buffer.gaps} ritardi · {streamStats.buffer.dropped} scarti</p>}</>}
   </details>}
  {resume&&<div className="veil"><form role="dialog" aria-modal="true" onSubmit={e=>{e.preventDefault();resume()}}>
    <button className="close" type="button" aria-label="Annulla" onClick={()=>void stop()}><X/></button>
    <Monitor/><h2>Conferma condivisione</h2><p>La TV è collegata. Conferma l’avvio della cattura dello schermo selezionato.</p>
    <button className="start">Condividi schermo</button>
  </form></div>}
  {(phase==='pin'||phase==='checking'||confirm)&&<div className="veil"><form role="dialog" aria-modal="true" aria-labelledby="modal-title" onSubmit={e=>{e.preventDefault();if(confirm)void forget();else if(pin.length>=4)void connect(pin)}}>
    <button className="close" type="button" aria-label="Annulla" disabled={phase==='checking'} onClick={()=>confirm?setConfirm(false):void stop()}><X/></button>
    <Tv/><h2 id="modal-title">{confirm?'Dimentica la TV':'Codice AirPlay'}</h2><p>{confirm?'Al prossimo collegamento potrebbe servire un nuovo codice.':'Inserisci il codice visualizzato su '+(tv?.name||'questa TV')+'.'}</p>
    {!confirm&&<input autoFocus aria-label="Codice AirPlay" inputMode="numeric" autoComplete="off" maxLength={8} value={pin} onChange={e=>setPin(e.target.value.replace(/\D/g,''))} disabled={phase==='checking'}/>}
    <button className="start" disabled={!confirm&&(pin.length<4||phase!=='pin')}>{confirm?'Dimentica':phase==='checking'?'Verifica…':'Abbina e trasmetti'}</button>
  </form></div>}
 </main>
}

const {app,BrowserWindow,dialog}=require('electron')
const fs=require('fs'),p=require('path')
const log=s=>fs.appendFileSync('../check.log',s+'\n')
fs.writeFileSync('../check.log','')
function fail(e){log(e.stack||String(e));app.exit(1)}
process.on('uncaughtException',fail)
dialog.showErrorBox=(_a,b)=>fail(b)
app.on('browser-window-created',(_,win)=>{
 win.hide()
 win.webContents.on('preload-error',(_e,_p,err)=>fail(err))
 win.webContents.on('did-finish-load',async()=>{
   try{
    await new Promise(r=>setTimeout(r,10500))
    let state=await win.webContents.executeJavaScript('Promise.all([document.querySelector("h1")?.textContent,window.airspanDesktop.displays().then(a=>a.length),window.airspanDesktop.getAirPlayState().then(s=>s.status),window.airspanDesktop.stats(),window.airspanDesktop.refresh().then(a=>a.length)])')
    log(JSON.stringify(state))
    if(!state[0]||!state[1]||state[2]!=='disconnected'||state[3].active)fail('unexpected start')
    win.close()
   }catch(e){fail(e)}
 })
})
setTimeout(()=>fail('timeout'),40000).unref()
import('./electron/main.mjs').catch(fail)

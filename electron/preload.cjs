const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("airspanDesktop", {
  displays: () => ipcRenderer.invoke("cast:displays"),
  preferences: () => ipcRenderer.invoke("cast:preferences"),
  savePreferences: (value) => ipcRenderer.invoke("cast:save-preferences",value),
  choose: (id, audio, tvOnly) => ipcRenderer.invoke("cast:choose",id,audio,tvOnly),
  onVideoFlow: (fn) => {
    const cb=(_,paused)=>fn(paused)
    ipcRenderer.on('cast:video-flow',cb)
    return ()=>ipcRenderer.removeListener('cast:video-flow',cb)
  },
  refresh: () => ipcRenderer.invoke("cast:refresh"),
  stats: () => ipcRenderer.invoke("cast:stats"),
  sync: (ms) => ipcRenderer.send('cast:sync',ms),
  onDiscoveryError: (fn) => { const cb=()=>fn(); ipcRenderer.on("cast:discovery-error",cb); return ()=>ipcRenderer.removeListener("cast:discovery-error",cb); },
  getAirPlayDevices: () =>
    ipcRenderer.invoke("airspan:get-airplay-devices"),

  getAirPlayState: () =>
    ipcRenderer.invoke("airspan:get-airplay-state"),

  connectAirPlayDevice: (device) =>
    ipcRenderer.invoke(
      "airspan:connect-airplay-device",
      device,
    ),
    submitAirPlayPin: (pin) =>
  ipcRenderer.invoke(
    "airspan:submit-airplay-pin",
    pin,
  ),
  disconnectAirPlayDevice: () =>
    ipcRenderer.invoke(
      "airspan:disconnect-airplay-device",
    ),
  forgetAirPlayDevice: (deviceId) =>
    ipcRenderer.invoke(
      "airspan:forget-airplay-device",
      deviceId,
    ),
sendAirPlayVideoCodec: (payload) => {
  ipcRenderer.send(
    "airspan:airplay-video-codec",
    payload,
  );
},

sendAirPlayVideoFrame: (payload) => {
  ipcRenderer.send(
    "airspan:airplay-video-frame",
    payload,
  );
},

sendAirPlayAudioFrame: (payload) => {
  ipcRenderer.send(
    "airspan:airplay-audio-frame",
    payload,
  );
},
  onAirPlayDevices: (callback) => {
    const listener = (_event, devices) => {
      callback(devices);
    };

    ipcRenderer.on(
      "airspan:airplay-devices",
      listener,
    );

    return () => {
      ipcRenderer.removeListener(
        "airspan:airplay-devices",
        listener,
      );
    };
  },
  onAirPlayState: (callback) => {
    const listener = (_event, state) => {
      callback(state);
    };

    ipcRenderer.on(
      "airspan:airplay-state",
      listener,
    );

    return () => {
      ipcRenderer.removeListener(
        "airspan:airplay-state",
        listener,
      );
    };
  },
});

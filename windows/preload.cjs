'use strict';
const {contextBridge,ipcRenderer}=require('electron');

// No general IPC, path, shell or DOM access across this boundary.
contextBridge.exposeInMainWorld('bell',{
  send:(action,key,value)=>ipcRenderer.invoke('bell:command',action,key,value),
  listen:fn=>{ipcRenderer.on('bell:view',(_event,view)=>fn(view));}
});

import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('electronAPI', {
  getDisplays: () => ipcRenderer.invoke('app:get-displays'),
  onDisplaysChanged: (cb: () => void) => {
    const listener = () => cb()
    ipcRenderer.on('displays:changed', listener)
    return () => { ipcRenderer.removeListener('displays:changed', listener) }
  },
  applyNativeSettings: (s: unknown) => ipcRenderer.invoke('settings:apply-native', s),
  getGpuInfo: () => ipcRenderer.invoke('app:gpu-info'),
  systemInfo: () => ipcRenderer.invoke('app:system-info'),
  // Crash log (Settings → Performa)
  logInfo: () => ipcRenderer.invoke('app:log-info'),
  openLogs: () => ipcRenderer.invoke('app:open-logs'),
  relaunch: () => ipcRenderer.send('app:relaunch'),
  // HDMI matrix (Wall mode)
  matrixListPorts: () => ipcRenderer.invoke('matrix:list-ports'),
  matrixSend: (req: unknown) => ipcRenderer.invoke('matrix:send', req),
  // Phone remote
  remoteSendState: (json: string) => ipcRenderer.send('remote:state', json),
  remoteInfo: () => ipcRenderer.invoke('remote:info'),
  // Stage display (pulpit screen / browsers on the network)
  stageSendState: (json: string) => ipcRenderer.send('stage:state', json),
  remoteRegenerate: () => ipcRenderer.invoke('remote:regenerate'),
  onRemoteCommand: (cb: (cmd: unknown) => void) => {
    const listener = (_e: unknown, cmd: unknown) => cb(cmd)
    ipcRenderer.on('remote:command', listener)
    return () => { ipcRenderer.removeListener('remote:command', listener) }
  },
  // Presentation pointer while ECS is not the focused program
  pointerGlobal: (keys: unknown) => ipcRenderer.send('pointer:global', keys),
  onPointerAction: (cb: (action: unknown) => void) => {
    const listener = (_e: unknown, a: unknown) => cb(a)
    ipcRenderer.on('pointer:action', listener)
    return () => { ipcRenderer.removeListener('pointer:action', listener) }
  },
  // Slide Show PowerPoint
  slideshowStart: (req: unknown) => ipcRenderer.invoke('slideshow:start', req),
  slideshowCmd: (cmd: string) => ipcRenderer.send('slideshow:cmd', cmd),
  onSlideshowEvent: (cb: (e: unknown) => void) => {
    const listener = (_e: unknown, ev: unknown) => cb(ev)
    ipcRenderer.on('slideshow:event', listener)
    return () => { ipcRenderer.removeListener('slideshow:event', listener) }
  },
  onRemoteClients: (cb: (clients: unknown) => void) => {
    const listener = (_e: unknown, clients: unknown) => cb(clients)
    ipcRenderer.on('remote:clients', listener)
    return () => { ipcRenderer.removeListener('remote:clients', listener) }
  },
})

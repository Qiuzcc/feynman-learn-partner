import { contextBridge, ipcRenderer } from 'electron'

if (process.isMainFrame && process.platform === 'darwin')
  contextBridge.exposeInMainWorld('desktopMicrophone', {
    request: () => ipcRenderer.invoke('microphone:request'),
  })

if (process.isMainFrame)
  contextBridge.exposeInMainWorld('diagnostics', {
    microphoneStatus: () => ipcRenderer.invoke('diagnostics:microphone-status'),
    read: () => ipcRenderer.invoke('diagnostics:read'),
    onDisabled(callback: () => void) {
      const notify = () => callback()
      ipcRenderer.on('diagnostics:disabled', notify)
      return () => {
        ipcRenderer.off('diagnostics:disabled', notify)
      }
    },
  })
ipcRenderer.on('window-fullscreen', (_, fullScreen: boolean) => {
  document.documentElement?.toggleAttribute(
    'data-desktop-fullscreen',
    fullScreen,
  )
})

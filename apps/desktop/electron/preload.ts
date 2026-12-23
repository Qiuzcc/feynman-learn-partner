import { ipcRenderer } from 'electron'

// 只同步布局所需的布尔状态，不向页面暴露 Electron 接口。
ipcRenderer.on('window-fullscreen', (_, fullScreen: boolean) => {
  document.documentElement?.toggleAttribute(
    'data-desktop-fullscreen',
    fullScreen,
  )
})

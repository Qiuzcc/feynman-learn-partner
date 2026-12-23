import { app, BrowserWindow, dialog, Menu, WebContentsView } from 'electron'
import type { MenuItemConstructorOptions, Session } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

import { APP_ENTRY_URL, APP_ORIGIN, registerAppScheme } from './app-protocol'
import { installMicrophonePermissions } from './microphone'
import { installNavigationGuards } from './navigation'
import { createAppSession, resolveBackendOrigin } from './service'

const DEV_RENDERER_URL = process.env.DESKTOP_RENDERER_URL
const BACKEND_ORIGIN = resolveBackendOrigin(process.env.VITE_BACKEND_BASE_URL)
const isDev = DEV_RENDERER_URL !== undefined && DEV_RENDERER_URL !== ''

let mainWindow: BrowserWindow | null = null

function resolveWebRoot(): string {
  const base = app.isPackaged
    ? process.resourcesPath
    : join(app.getAppPath(), 'resources')
  return join(base, 'web')
}

function buildMenu(): void {
  const template: MenuItemConstructorOptions[] = [
    { role: 'appMenu' },
    { role: 'editMenu' },
    {
      label: '视图',
      submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function createWindow(allowedOrigins: string[], session: Session): void {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#0a0a0a',
    // 去掉系统标题栏，红绿灯浮在页面侧栏列头上（列头左侧留 80px 安全区）。
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 17 },
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      session,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  mainWindow = win
  // 最大化和全屏可能拥有相同的宽度。导航或刷新后也需同步原生状态。
  const syncFullScreen = () => {
    win.webContents.send('window-fullscreen', win.isFullScreen())
  }
  win.webContents.on('dom-ready', syncFullScreen)
  win.on('enter-full-screen', syncFullScreen)
  win.on('leave-full-screen', syncFullScreen)

  installNavigationGuards(win, allowedOrigins)
  void win.loadURL(isDev ? DEV_RENDERER_URL : APP_ENTRY_URL)
  win.on('closed', () => {
    mainWindow = null
  })
}

async function loadReactDevTools(
  session: Session,
  path: string,
): Promise<void> {
  const extension = await session.extensions.loadExtension(path)
  // React DevTools 8 registers the hook asynchronously in its service worker.
  // Query the scripting API from an extension page before navigating to React.
  const popup = extension.manifest.action?.default_popup
  if (!popup) return

  const { webContents } = new WebContentsView({ webPreferences: { session } })
  try {
    await webContents.loadURL(new URL(popup, extension.url).href)
    const deadline = Date.now() + 3000
    while (Date.now() < deadline) {
      const registered = await webContents.executeJavaScript(`
        chrome.scripting.getRegisteredContentScripts({ ids: ['@react-devtools/hook'] })
          .then(scripts => scripts.length > 0)
      `)
      if (registered) return
      await delay(25)
    }
    throw new Error('Timed out waiting for React DevTools hook')
  } finally {
    webContents.close()
  }
}

async function start(): Promise<void> {
  await registerAppScheme()
  await app.whenReady()

  const appSession = createAppSession(BACKEND_ORIGIN, resolveWebRoot())

  if (isDev) {
    const extensionPath = join(app.getAppPath(), '.devtools', 'react-devtools')
    if (existsSync(extensionPath)) {
      try {
        await loadReactDevTools(appSession, extensionPath)
      } catch (error) {
        console.warn('React DevTools initialization failed', error)
      }
    } else {
      console.warn(`React DevTools extension not found: ${extensionPath}`)
    }
  }

  const allowedOrigins = isDev
    ? [new URL(DEV_RENDERER_URL).origin]
    : [APP_ORIGIN]

  installMicrophonePermissions(appSession, allowedOrigins)
  buildMenu()
  createWindow(allowedOrigins, appSession)
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app.on('window-all-closed', () => {
    app.quit()
  })

  start().catch(error => {
    dialog.showErrorBox(
      '启动失败',
      error instanceof Error ? error.message : String(error),
    )
    app.quit()
  })
}

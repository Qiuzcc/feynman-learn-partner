import { app, BrowserWindow, dialog, Menu, session } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { APP_ENTRY_URL, APP_ORIGIN, registerAppScheme } from './app-protocol'
import { installNavigationGuards } from './navigation'
import { createAppSession, partitionFor, resolveBackendOrigin } from './service'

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

function createWindow(allowedOrigins: string[]): void {
  mainWindow = new BrowserWindow({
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
      partition: partitionFor(BACKEND_ORIGIN),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  installNavigationGuards(mainWindow, allowedOrigins)
  void mainWindow.loadURL(isDev ? DEV_RENDERER_URL : APP_ENTRY_URL)
  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

async function start(): Promise<void> {
  await registerAppScheme()
  await app.whenReady()

  createAppSession(BACKEND_ORIGIN, resolveWebRoot())

  if (isDev) {
    const extensionPath = join(app.getAppPath(), '.devtools', 'react-devtools')
    if (existsSync(extensionPath)) {
      await session.defaultSession.extensions.loadExtension(extensionPath)
    } else {
      console.warn(`React DevTools extension not found: ${extensionPath}`)
    }
  }

  const allowedOrigins = isDev
    ? [new URL(DEV_RENDERER_URL).origin]
    : [APP_ORIGIN]

  buildMenu()
  createWindow(allowedOrigins)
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

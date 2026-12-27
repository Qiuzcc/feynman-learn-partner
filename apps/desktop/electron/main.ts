import { logRum } from './telemetry-debug'
import { startDesktopTelemetry, trusted, type DesktopConfig } from './telemetry'
import { microphoneStatus, requestMicrophone } from './microphone-status'
import {
  systemPreferences,
  ipcMain,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron'
import { app, BrowserWindow, dialog, Menu, WebContentsView } from 'electron'
import type { MenuItemConstructorOptions, Session } from 'electron'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

import { APP_ENTRY_URL, APP_ORIGIN, registerAppScheme } from './app-protocol'
import { installMicrophonePermissions } from './microphone'
import { installNavigationGuards } from './navigation'
import { partitionFor, createAppSession, resolveBackendOrigin } from './service'

const DEV_RENDERER_URL = process.env.DESKTOP_RENDERER_URL
const BACKEND_ORIGIN = resolveBackendOrigin(process.env.VITE_BACKEND_BASE_URL)
const isDev = DEV_RENDERER_URL !== undefined && DEV_RENDERER_URL !== ''

let mainWindow: BrowserWindow | null = null

declare const __DIAGNOSTICS__: DesktopConfig
const diagnostics = __DIAGNOSTICS__
let controller: ReturnType<typeof startDesktopTelemetry> | undefined
function valid(event: IpcMainInvokeEvent | IpcMainEvent) {
  try {
    return (
      !!mainWindow &&
      !mainWindow.isDestroyed() &&
      event.sender === mainWindow.webContents &&
      !!event.senderFrame &&
      event.senderFrame === event.sender.mainFrame &&
      trusted(event.senderFrame.url, isDev && !app.isPackaged)
    )
  } catch {
    return false
  }
}
function configure() {
  const debug =
    isDev &&
    !app.isPackaged &&
    process.env.DEPLOYMENT_MODE === 'dev' &&
    process.env.TELEMETRY_DEBUG === 'true'
  ipcMain.handle('diagnostics:microphone-status', event =>
    microphoneStatus(
      !!controller?.read().enabled && valid(event),
      process.platform,
      () => systemPreferences.getMediaAccessStatus('microphone'),
    ),
  )
  ipcMain.handle('diagnostics:read', event =>
    controller && valid(event) ? controller.read() : { enabled: false },
  )
  if (
    !diagnostics.enabled ||
    diagnostics.origin !== BACKEND_ORIGIN ||
    (diagnostics.deploymentMode === 'dev') !== isDev
  ) {
    if (debug) logRum('disabled or invalid configuration')
    return
  }
  controller = startDesktopTelemetry({
    config: diagnostics,
    origin: BACKEND_ORIGIN,
    debug,
    partition: partitionFor(BACKEND_ORIGIN),
    load: () => require('@arms/rum-electron').default,
    ipc: ipcMain,
    valid,
    notify: () => {
      if (mainWindow && !mainWindow.isDestroyed())
        mainWindow.webContents.send('diagnostics:disabled')
    },
  })

  app.once('before-quit', () => controller?.dispose())
}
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
  const icon = app.isPackaged
    ? undefined
    : join(app.getAppPath(), 'build', 'dev.png')
  if (icon) app.dock?.setIcon(icon)
  const win = new BrowserWindow({
    ...(icon ? { icon } : {}),
    title: app.getName(),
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
      sandbox: true,
      nodeIntegration: false,
    },
  })

  mainWindow = win
  // 保留桌面应用名称，避免网页标题覆盖窗口标题。
  win.on('page-title-updated', event => event.preventDefault())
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
  // 系统授权与可选的监控采样相互独立。
  if (process.platform === 'darwin') {
    ipcMain.handle('microphone:request', event =>
      requestMicrophone(
        valid(event),
        () => systemPreferences.getMediaAccessStatus('microphone'),
        () => systemPreferences.askForMediaAccess('microphone'),
      ),
    )
  }
  try {
    configure()
  } catch {
    controller?.dispose()
    console.warn('诊断采集不可用')
  }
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

// 单实例锁和持久化会话都要在开发版目录下创建。
if (isDev && !app.isPackaged) {
  const devData = join(app.getPath('appData'), app.getName() + '-dev')
  mkdirSync(devData, { recursive: true })
  app.setPath('userData', devData)
  app.setPath('sessionData', devData)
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

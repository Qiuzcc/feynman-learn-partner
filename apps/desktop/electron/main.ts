import { app, BrowserWindow, dialog, Menu, protocol, shell } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import { join } from 'node:path'

import {
  shouldReportExit,
  startAgent,
  waitForPort,
  type AgentChild,
} from './agent-process'
import {
  APP_ENTRY_URL,
  APP_ORIGIN,
  APP_SCHEME,
  createAppProtocolHandler,
  registerAppScheme,
} from './app-protocol'
import { installNavigationGuards } from './navigation'
import { pickPort } from './port'
import { buildAgentEnv, ensureDataDirs, loadSettings } from './settings'

const PREFERRED_PORT = 14111
const PORT_SPAN = 100
const AGENT_START_TIMEOUT_MS = 10_000

const DEV_RENDERER_URL = process.env.DESKTOP_RENDERER_URL
const DEV_MASTRA_URL = process.env.DESKTOP_MASTRA_URL ?? 'http://localhost:4111'

const isDev = DEV_RENDERER_URL !== undefined && DEV_RENDERER_URL !== ''

let mainWindow: BrowserWindow | null = null
let agent: AgentChild | null = null
let mastraUrl = DEV_MASTRA_URL
let configPath = ''
let quitting = false

function logPath(): string {
  return join(app.getPath('userData'), 'logs', 'agent.log')
}

function resolveResourceRoots(): { web: string; agent: string } {
  const base = app.isPackaged
    ? process.resourcesPath
    : join(app.getAppPath(), 'resources')
  return { web: join(base, 'web'), agent: join(base, 'agent') }
}

async function promptForMissingKey(): Promise<boolean> {
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    message: '需要配置模型 API Key',
    detail: `配置文件：${configPath}\n填写 openaiApiKey 后，通过菜单「重启 Agent 服务」生效。`,
    buttons: ['打开配置文件', '退出'],
    defaultId: 0,
    cancelId: 1,
  })
  if (response === 1) return false
  await shell.openPath(configPath)
  return true
}

async function startAgentProcess(): Promise<boolean> {
  const userDataDir = app.getPath('userData')

  ensureDataDirs(userDataDir)
  const settings = loadSettings(configPath)
  if (settings.openaiApiKey.trim() === '') {
    return await promptForMissingKey()
  }

  const port = await pickPort(PREFERRED_PORT, PORT_SPAN)
  mastraUrl = `http://127.0.0.1:${port}`
  const roots = resolveResourceRoots()

  agent = startAgent({
    execPath: process.execPath,
    entry: join(roots.agent, 'server', 'index.mjs'),
    cwd: roots.agent,
    env: buildAgentEnv({
      settings,
      port,
      userDataDir,
      corsOrigins: APP_ORIGIN,
      env: process.env,
    }),
    logPath: logPath(),
  })

  const handle = agent
  handle.child.once('exit', code => {
    if (!shouldReportExit({ quitting, current: agent, handle })) return
    void dialog.showMessageBox({
      type: 'error',
      message: 'Agent 服务已退出',
      detail: `退出码：${code ?? 'unknown'}\n日志：${logPath()}\n可用菜单「重启 Agent 服务」重试。`,
      buttons: ['确定'],
    })
  })

  await waitForPort(port, AGENT_START_TIMEOUT_MS)
  return true
}

async function restartAgent(): Promise<void> {
  if (isDev) {
    mainWindow?.webContents.reload()
    return
  }

  const current = agent
  agent = null
  await current?.stop()

  try {
    const started = await startAgentProcess()
    if (!started) {
      app.quit()
      return
    }
    mainWindow?.webContents.reload()
  } catch (error) {
    dialog.showErrorBox(
      'Agent 重启失败',
      error instanceof Error ? error.message : String(error),
    )
  }
}

function buildMenu(): void {
  const template: MenuItemConstructorOptions[] = [
    { role: 'appMenu' },
    { role: 'editMenu' },
    {
      label: '视图',
      submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }],
    },
    {
      label: 'Agent',
      submenu: [
        {
          label: '打开配置文件',
          click: () => void shell.openPath(configPath),
        },
        {
          label: '打开数据目录',
          click: () => void shell.openPath(app.getPath('userData')),
        },
        {
          label: '重启 Agent 服务',
          click: () => void restartAgent(),
        },
      ],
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
      contextIsolation: true,
      nodeIntegration: false,
      additionalArguments: [`--mastra-url=${mastraUrl}`],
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

  configPath = join(app.getPath('userData'), 'settings.json')

  let allowedOrigins: string[]

  if (isDev) {
    allowedOrigins = [new URL(DEV_RENDERER_URL).origin]
  } else {
    const started = await startAgentProcess()
    if (!started) {
      app.quit()
      return
    }
    const roots = resolveResourceRoots()
    protocol.handle(APP_SCHEME, createAppProtocolHandler(roots.web))
    allowedOrigins = [APP_ORIGIN]
  }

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

  app.on('before-quit', event => {
    if (quitting || agent === null) return
    event.preventDefault()
    quitting = true
    const stopping = agent.stop()
    agent = null
    void stopping.finally(() => app.quit())
  })

  start().catch(error => {
    dialog.showErrorBox(
      '启动失败',
      error instanceof Error ? error.message : String(error),
    )
    app.quit()
  })
}

import type { Session, WebContents } from 'electron'
import { expect, it, vi } from 'vitest'

import { APP_ENTRY_URL, APP_ORIGIN } from './app-protocol'
import { installMicrophonePermissions } from './microphone'

const hasSwitch = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({ app: { commandLine: { hasSwitch } } }))

const dev = 'http://localhost:3000'
const foreign = 'app://mastra-shell.other'

function handlers(url = APP_ENTRY_URL) {
  const check = vi.fn<Session['setPermissionCheckHandler']>()
  const request = vi.fn<Session['setPermissionRequestHandler']>()
  installMicrophonePermissions(
    {
      setPermissionCheckHandler: check,
      setPermissionRequestHandler: request,
    } as unknown as Session,
    [APP_ORIGIN, dev],
  )
  const contents = { getURL: () => url } as WebContents
  const [checkPermission] = check.mock.calls[0]!
  const [requestPermission] = request.mock.calls[0]!
  return {
    check: (mediaType: 'audio' | 'video', origin = url, isMainFrame = true) =>
      checkPermission!(contents, 'media', origin, {
        isMainFrame,
        mediaType,
        requestingUrl: url,
      }),
    request(
      mediaTypes: ('audio' | 'video')[],
      requestingUrl = url,
      isMainFrame = true,
      securityOrigin = url,
    ) {
      const answer = vi.fn()
      requestPermission!(contents, 'media', answer, {
        mediaTypes,
        requestingUrl,
        isMainFrame,
        securityOrigin,
      })
      expect(answer).toHaveBeenCalledOnce()
      return answer.mock.calls[0]![0]
    },
    checkPermission,
    requestPermission,
    contents,
  }
}

function videoOrForeignAllowed() {
  const { check, request } = handlers()
  return [
    check('video'),
    check('audio', foreign),
    request(['video']),
    request(['audio', 'video']),
    request([]),
    request(['audio'], foreign),
    request(['audio'], APP_ENTRY_URL, true, foreign),
    handlers(foreign).request(['audio'], APP_ENTRY_URL, true, APP_ORIGIN),
  ].some(Boolean)
}

it('不允许第三方页面和摄像头', () =>
  expect(videoOrForeignAllowed()).toBe(false))

it.each([dev, APP_ENTRY_URL])('允许可信主框架 %s 使用麦克风', url => {
  const { check, request } = handlers(url)
  expect(check('audio')).toBe(true)
  expect(request(['audio'])).toBe(true)
})

it('拒绝同源子框架的权限检查及请求', () => {
  const { check, request } = handlers()
  expect(check('audio', APP_ORIGIN, false)).toBe(false)
  expect(request(['audio'], APP_ENTRY_URL, false)).toBe(false)
})

it('保留原有非媒体权限', () => {
  const { checkPermission, requestPermission, contents } = handlers()
  const details = { isMainFrame: true, requestingUrl: APP_ENTRY_URL }
  expect(checkPermission!(contents, 'fullscreen', APP_ORIGIN, details)).toBe(
    true,
  )
  const granted = vi.fn()
  requestPermission!(contents, 'fullscreen', granted, details)
  expect(granted).toHaveBeenCalledExactlyOnceWith(true)
})

it('保留 Electron 默认拒绝同步读取剪贴板的检查', () => {
  const { checkPermission, contents } = handlers()
  expect(
    checkPermission!(contents, 'deprecated-sync-clipboard-read', APP_ORIGIN, {
      isMainFrame: true,
      requestingUrl: APP_ENTRY_URL,
    }),
  ).toBe(false)
})

it.runIf(process.platform === 'darwin')(
  '保留 macOS 禁用定位的命令行选项',
  () => {
    const { requestPermission, contents } = handlers()
    const details = { isMainFrame: true, requestingUrl: APP_ENTRY_URL }
    const granted = vi.fn()
    hasSwitch.mockImplementationOnce(name => name === 'disable-geolocation')
    requestPermission!(contents, 'geolocation', granted, details)
    expect(granted).toHaveBeenCalledExactlyOnceWith(false)
    requestPermission!(contents, 'geolocation', granted, details)
    expect(granted).toHaveBeenLastCalledWith(true)
  },
)

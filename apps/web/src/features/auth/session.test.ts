// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { workspaceFetch } from '@/lib/http/workspace-fetch'
import { pendingKey, Session } from './session'

const platform = vi.hoisted(() => ({ desktop: false }))
vi.mock('@/lib/config', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/config')>()),
  get IS_DESKTOP() {
    return platform.desktop
  },
}))

it('silently checks every web restore and visibility return until expiry', async () => {
  vi.useFakeTimers()
  const { http, server } = backend()
  const session = new Session()
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const stop = session.mount()
  try {
    await vi.advanceTimersByTimeAsync(0)
    const initial = ready(session)
    const changed = vi.fn()
    session.subscribe(changed)
    for (const event of ['pageshow', 'visibilitychange', 'visibilitychange']) {
      http.mockClear()
      if (event === 'visibilitychange') {
        hidden.mockReturnValue(true)
        document.dispatchEvent(new Event(event))
        expect(http).not.toHaveBeenCalled()
        hidden.mockReturnValue(false)
        document.dispatchEvent(new Event(event))
      } else {
        window.dispatchEvent(new Event(event))
      }
      expect(http).toHaveBeenCalledOnce()
      expect(session.state).toBe(initial)
      await vi.advanceTimersByTimeAsync(0)
      expect(changed).not.toHaveBeenCalled()
    }
    server.offline = true
    http.mockClear()
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(http).toHaveBeenCalledOnce()
    expect(session.state).toBe(initial)

    server.offline = false
    server.user = null
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
    expect(initial.scope.signal.aborted).toBe(true)
    expect(session.state).toMatchObject({
      kind: 'signedOut',
      reason: 'expired',
    })
  } finally {
    stop()
  }
})

it('masks on storage changes and releases the lock when another window finishes', async () => {
  const { http, server } = backend()
  const session = new Session()
  const stop = session.mount()
  try {
    await vi.waitFor(() => expect(session.state.kind).toBe('ready'))
    const delayed = Promise.withResolvers<Response>()
    http.mockReturnValueOnce(delayed.promise)
    localStorage.setItem(pendingKey, 'A')
    window.dispatchEvent(new StorageEvent('storage', { key: pendingKey }))
    expect(session.state.kind).toBe('signingOut')
    server.user = null
    localStorage.removeItem(pendingKey)
    window.dispatchEvent(new StorageEvent('storage', { key: pendingKey }))
    delayed.resolve(
      Response.json({ user: { id: 'A', name: 'A', email: 'a@example.org' } }),
    )
    await vi.waitFor(() => expect(session.state.kind).toBe('signedOut'))
    expect(server.logout).not.toHaveBeenCalled()
  } finally {
    stop()
  }
})

function backend() {
  const server = {
    user: 'A' as string | null,
    owner: '',
    offline: false,
    logout: vi.fn(),
    anonymous: false,
    expired: false,
    createGuest: vi.fn(async () =>
      Response.json({ userId: 'guest-id', kind: 'anonymous' }, { status: 201 }),
    ),
  }
  const http = vi.fn(async (url: string, init: RequestInit) => {
    const id = server.user
    switch (new URL(url).pathname) {
      case '/auth/get-session':
        if (server.offline) return new Response(null, { status: 503 })
        return Response.json(
          id && {
            user: {
              id,
              isAnonymous: server.anonymous,
              name: id,
              email: `${id}@example.org`,
            },
          },
        )
      case '/guest-sessions':
        expect(JSON.parse(String(init.body))).toEqual({})
        return server.createGuest()
      case '/identity':
        if (server.expired) return new Response(null, { status: 401 })
        if (server.anonymous)
          return Response.json({ kind: 'anonymous', userId: id })
        return Response.json({ kind: 'member', userId: server.owner || id })
      case '/auth/sign-out':
        server.logout(
          init.method,
          new Headers(init.headers).get('X-Expected-User-Id'),
        )
        if (server.offline) throw new Error('offline')
        server.user = null
        return Response.json({ success: true })
      default:
        throw new Error('Unexpected endpoint')
    }
  })
  vi.stubGlobal('fetch', http)
  return { server, http }
}

afterEach(() => {
  platform.desktop = false
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

async function desktopSession() {
  platform.desktop = true
  vi.useFakeTimers()
  const { http, server } = backend()
  const session = new Session()
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const visibility = (value: boolean) => {
    hidden.mockReturnValue(value)
    document.dispatchEvent(new Event('visibilitychange'))
  }
  const stop = session.mount()
  await vi.advanceTimersByTimeAsync(0)
  const initial = ready(session)
  http.mockClear()
  return { session, initial, http, server, visibility, stop }
}

it('ignores short desktop absences and silently probes once at exactly one hour', async () => {
  const { session, initial, http, visibility, stop } = await desktopSession()
  try {
    const changed = vi.fn()
    session.subscribe(changed)
    visibility(true)
    vi.advanceTimersByTime(3_599_999)
    visibility(false)
    expect(http).not.toHaveBeenCalled()
    window.dispatchEvent(new Event('blur'))
    vi.advanceTimersByTime(1_800_000)
    visibility(true)
    vi.advanceTimersByTime(1_800_000)
    visibility(false)
    window.dispatchEvent(new Event('focus'))
    expect(session.isCurrent(initial.scope)).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(http).toHaveBeenCalledTimes(2)
    expect(changed).not.toHaveBeenCalled()
  } finally {
    stop()
  }
})

it('retries a transient desktop probe failure without dropping the workspace and detects expiry', async () => {
  const { session, initial, server, http, stop } = await desktopSession()
  try {
    server.offline = true
    window.dispatchEvent(new Event('blur'))
    vi.advanceTimersByTime(3_600_001)
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(0)
    expect(http).toHaveBeenCalledOnce()
    expect(session.isCurrent(initial.scope)).toBe(true)
    server.offline = false
    server.user = null
    await vi.advanceTimersByTimeAsync(60_000)
    expect(session.state).toEqual({ kind: 'signedOut', reason: 'expired' })
    expect(initial.scope.signal.aborted).toBe(true)
  } finally {
    stop()
  }
})

it('retires the desktop scope when the session changes even if the owner check hangs', async () => {
  const { session, initial, http, visibility, stop } = await desktopSession()
  try {
    const owner = Promise.withResolvers<Response>()
    http
      .mockResolvedValueOnce(
        Response.json({ user: { id: 'B', name: 'B', email: 'b@example.org' } }),
      )
      .mockImplementationOnce(() => owner.promise)
    visibility(true)
    vi.advanceTimersByTime(3_600_000)
    visibility(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(initial.scope.signal.aborted).toBe(true)
    expect(session.state.kind).toBe('checking')
    owner.resolve(Response.json({ kind: 'member', userId: 'B' }))
    await vi.advanceTimersByTimeAsync(0)
    expect(ready(session).account.id).toBe('B')
  } finally {
    stop()
  }
})

it('lets an explicit invalidation supersede a silent desktop probe', async () => {
  const { session, initial, http, visibility, server, stop } =
    await desktopSession()
  try {
    const stale = Promise.withResolvers<Response>()
    http.mockImplementationOnce(() => stale.promise)
    visibility(true)
    vi.advanceTimersByTime(3_600_000)
    visibility(false)
    server.user = 'B'
    initial.scope.onInvalid?.()
    expect(session.state.kind).toBe('checking')
    await vi.advanceTimersByTimeAsync(0)
    stale.resolve(Response.json(null))
    await vi.advanceTimersByTimeAsync(0)
    expect(ready(session).account.id).toBe('B')
  } finally {
    stop()
  }
})

function ready(session: Session) {
  const state = session.state
  if (state.kind !== 'ready') throw new Error(state.kind)
  return state
}

it('locks a restarted window before probing a pending logout and never signs out B', async () => {
  const { server } = backend()
  const first = new Session()
  await first.verify()
  server.offline = true
  await first.signOut()
  const restarted = new Session()
  const check = restarted.verify()
  expect(restarted.state.kind).toBe('signingOut')
  await check
  expect(first.state).toMatchObject({ kind: 'signingOut', retry: true })
  expect(restarted.state.kind).toBe('signingOut')
  server.offline = false
  server.user = 'B'
  const signOutB = server.logout.mockClear()
  await restarted.signOut()
  expect(signOutB).not.toHaveBeenCalled()
  expect(ready(restarted).account.id).toBe('B')
  await first.verify()
  expect(ready(first).account.id).toBe('B')
})

it('stops at null, fails closed on mismatch or outage and recovers', async () => {
  const { server, http } = backend()
  const session = new Session()
  server.user = null
  await session.verify()
  expect(session.state.kind).toBe('signedOut')
  expect(http).toHaveBeenCalledTimes(1)
  server.user = 'A'
  server.owner = 'B'
  await session.verify()
  expect(session.state.kind).toBe('unavailable')
  server.owner = ''
  server.offline = true
  await session.verify()
  expect(session.state.kind).toBe('unavailable')
  server.offline = false
  await session.verify()
  expect(ready(session).account.id).toBe('A')
})

it('masks A during a 503 and reuses its scope after successful verification', async () => {
  const { server } = backend()
  const session = new Session()
  await session.verify()
  const { scope } = ready(session)

  server.offline = true
  await session.verify()
  expect(session.state).toEqual({ kind: 'unavailable' })
  expect(session.isCurrent(scope)).toBe(false)

  server.offline = false
  await session.verify()
  expect(ready(session).scope).toBe(scope)
  expect(session.isCurrent(scope)).toBe(true)
})

it('masks verification, preserves unchanged scope and ignores obsolete probes and late 401 after A/B/A', async () => {
  const { server, http } = backend()
  const session = new Session()
  await session.verify()
  const firstA = ready(session).scope
  const check = session.verify()
  expect(session.state.kind).toBe('checking')
  await check
  expect(ready(session).scope).toBe(firstA)
  const late = Promise.withResolvers<Response>()
  const pending = workspaceFetch(firstA, () => late.promise)('/threads')
  const probe = Promise.withResolvers<Response>()
  http.mockReturnValueOnce(probe.promise)
  const old = session.verify()
  server.user = 'B'
  await session.verify()
  expect(ready(session).account.id).toBe('B')
  expect(firstA.signal.aborted).toBe(true)
  server.user = 'A'
  await session.verify()
  expect(session.isCurrent(firstA)).toBe(false)
  const count = http.mock.calls.length
  probe.resolve(Response.json(null))
  late.resolve(new Response(null, { status: 401 }))
  await Promise.all([pending, old])
  const afterLate401 = ready(session)
  expect(afterLate401.account.id).toBe('A')
  expect(http).toHaveBeenCalledTimes(count)
})

it.each([401, 409])(
  'coalesces workspace invalidations (%i) but ignores version conflicts',
  async status => {
    const { server, http } = backend()
    const session = new Session()
    await session.verify()
    const { scope } = ready(session)
    await workspaceFetch(scope, async () =>
      Response.json({ error: 'version_conflict' }, { status: 409 }),
    )('/settings')
    expect(http).toHaveBeenCalledTimes(2)
    server.user = null
    const send = workspaceFetch(scope, async () =>
      Response.json({ error: 'identity_changed' }, { status }),
    )
    await Promise.all([send('/a'), send('/b')])
    await vi.waitFor(() => expect(session.state.kind).toBe('signedOut'))
    expect(session.state).toMatchObject({ reason: 'expired' })
    expect(http).toHaveBeenCalledTimes(3)
  },
)

it('keeps a local lock after storage failure and retries with the original expected user', async () => {
  const { server } = backend()
  const session = new Session()
  await session.verify()
  const { scope } = ready(session)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
    throw new Error('quota')
  })
  await session.signOut()
  expect(scope.signal.aborted).toBe(true)
  expect(session.state).toMatchObject({
    kind: 'signingOut',
    retry: true,
    reason: 'storage',
  })
  await session.verify()
  expect(session.state.kind).toBe('signingOut')
  expect(server.logout).not.toHaveBeenCalled()
  await session.signOut()
  expect(server.logout).toHaveBeenCalledWith('POST', 'A')
  expect(session.state).toEqual({ kind: 'signedOut', reason: 'empty' })
})

it('retires the old A scope when a delayed logout event arrives after A/B/A', async () => {
  const { server } = backend()
  const session = new Session()
  const stop = session.mount()
  try {
    await vi.waitFor(() => expect(session.state.kind).toBe('ready'))
    const first = ready(session).scope
    // Another tab has already cleared its lock and signed back in as A.
    expect(localStorage.getItem(pendingKey)).toBeNull()
    window.dispatchEvent(
      new StorageEvent('storage', { key: pendingKey, newValue: 'A' }),
    )
    expect(first.signal.aborted).toBe(true)
    await vi.waitFor(() => expect(session.state.kind).toBe('ready'))
    expect(ready(session).scope.epoch).toBeGreaterThan(first.epoch)
    expect(ready(session).account.id).toBe('A')
    expect(server.logout).not.toHaveBeenCalled()
  } finally {
    stop()
  }
})

it('distinguishes local storage denial from service failure and recovers only after verification', async () => {
  const { http } = backend()
  const session = new Session()
  await session.verify()
  const { scope } = ready(session)
  const count = http.mock.calls.length
  vi.spyOn(Storage.prototype, 'getItem').mockImplementationOnce(() => {
    throw new DOMException('Blocked', 'SecurityError')
  })
  await session.verify()
  expect(session.state).toEqual({ kind: 'unavailable', reason: 'storage' })
  expect(session.isCurrent(scope)).toBe(false)
  expect(http).toHaveBeenCalledTimes(count)
  const retry = session.verify()
  expect(session.state).toMatchObject({ kind: 'checking', reason: 'storage' })
  await retry
  expect(ready(session).account.id).toBe('A')
})

import { readAccount } from './api'
it('拒绝匿名 Cookie 和正式身份不一致', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          user: { id: 'a', name: 'n', email: '', isAnonymous: true },
        }),
      )
      .mockResolvedValueOnce(Response.json({ userId: 'a', kind: 'member' })),
  )
  await expect(readAccount(new AbortController().signal)).rejects.toThrow(
    'Identity mismatch',
  )
})

it('合并并发建号与复核，确认 Cookie 后才进入匿名工作区', async () => {
  const { server } = backend()
  server.user = null
  const session = new Session()
  await session.verify()
  expect(server.createGuest).not.toHaveBeenCalled()
  const signal = new AbortController().signal
  server.createGuest.mockImplementationOnce(async () => {
    server.user = 'guest-id'
    server.anonymous = true
    return Response.json(
      { userId: 'guest-id', kind: 'anonymous' },
      { status: 201 },
    )
  })
  await Promise.all([
    session.ensureAnonymous(signal),
    session.ensureAnonymous(signal),
    session.verify(),
  ])
  expect(server.createGuest).toHaveBeenCalledOnce()
  expect(ready(session).scope.kind).toBe('anonymous')
})

it.each([200, 400, 404, 409, 429, 503, 'timeout'])(
  '建号未确认时保留失败状态，不自动重发 %s',
  async status => {
    const { server } = backend()
    server.user = null
    const session = new Session()
    await session.verify()
    const signal = new AbortController().signal
    if (status === 'timeout')
      server.createGuest.mockRejectedValueOnce(
        new DOMException('timeout', 'TimeoutError'),
      )
    else if (typeof status === 'number' && status !== 200)
      server.createGuest.mockResolvedValueOnce(new Response(null, { status }))
    await session.ensureAnonymous(signal)
    await session.verify()
    await session.ensureAnonymous(signal)
    expect(server.createGuest).toHaveBeenCalledOnce()
    expect(session.state).toMatchObject({ reason: 'creationFailed' })
    session.resetGuestEntry()
    server.user = 'B'
    await session.ensureAnonymous(signal)
    expect(ready(session).scope.userId).toBe('B')
    expect(server.createGuest).toHaveBeenCalledOnce()
  },
)

it('工作区失效后仅清理残留匿名 Cookie，复核不解除失效提示', async () => {
  const { server } = backend()
  server.anonymous = true
  server.expired = true
  const session = new Session()
  await session.verify()
  expect(server.logout).toHaveBeenCalledWith('POST', 'A')
  await session.verify()
  await session.ensureAnonymous(new AbortController().signal)
  expect(session.state).toMatchObject({ reason: 'expired' })
  expect(server.createGuest).not.toHaveBeenCalled()
})

it('待退出时不创建匿名身份', async () => {
  const { server } = backend()
  const session = new Session()
  server.user = null
  await session.verify()
  server.user = 'A'
  localStorage.setItem(pendingKey, 'A')
  await session.ensureAnonymous(new AbortController().signal)
  expect(server.createGuest).not.toHaveBeenCalled()
  expect(session.state.kind).toBe('signingOut')
})

it('等待身份锁时离开公开入口会取消等待，之后仍可再次进入', async () => {
  const { server } = backend()
  server.user = null
  const session = new Session()
  await session.verify()
  const entry = new AbortController()
  const request = vi.fn(
    (_key: string, { signal }: { signal: AbortSignal }) =>
      new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), {
          once: true,
        })
      }),
  )
  vi.stubGlobal('navigator', { locks: { request } })
  const pending = session.ensureAnonymous(entry.signal)
  expect(request).toHaveBeenCalledOnce()
  entry.abort()
  await pending
  expect(server.createGuest).not.toHaveBeenCalled()
  expect(session.state).toEqual({ kind: 'signedOut', reason: 'empty' })
})

it('离开入口不会重放已发出的建号操作，响应丢失后仍按 Cookie 复核', async () => {
  const { server } = backend()
  server.user = null
  const session = new Session()
  await session.verify()
  const entry = new AbortController()
  server.createGuest.mockImplementationOnce(async () => {
    entry.abort()
    server.user = 'guest-id'
    server.anonymous = true
    throw new TypeError('disconnected')
  })
  await session.ensureAnonymous(entry.signal)
  expect(ready(session).scope.userId).toBe('guest-id')
  expect(server.createGuest).toHaveBeenCalledOnce()
})

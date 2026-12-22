import { clearPositions } from '@/lib/storage/workspace-storage'
import { IS_DESKTOP, MASTRA_URL } from '@/lib/config'
import { ConversationApiError } from '@/lib/http/request'
import type { Scope } from '@/lib/workspace'
import { postSignOut, readAccount, readSession, type Account } from './api'

export type SessionState =
  | { kind: 'checking'; reconnecting?: boolean; reason?: 'storage' }
  | { kind: 'unavailable'; reason?: 'storage' }
  | { kind: 'guest'; expired?: boolean }
  | { kind: 'signingOut'; retry: boolean; reason?: 'storage' }
  | { kind: 'ready'; account: Account; scope: Scope }

export const pendingKey = `pending-sign-out:${MASTRA_URL}`
const DESKTOP_RECHECK_AFTER_MS = 60 * 60 * 1000
const RETRY_DELAY_MS = 60_000

function watchDesktopResume(resume: () => void) {
  // 失焦和隐藏可能先后发生，只记录第一次离开，恢复时只消费一次。
  let awaySince = document.hidden ? Date.now() : null
  let blurred = false
  const update = () => {
    if (blurred || document.hidden) {
      awaySince ??= Date.now()
      return
    }
    const start = awaySince
    awaySince = null
    if (start !== null && Date.now() - start >= DESKTOP_RECHECK_AFTER_MS)
      resume()
  }
  const blur = () => {
    blurred = true
    update()
  }
  const focus = () => {
    blurred = false
    update()
  }
  window.addEventListener('blur', blur)
  window.addEventListener('focus', focus)
  document.addEventListener('visibilitychange', update)
  return () => {
    window.removeEventListener('blur', blur)
    window.removeEventListener('focus', focus)
    document.removeEventListener('visibilitychange', update)
  }
}

function transientFailure(error: unknown) {
  return (
    error instanceof TypeError ||
    (error instanceof DOMException &&
      (error.name === 'TimeoutError' || error.name === 'NetworkError')) ||
    (error instanceof ConversationApiError &&
      (error.status >= 500 || error.status === 408 || error.status === 429))
  )
}

class StorageUnavailable extends Error {}

// 只标记存储操作自身的异常，网络请求也可能抛出 DOMException。
function pendingStorage<T>(operation: (storage: Storage) => T): T {
  try {
    return operation(window.localStorage)
  } catch {
    throw new StorageUnavailable()
  }
}

function readPending() {
  return pendingStorage(store => store.getItem(pendingKey))
}

export class Session {
  state: SessionState = { kind: 'checking' }
  private listeners = new Set<() => void>()
  private operation?: AbortController
  private retryTimer?: number
  private workspace?: { scope: Scope; controller: AbortController }
  private epoch = 0
  private posting = false
  private channel?: BroadcastChannel
  private pending: string | null = null
  private unsaved: string | null = null

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private publish(state: SessionState) {
    this.state = state
    for (const notify of this.listeners) notify()
  }

  private release() {
    if (this.workspace?.scope.kind === 'anonymous')
      clearPositions(this.workspace.scope)
    this.workspace?.controller.abort()
    this.workspace = undefined
  }

  notifyAndVerify = () => {
    this.channel?.postMessage('changed')
    return this.verify()
  }

  mount = () => {
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(`identity:${MASTRA_URL}`)
      this.channel.onmessage = this.verify
    }
    const visible = () => {
      if (!document.hidden) void this.verify()
    }
    const storage = (event: StorageEvent) => {
      // A suspended tab may receive the logout after A has already signed back in.
      if (
        event.key === pendingKey &&
        event.newValue === this.workspace?.scope.userId
      )
        this.release()
      if (event.key === pendingKey || event.key === null) void this.verify()
    }
    window.addEventListener('storage', storage)
    window.addEventListener('pageshow', this.verify)
    const stopDesktop = IS_DESKTOP ? watchDesktopResume(this.resume) : null
    if (!IS_DESKTOP) document.addEventListener('visibilitychange', visible)
    void this.verify()
    return () => {
      window.removeEventListener('storage', storage)
      window.removeEventListener('pageshow', this.verify)
      document.removeEventListener('visibilitychange', visible)
      stopDesktop?.()
      this.channel?.close()
      this.channel = undefined
      this.dispose()
    }
  }

  dispose() {
    window.clearTimeout(this.retryTimer)
    this.operation?.abort()
    this.release()
    this.state = { kind: 'checking' }
  }

  isCurrent = (scope: Scope) =>
    this.state.kind === 'ready' &&
    !scope.signal.aborted &&
    this.state.scope.epoch === scope.epoch &&
    this.state.scope.signal === scope.signal &&
    scope.origin === MASTRA_URL &&
    scope.userId === this.state.account.id

  private accept(account: Account | null) {
    if (!account) {
      const expired = Boolean(this.workspace)
      this.release()
      return this.publish({ kind: 'guest', expired })
    }
    if (
      this.workspace?.scope.userId !== account.id ||
      this.workspace.scope.kind !== account.kind
    )
      this.release()
    if (!this.workspace) {
      const controller = new AbortController()
      const scope: Scope = {
        origin: MASTRA_URL,
        userId: account.id,
        kind: account.kind,
        epoch: ++this.epoch,
        signal: controller.signal,
        onInvalid: () => {
          if (this.isCurrent(scope)) void this.verify()
        },
      }
      this.workspace = { controller, scope }
    }
    this.publish({ kind: 'ready', account, scope: this.workspace.scope })
  }

  verify = () => this.run(null)

  private resume = () => {
    if (this.state.kind === 'ready') void this.run(null, true)
    else if (this.state.kind === 'unavailable') void this.verify()
  }

  withIdentityChange = async <T>(action: () => Promise<T>): Promise<T> => {
    if (!navigator.locks) return action()
    return navigator.locks.request('identity:' + MASTRA_URL, action)
  }
  signOut = () => {
    const target =
      this.state.kind === 'ready' ? this.state.account.id : this.pending
    return target
      ? this.withIdentityChange(() => this.run(target))
      : Promise.resolve()
  }

  private async run(target: string | null, silent = false): Promise<void> {
    if (this.posting) return
    window.clearTimeout(this.retryTimer)
    this.operation?.abort()
    const operation = new AbortController()
    this.operation = operation
    const signal = AbortSignal.any([
      operation.signal,
      AbortSignal.timeout(15_000),
    ])
    const initial = this.state.kind === 'ready' && target !== null
    try {
      if (initial) this.unsaved = target
      const stored = readPending()
      this.pending = stored ?? this.unsaved
      if (this.pending) {
        const id = this.pending
        if (!stored && target === id) {
          pendingStorage(store => store.setItem(pendingKey, id))
          this.unsaved = null
        }
        this.release()
        this.publish({ kind: 'signingOut', retry: false })
        const same =
          (initial && !stored) || (await readSession(signal))?.id === id
        signal.throwIfAborted()
        if (same) {
          if (target !== id || readPending() !== id) {
            return this.publish({ kind: 'signingOut', retry: true })
          }
          this.posting = true
          try {
            await postSignOut(id, signal)
            signal.throwIfAborted()
          } finally {
            this.posting = false
          }
        }
        if (readPending() === id)
          pendingStorage(store => store.removeItem(pendingKey))
        if (this.unsaved === id) this.unsaved = null
        this.pending = null
      }
      if (!silent) {
        const reconnecting =
          this.state.kind === 'unavailable' ||
          (this.state.kind === 'checking' && this.state.reconnecting)
        const storage =
          'reason' in this.state && this.state.reason === 'storage'
        this.publish(
          reconnecting
            ? {
                kind: 'checking',
                reconnecting,
                ...(storage && { reason: 'storage' as const }),
              }
            : { kind: 'checking' },
        )
      }
      const account = await readAccount(signal, id => {
        // 已知换户时不能继续展示旧账号，哪怕第二个请求尚未完成。
        if (this.state.kind === 'ready' && this.state.account.id !== id) {
          this.release()
          this.publish({ kind: 'checking' })
        }
      })
      signal.throwIfAborted()
      if (readPending() || this.unsaved) return this.verify()
      if (
        this.state.kind === 'ready' &&
        account?.id === this.state.account.id &&
        account.kind === this.state.account.kind &&
        account.name === this.state.account.name &&
        account.email === this.state.account.email
      )
        return
      this.accept(account)
    } catch (error) {
      if (operation.signal.aborted) return
      if (silent && this.state.kind === 'ready') {
        if (transientFailure(error)) {
          this.retryTimer = window.setTimeout(this.resume, RETRY_DELAY_MS)
          return
        }
        if (error instanceof ConversationApiError && error.status === 401)
          return this.accept(null)
        this.release()
      }
      this.pending ??= this.unsaved
      if (this.pending) this.release()
      const reason =
        error instanceof StorageUnavailable
          ? { reason: 'storage' as const }
          : {}
      this.publish(
        this.pending
          ? { kind: 'signingOut', retry: true, ...reason }
          : { kind: 'unavailable', ...reason },
      )
    }
  }
}

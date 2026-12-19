import { MASTRA_URL } from '@/lib/config'
import type { Scope } from '@/lib/workspace'
import { postSignOut, readAccount, readSession, type Account } from './api'

export type SessionState =
  | { kind: 'checking'; reconnecting?: boolean; reason?: 'storage' }
  | { kind: 'unavailable'; reason?: 'storage' }
  | { kind: 'guest'; expired?: boolean }
  | { kind: 'signingOut'; retry: boolean; reason?: 'storage' }
  | { kind: 'ready'; account: Account; scope: Scope }

export const pendingKey = `pending-sign-out:${MASTRA_URL}`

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
    document.addEventListener('visibilitychange', visible)
    void this.verify()
    return () => {
      window.removeEventListener('storage', storage)
      window.removeEventListener('pageshow', this.verify)
      document.removeEventListener('visibilitychange', visible)
      this.channel?.close()
      this.channel = undefined
      this.dispose()
    }
  }

  dispose() {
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
    if (this.workspace?.scope.userId !== account.id) this.release()
    if (!this.workspace) {
      const controller = new AbortController()
      const scope: Scope = {
        origin: MASTRA_URL,
        userId: account.id,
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

  signOut = () => {
    const target =
      this.state.kind === 'ready' ? this.state.account.id : this.pending
    return target ? this.run(target) : Promise.resolve()
  }

  private async run(target: string | null): Promise<void> {
    if (this.posting) return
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
      const reconnecting =
        this.state.kind === 'unavailable' ||
        (this.state.kind === 'checking' && this.state.reconnecting)
      const storage = 'reason' in this.state && this.state.reason === 'storage'
      this.publish(
        reconnecting
          ? {
              kind: 'checking',
              reconnecting,
              ...(storage && { reason: 'storage' as const }),
            }
          : { kind: 'checking' },
      )
      const account = await readAccount(signal)
      signal.throwIfAborted()
      if (readPending() || this.unsaved) return this.verify()
      this.accept(account)
    } catch (error) {
      if (operation.signal.aborted) return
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

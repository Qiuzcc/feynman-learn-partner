import { useSession } from '@/features/auth/session-provider'
import { readSession } from '@/features/auth/api'
import type {
  GuestEntryProblem,
  GuestIntent,
} from '@/features/auth/guest-intent'
import { readPublicStatus, startGuest } from '@/lib/http/public-services'
import { ConversationApiError } from '@/lib/http/request'
import { useState, useRef, useEffect } from 'react'
import type { SessionState } from '@/features/auth/session'
import type { Scope } from '@/lib/workspace'
import { useAuthNavigation } from './use-auth-navigation'

type MountedWorkspace = {
  scope: Scope
  autoSend: boolean
  skipSuggestions: boolean
  takeGuestDraft: () => string | null
}

// 草稿只交给本次登录的工作区，运行时就绪后最多读取一次。
function createDraftReader(text: string | null) {
  return () => {
    const draft = text
    text = null
    return draft
  }
}

const noDraft = () => null

export function useWorkspaceLifecycle(state: SessionState, pathname: string) {
  const [draft, setDraft] = useState('')
  const { intent, deepLink, openAuth, cancel, clearIntent } = useAuthNavigation(
    pathname,
    state.kind === 'signingOut',
  )
  const { verify, withIdentityChange } = useSession()
  const [pending, setPending] = useState<{
    id?: string
    intent: GuestIntent
  } | null>(null)
  const [problem, setProblem] = useState<GuestEntryProblem | null>(null)
  const [starting, setStarting] = useState(false)
  const operation = useRef<AbortController | null>(null)
  useEffect(() => () => operation.current?.abort(), [])
  async function beginGuest(action: GuestIntent) {
    if (operation.current || state.kind !== 'guest') return
    if (state.expired) return openAuth('login')
    const token = new AbortController()
    operation.current = token
    const signal = AbortSignal.any([token.signal, AbortSignal.timeout(15000)])
    // 在等待跨标签锁前即区分首发与主动登录，只有收到匹配的建号结果才自动执行。
    setPending({ intent: action })
    setStarting(true)
    setProblem(null)
    let attempted = false
    try {
      await withIdentityChange(async () => {
        signal.throwIfAborted()
        if (
          action.type === 'send' &&
          !(await readPublicStatus(signal, undefined, { intent: 'chat' }))
        ) {
          setPending(null)
          return openAuth('draft')
        }
        if (await readSession(signal)) {
          await verify()
          return
        }
        attempted = true
        const id = await startGuest(
          action.type === 'send' ? 'chat' : action.type,
          signal,
        )
        signal.throwIfAborted()
        if (id === null) {
          setPending(null)
          return openAuth(
            action.type === 'send' ? 'draft' : { path: '/' + action.type },
          )
        }
        setPending({ id, intent: action })
        await verify()
      })
    } catch (e) {
      if (!token.signal.aborted) {
        if (e instanceof ConversationApiError ? e.status === 409 : attempted)
          await verify()
        setProblem({
          source: action.type,
          issue: e instanceof ConversationApiError ? e.issue : undefined,
        })
      }
    } finally {
      operation.current = null
      setStarting(false)
    }
  }
  // 区分首次验证和游客登录，身份复核期间保留已验证的工作区。
  const [workspace, setWorkspace] = useState<
    'initial' | 'guest' | MountedWorkspace
  >(state.kind === 'guest' ? 'guest' : 'initial')
  const mounted = typeof workspace === 'object' ? workspace : null
  const ready = state.kind === 'ready'
  const reset =
    mounted !== null &&
    (state.kind === 'guest' ||
      state.kind === 'signingOut' ||
      (ready && mounted.scope.epoch !== state.scope.epoch))
  const action =
    ready &&
    state.scope.kind === 'anonymous' &&
    pending?.id === state.scope.userId
      ? pending.intent
      : null
  const recoverDraft =
    ready && state.scope.kind === 'anonymous'
      ? !pending?.id || pending.id === state.scope.userId
      : Boolean(intent)
  const target = reset
    ? '/'
    : action
      ? action.type === 'send'
        ? '/chat/new'
        : '/' + action.type
      : intent === 'account'
        ? '/settings/account'
        : typeof intent === 'object' && intent
          ? intent.path
          : recoverDraft &&
              draft.trim() &&
              (pathname === '/' || pathname === '/chat/new')
            ? '/chat/new'
            : pathname
  const redirect = (ready || reset) && target !== pathname

  // 等待目标路由到位，再在同一次提交前处理挂载、草稿和登录意图。
  if (!redirect) {
    if (reset) {
      setWorkspace(
        state.kind === 'guest' || mounted.scope.kind === 'anonymous'
          ? 'guest'
          : 'initial',
      )
    } else if (state.kind === 'guest' && workspace !== 'guest') {
      setWorkspace('guest')
    } else if (ready && !mounted) {
      setWorkspace({
        scope: state.scope,
        autoSend: action?.type === 'send',
        skipSuggestions:
          state.scope.kind === 'anonymous' ||
          workspace === 'guest' ||
          Boolean(intent || draft.trim()),
        takeGuestDraft: createDraftReader(
          pathname === '/chat/new'
            ? action?.type === 'send'
              ? action.text
              : recoverDraft
                ? draft
                : null
            : null,
        ),
      })
    }
    if (reset || ready) {
      if (pending) setPending(null)
      if (problem) setProblem(null)
      if (draft) setDraft('')
      if (intent) clearIntent()
    }
  }

  return {
    auth: {
      guestProblem:
        state.kind === 'guest' && problem
          ? { ...problem, dismiss: () => setProblem(null) }
          : null,
      openAuth: (next: Parameters<typeof openAuth>[0]) => {
        setProblem(null)
        openAuth(next)
      },
      beginGuest,
      starting,
      autoSend: mounted?.autoSend ?? false,
      draft,
      setDraft: (text: string) => {
        if (!text.trim() && problem?.source === 'send') setProblem(null)
        setDraft(text)
      },
      takeGuestDraft: mounted?.takeGuestDraft ?? noDraft,
    },
    mounted: reset ? null : mounted,
    masked: !ready || redirect,
    redirectTo: redirect ? target : null,
    showAuth: Boolean(intent || deepLink),
    deepLink,
    cancel,
  }
}

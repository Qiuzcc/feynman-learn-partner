import { useState } from 'react'
import type { SessionState } from '@/features/auth/session'
import type { Scope } from '@/lib/workspace'
import { useAuthNavigation } from './use-auth-navigation'

type MountedWorkspace = {
  scope: Scope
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
  const target = reset
    ? '/'
    : intent === 'account'
      ? '/settings/account'
      : typeof intent === 'object' && intent
        ? intent.path
        : draft.trim() && (pathname === '/' || pathname === '/chat/new')
          ? '/chat/new'
          : pathname
  const redirect = (ready || reset) && target !== pathname

  // 等待目标路由到位，再在同一次提交前处理挂载、草稿和登录意图。
  if (!redirect) {
    if (reset) {
      setWorkspace(state.kind === 'guest' ? 'guest' : 'initial')
    } else if (state.kind === 'guest' && workspace !== 'guest') {
      setWorkspace('guest')
    } else if (ready && !mounted) {
      setWorkspace({
        scope: state.scope,
        skipSuggestions:
          workspace === 'guest' || Boolean(intent || draft.trim()),
        takeGuestDraft: createDraftReader(
          pathname === '/chat/new' ? draft : null,
        ),
      })
    }
    if (reset || ready) {
      if (draft) setDraft('')
      if (intent) clearIntent()
    }
  }

  return {
    auth: {
      openAuth,
      draft,
      setDraft,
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

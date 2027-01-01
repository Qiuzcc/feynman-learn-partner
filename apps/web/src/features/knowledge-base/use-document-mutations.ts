import {
  useMutation,
  useMutationState,
  useQueryClient,
} from '@tanstack/react-query'
import type { Scope } from '@/lib/workspace'
import { ConversationApiError } from '@/lib/http/request'
import { knowledgeApi } from './api'
import { confirmMetadata, forgetDocument } from './document-metadata'

const prefix = ['knowledge', 'document'] as const
type Intent = { id: string; favorite?: boolean }
// Covers the synchronous gap before React renders pending state, including
// body saves and deletes which don't publish their payload to MutationCache.
const locks = new WeakMap<Scope, Set<string>>()
export function acquireDocument(scope: Scope, id: string) {
  if (scope.signal.aborted) return false
  const active = locks.get(scope) ?? new Set<string>()
  if (active.has(id)) return false
  active.add(id)
  locks.set(scope, active)
  return true
}
export function releaseDocument(scope: Scope, id: string) {
  locks.get(scope)?.delete(id)
}

export function useDocumentMutations(scope: Scope) {
  const client = useQueryClient()
  const pending = useMutationState({
    filters: { mutationKey: prefix, status: 'pending' },
    select: m => m.state.variables as Intent,
  })
  const targets = new Map(pending.map(intent => [intent.id, intent.favorite]))
  function onError(error: Error, { id }: Intent) {
    if (scope.signal.aborted) return
    if (
      error instanceof ConversationApiError &&
      [403, 404].includes(error.status)
    )
      forgetDocument(scope, id)
    else if (!(error instanceof ConversationApiError) || error.status >= 500)
      void client.invalidateQueries({
        queryKey: ['knowledge', 'documents'],
        refetchType: 'none',
      })
  }
  const toggle = useMutation({
    mutationKey: [...prefix, 'favorite'],
    mutationFn: async ({
      id,
      favorite: value,
    }: {
      id: string
      favorite: boolean
    }) => {
      scope.signal.throwIfAborted()
      const { favorite, updatedAt } = await knowledgeApi(
        scope,
      ).setKnowledgeDocumentFavorite(id, value)
      return { favorite, updatedAt }
    },
    onSuccess: (patch, { id }) => confirmMetadata(scope, id, patch),
    onError,
  })
  const rename = useMutation({
    mutationKey: [...prefix, 'rename'],
    mutationFn: async ({ id, title: name }: { id: string; title: string }) => {
      scope.signal.throwIfAborted()
      const { title, updatedAt } = await knowledgeApi(
        scope,
      ).renameKnowledgeDocument(id, name)
      return { title, updatedAt }
    },
    onSuccess: (patch, { id }) => confirmMetadata(scope, id, patch),
    onError,
  })
  async function run(id: string, work: () => Promise<unknown>) {
    if (!acquireDocument(scope, id)) throw Error('文档正在更新，请稍后重试')
    try {
      await work()
    } finally {
      releaseDocument(scope, id)
    }
  }
  return {
    rename: (id: string, title: string) =>
      run(id, () => rename.mutateAsync({ id, title })),
    pendingIds: new Set(targets.keys()),
    isPending: (id: string) => targets.has(id),
    favoriteTarget: (id: string) => targets.get(id),
    favorite: (id: string, favorite: boolean) =>
      run(id, () => toggle.mutateAsync({ id, favorite })),
  }
}

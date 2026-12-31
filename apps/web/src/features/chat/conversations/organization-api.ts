import { workspaceClient, readJson, readEmpty } from '@/lib/http/rpc'
import type {
  OrganizationChange,
  SidebarSnapshot,
  SidebarRow,
} from '@/lib/http/rpc-types'
import type { Scope } from '@/lib/workspace'
import { listConversations } from './api'
const api = (scope: Scope) => workspaceClient(scope).conversations
const legacy = new WeakSet<Scope>()
export type SidebarResult = {
  mode: 'legacy' | 'paged'
  snapshot: SidebarSnapshot
}
export async function loadSidebar(scope: Scope): Promise<SidebarResult> {
  if (!legacy.has(scope)) {
    const response = await api(scope).organization.sidebar.$get()
    if (
      response.status !== 404 ||
      (await response.clone().text()) !== '404 Not Found'
    ) {
      return { mode: 'paged', snapshot: await readJson(response, scope.signal) }
    }
  }
  const items: SidebarRow[] = (await listConversations(scope)).map(
    conversation => ({ conversation, folderId: null, pinnedAt: null }),
  )
  legacy.add(scope)
  return {
    mode: 'legacy',
    snapshot: {
      pinned: [],
      folders: [],
      ungrouped: { items, nextCursor: null },
      latestThreadId: items[0]?.conversation.id ?? null,
    },
  }
}
export type PageOptions = { cursor?: string; folderId?: string; limit?: number }
export async function getSidebarPage(scope: Scope, input: PageOptions) {
  const { limit, ...rest } = input
  return readJson(
    await api(scope).organization.threads.$get({
      query: {
        ...rest,
        ...(limit !== undefined ? { limit: String(limit) } : {}),
      },
    }),
    scope.signal,
  )
}
export async function getSidebarRow(scope: Scope, id: string) {
  return readJson(
    await api(scope)[':threadId'].organization.$get({
      param: { threadId: encodeURIComponent(id) },
    }),
    scope.signal,
  )
}
export async function organizeConversation(
  scope: Scope,
  id: string,
  change: OrganizationChange,
) {
  return readJson(
    await api(scope)[':threadId'].organization.$put({
      param: { threadId: encodeURIComponent(id) },
      json: change,
    }),
    scope.signal,
  )
}
export async function createFolder(scope: Scope, name: string) {
  return readJson(
    await api(scope).organization.folders.$post({ json: { name } }),
    scope.signal,
  )
}
export async function renameFolder(scope: Scope, id: string, name: string) {
  return readJson(
    await api(scope).organization.folders[':folderId'].$patch({
      param: { folderId: encodeURIComponent(id) },
      json: { name },
    }),
    scope.signal,
  )
}
export async function deleteFolder(scope: Scope, id: string) {
  return readEmpty(
    await api(scope).organization.folders[':folderId'].$delete({
      param: { folderId: encodeURIComponent(id) },
    }),
    scope.signal,
  )
}

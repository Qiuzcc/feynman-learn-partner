import { removeConfirmedRow, placeRow } from './sidebar-projection'
import { getWorkspaceQueryClient } from '@/lib/workspace-query'
import {
  sidebarKey,
  sidebarOptions,
  type Key,
  type PageState,
  type SidebarState,
} from './sidebar-query'
import type {
  ConversationDTO,
  SidebarPage,
  SidebarRow,
} from '@/lib/http/rpc-types'
import { ConversationApiError } from '@/lib/http/request'
import type { Scope } from '@/lib/workspace'
import { loadSidebar, getSidebarPage, getSidebarRow } from './organization-api'

const emptyPage: PageState = {
  ids: [],
  nextCursor: null,
  initialized: false,
  loading: false,
  error: false,
  stale: false,
}
const idOf = (row: SidebarRow) => row.conversation.id
const stores = new WeakMap<Scope, ReturnType<typeof buildSidebarStore>>()
export function createSidebarStore(scope: Scope) {
  scope.signal.throwIfAborted()
  const previous = stores.get(scope)
  if (previous) return previous
  const store = buildSidebarStore(scope)
  stores.set(scope, store)
  scope.signal.addEventListener('abort', () => stores.delete(scope), {
    once: true,
  })
  return store
}
function buildSidebarStore(scope: Scope) {
  const client = getWorkspaceQueryClient(scope)
  const empty: SidebarState = {
    revision: 0,
    mode: 'loading',
    byId: new Map(),
    pinnedIds: [],
    folders: [],
    latestThreadId: null,
    pages: new Map(),
    error: false,
  }
  const snapshot = () => client.getQueryData<SidebarState>(sidebarKey) ?? empty
  const visible = new Set<Key>([null])
  const anchors = new Map<Key, string | null>()
  const generations = new Map<Key, number>()
  const deleted = new Set<string>()
  const revisions = new Map<string, number>()
  let clock = 0,
    snapshotVersion = 0
  function publish(change: Partial<SidebarState>) {
    if (scope.signal.aborted) return
    const current = snapshot()
    client.setQueryData(sidebarKey, {
      ...current,
      ...change,
      revision: current.revision + 1,
    })
  }
  const current = (key: Key) => snapshot().pages.get(key) ?? emptyPage
  function updatePage(key: Key, change: Partial<PageState>) {
    publish({
      pages: new Map(snapshot().pages).set(key, { ...current(key), ...change }),
    })
  }
  function merge(items: SidebarRow[], start: number) {
    const rows = new Map(snapshot().byId)
    for (const item of items) {
      const id = idOf(item)
      if (!deleted.has(id) && (revisions.get(id) ?? 0) <= start)
        rows.set(id, item)
    }
    return rows
  }
  // Rebuild from the head without splicing old cursors onto a new page.
  async function rebuild(key: Key, first?: SidebarPage, start = clock) {
    const previous = current(key)
    const generation = (generations.get(key) ?? 0) + 1
    generations.set(key, generation)
    const valid = () =>
      !scope.signal.aborted && generations.get(key) === generation
    const replace = !!first || previous.stale
    updatePage(key, { loading: true, error: false })
    let cursor = replace ? null : previous.nextCursor
    const items: SidebarRow[] = []
    let retry = true
    try {
      do {
        let page: SidebarPage
        try {
          page =
            first ??
            (await getSidebarPage(scope, {
              ...(key ? { folderId: key } : {}),
              ...(cursor ? { cursor } : {}),
            }))
          first = undefined
        } catch (e) {
          if (!valid()) return
          if (
            e instanceof ConversationApiError &&
            e.status === 400 &&
            cursor &&
            retry
          ) {
            retry = false
            updatePage(key, { stale: true })
            cursor = null
            items.length = 0
            continue
          }
          throw e
        }
        if (!valid()) return
        items.push(...page.items)
        if (cursor && cursor === page.nextCursor) throw Error('Repeated cursor')
        cursor = page.nextCursor
        const anchor = anchors.get(key)
        if (
          !replace ||
          !cursor ||
          items.length >= previous.ids.length ||
          (anchor && items.some(r => idOf(r) === anchor))
        )
          break
      } while (valid())
      if (!valid()) return
      const byId = merge(items, start)
      const ids = [
        ...new Set([
          ...(replace || !retry ? [] : previous.ids),
          ...items.map(idOf),
        ]),
      ].filter(id => {
        const row = byId.get(id)
        return row && !row.pinnedAt && row.folderId === key
      })
      publish({
        byId,
        pages: new Map(snapshot().pages).set(key, {
          ...emptyPage,
          initialized: true,
          ids,
          nextCursor: cursor,
        }),
      })
    } catch (error) {
      if (!valid()) return
      updatePage(key, { loading: false, error: true })
      if (key && error instanceof ConversationApiError && error.status === 404)
        void refresh().catch(() => {})
    }
  }
  async function loadMore(key: Key) {
    const page = current(key)
    if (page.loading || (page.initialized && !page.stale && !page.nextCursor))
      return
    await rebuild(key)
  }
  function invalidate(keys: Key[]) {
    for (const key of new Set(keys)) {
      generations.set(key, (generations.get(key) ?? 0) + 1)
      updatePage(key, { stale: true, loading: false })
      if (visible.has(key) && snapshot().mode === 'paged') void rebuild(key)
    }
  }
  const options = sidebarOptions(scope, fetchSnapshot)
  async function refresh() {
    scope.signal.throwIfAborted()
    return client.fetchQuery(options)
  }
  // A read started before a successful write cannot confirm that write.
  let latestReconciliation: Promise<SidebarState> | undefined
  function reconcile(): Promise<SidebarState> {
    // A later write can cancel our read. Its snapshot must also serve our waiters.
    const follow = (): Promise<SidebarState> | undefined =>
      latestReconciliation !== request ? latestReconciliation : undefined
    const request: Promise<SidebarState> = (async () => {
      scope.signal.throwIfAborted()
      snapshotVersion++
      await client.cancelQueries(
        { queryKey: sidebarKey, exact: true },
        { revert: false, silent: true },
      )
      const newer = follow()
      if (newer) return newer
      try {
        const result = await refresh()
        return follow() ?? result
      } catch (error) {
        const next = follow()
        if (next) return next
        throw error
      }
    })()
    latestReconciliation = request
    return request
  }
  async function fetchSnapshot(): Promise<SidebarState> {
    const version = ++snapshotVersion,
      start = clock
    try {
      const { mode, snapshot: response } = await loadSidebar(scope)
      scope.signal.throwIfAborted()
      if (version !== snapshotVersion) return snapshot()
      const { pinned, folders, ungrouped, latestThreadId } = response
      const pinnedSet = new Set(pinned.map(idOf))
      const folderIds = new Set(folders.map(f => f.id))
      const byId = merge(pinned, start)
      const pages = new Map(snapshot().pages)
      for (const key of pages.keys()) {
        if (!key || folderIds.has(key)) continue
        generations.set(key, (generations.get(key) ?? 0) + 1)
        pages.delete(key)
      }
      for (const [id, row] of byId) {
        if (row.folderId && !folderIds.has(row.folderId))
          byId.set(id, { ...row, folderId: null })
        if (row.pinnedAt && !pinnedSet.has(id))
          byId.set(id, { ...byId.get(id)!, pinnedAt: null })
      }
      publish({
        mode,
        folders,
        pages,
        byId,
        latestThreadId,
        pinnedIds: pinned.map(idOf).filter(id => !deleted.has(id)),
        error: false,
      })
      void rebuild(null, ungrouped, start)
      if (mode === 'paged')
        invalidate([...pages.keys()].filter(key => key !== null))
      return snapshot()
    } catch (error) {
      if (version === snapshotVersion) publish({ error: true })
      throw error
    }
  }
  function applyFolderName(id: string, name: string) {
    const { folders } = snapshot()
    if (!folders.some(f => f.id === id)) return
    snapshotVersion++
    publish({ folders: folders.map(f => (f.id === id ? { ...f, name } : f)) })
  }
  function applyRow(row: SidebarRow) {
    const id = idOf(row)
    if (deleted.has(id)) return
    revisions.set(id, ++clock)
    snapshotVersion++
    publish(placeRow(snapshot(), row))
  }
  function removeRow(id: string) {
    if (deleted.has(id) || scope.signal.aborted) return
    deleted.add(id)
    snapshotVersion++
    publish(removeConfirmedRow(snapshot(), id))
  }
  async function resolve(id: string, force = false) {
    if (deleted.has(id)) return null
    const cached = snapshot().byId.get(id)
    if ((cached && !force) || snapshot().mode === 'legacy')
      return cached ?? null
    const start = clock
    try {
      const row = await getSidebarRow(scope, id)
      const byId = merge([row], start)
      publish({ byId })
      return byId.get(id) ?? null
    } catch (error) {
      if (error instanceof ConversationApiError && error.status === 404)
        return null
      throw error
    }
  }
  function setConversations(
    update: (list: ConversationDTO[]) => ConversationDTO[],
  ) {
    const previous = snapshot().byId
    const existing = [...previous.values()].map(r => r.conversation)
    const next = update(existing)
    const byId = new Map<string, SidebarRow>()
    for (const conversation of next) {
      const id = conversation.id,
        old = previous.get(id)
      if (deleted.has(id)) continue
      if (old?.conversation !== conversation) revisions.set(id, ++clock)
      byId.set(id, { folderId: null, pinnedAt: null, ...old, conversation })
    }
    publish({ byId })
  }
  return {
    snapshot,
    options,
    loadMore,
    resolve,
    applyRow,
    applyFolderName,
    removeRow,
    isDeleted: (id: string) => deleted.has(id),
    refresh,
    reconcile,
    invalidate,
    setConversations,
    setVisible: (key: Key, value: boolean) => {
      if (value) visible.add(key)
      else visible.delete(key)
    },
    setAnchor: (key: Key, id: string | null) => {
      anchors.set(key, id)
    },
  }
}

import type { SidebarState } from './sidebar-query'
import type { SidebarRow } from '@/lib/http/rpc-types'

export function detach(state: SidebarState, id: string, row?: SidebarRow) {
  const pages = new Map(state.pages)
  for (const [key, page] of pages)
    if (page.ids.includes(id))
      pages.set(key, { ...page, ids: page.ids.filter(x => x !== id) })
  const byId = new Map(state.byId)
  if (row) byId.set(id, row)
  else byId.delete(id)
  const pinnedIds = state.pinnedIds.filter(x => x !== id)
  if (row?.pinnedAt) pinnedIds.unshift(id)
  return { pages, byId, pinnedIds }
}

export function removeConfirmedRow(
  state: SidebarState,
  id: string,
): SidebarState {
  const old = state.byId.get(id)
  return {
    ...state,
    ...detach(state, id),
    latestThreadId: state.latestThreadId === id ? null : state.latestThreadId,
    folders: old?.folderId
      ? state.folders.map(folder =>
          folder.id !== old.folderId
            ? folder
            : {
                ...folder,
                totalCount: Math.max(0, folder.totalCount - 1),
                count: Math.max(0, folder.count - Number(!old.pinnedAt)),
              },
        )
      : state.folders,
  }
}

export function placeRow(
  state: SidebarState,
  row: SidebarRow,
  temporary = false,
) {
  const id = row.conversation.id
  const old = state.byId.get(id)
  const folders = state.folders.map(f => {
    const delta = (r?: SidebarRow) => Number(r?.folderId === f.id)
    return {
      ...f,
      totalCount: f.totalCount + delta(row) - delta(old),
      count:
        f.count +
        delta(row) * Number(!row.pinnedAt) -
        delta(old) * Number(!old?.pinnedAt),
    }
  })
  const change = detach(state, id, row)
  if (!row.pinnedAt) {
    const page =
      change.pages.get(row.folderId) ??
      (temporary
        ? {
            ids: [],
            initialized: false,
            nextCursor: null,
            loading: false,
            error: false,
            stale: false,
          }
        : undefined)
    if (page && (page.initialized || temporary)) {
      const ids = [id, ...page.ids].sort(
        (a, b) =>
          change.byId
            .get(b)!
            .conversation.updatedAt.localeCompare(
              change.byId.get(a)!.conversation.updatedAt,
            ) || b.localeCompare(a),
      )
      change.pages.set(row.folderId, { ...page, ids })
    }
  }

  return { ...change, folders }
}

export type PinIntent = { id: string; pinned: boolean }
export function projectPins(
  state: SidebarState,
  intents: readonly PinIntent[],
): SidebarState {
  let view = state
  for (const { id, pinned } of intents) {
    const row = view.byId.get(id)
    if (!row || !!row.pinnedAt === pinned) continue
    // Only the rendered view gets a placeholder. The server owns the timestamp.
    view = {
      ...view,
      ...placeRow(view, { ...row, pinnedAt: pinned ? 'pending' : null }, true),
    }
  }
  return view
}

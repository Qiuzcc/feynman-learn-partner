import { ChevronRight, Folder, FolderOpen } from 'lucide-react'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useOptionalWorkspaceScope } from '@/components/workspace/workspace-scope'
import { readPosition, writePosition } from '@/lib/storage/workspace-storage'
import type { ConversationDTO, FolderSummary } from '@/lib/http/rpc-types'
import { groupConversations } from '../conversations/conversation-groups'
import type { Sidebar } from '../conversations/use-sidebar-pages'
import { ConversationSection } from './conversation-section'

type Props = {
  sidebar: Sidebar
  selectedId: string | null
  reveal?: { id: string } | null | undefined
  onNewInFolder?: ((id: string) => void) | undefined
  renderRow: (conversation: ConversationDTO, hint?: string) => ReactNode
  folderMenu?: (folder: FolderSummary) => ReactNode
  now?: Date | undefined
}
const caption =
  'bg-sidebar text-muted-foreground sticky top-0 z-10 px-2 py-1.5 text-caption'
export function ConversationSections({
  sidebar,
  selectedId,
  reveal,
  onNewInFolder,
  renderRow,
  folderMenu,
  now,
}: Props) {
  const { byId, folders, pages, pinnedIds, error } = sidebar.state
  const scope = useOptionalWorkspaceScope()
  const anchor = useRef<{ id: string; top: number } | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState<Set<string>>(() => {
    try {
      const ids: unknown =
        scope && JSON.parse(readPosition(scope, 'folders') ?? '[]')
      if (Array.isArray(ids))
        return new Set(ids.filter(id => typeof id === 'string'))
    } catch {
      /* Ignore invalid local preferences. */
    }
    return new Set()
  })
  const [day, setDay] = useState(() => new Date())
  useEffect(() => {
    const update = () => setDay(new Date())
    const timer = setTimeout(
      update,
      new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime() -
        Date.now() +
        30,
    )
    window.addEventListener('focus', update)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('focus', update)
    }
  }, [day])
  const [navigation, setNavigation] = useState({ selectedId, reveal })
  const [moved, setMoved] = useState<string | null>(reveal?.id ?? null)
  if (navigation.reveal !== reveal || navigation.selectedId !== selectedId) {
    setNavigation({ selectedId, reveal })
    setMoved(reveal && navigation.reveal !== reveal ? reveal.id : null)
  }
  const target = moved ?? selectedId
  const selected = target ? byId.get(target) : null
  const destination = selected?.pinnedAt ? null : selected?.folderId
  const [lastTarget, setLastTarget] = useState({
    target,
    destination,
    initial: true,
  })
  if (
    lastTarget.initial ||
    target !== lastTarget.target ||
    destination !== lastTarget.destination
  ) {
    setLastTarget({ target, destination, initial: false })
    if (destination && !expanded.has(destination))
      setExpanded(new Set(expanded).add(destination))
  }
  useLayoutEffect(() => {
    anchor.current = null
    if (!target) return
    const element = Array.from(
      root.current?.querySelectorAll<HTMLElement>('[data-thread]') ?? [],
    ).find(el => el.dataset.thread === target)
    element?.scrollIntoView?.({ block: 'nearest' })
  }, [target, destination, reveal])
  useEffect(() => {
    if (!scope || (!folders.length && !readPosition(scope, 'folders'))) return
    writePosition(
      scope,
      'folders',
      JSON.stringify(folders.filter(f => expanded.has(f.id)).map(f => f.id)),
    )
  }, [scope, expanded, folders])
  // Keep the first visible conversation steady while sections resize.
  useLayoutEffect(() => {
    const container = root.current?.closest('nav')
    if (!container) return
    const entries = () =>
      Array.from(container.querySelectorAll<HTMLElement>('[data-thread]'))
    if (anchor.current) {
      const el = entries().find(
        item => item.dataset.thread === anchor.current?.id,
      )
      if (el)
        container.scrollTop +=
          el.getBoundingClientRect().top - anchor.current.top
    }
    const capture = () => {
      const top = container.getBoundingClientRect().top
      const first = entries().find(
        item => item.getBoundingClientRect().bottom > top,
      )
      const id = first?.dataset.thread
      anchor.current =
        id && first ? { id, top: first.getBoundingClientRect().top } : null
      if (id) sidebar.setAnchor(byId.get(id)?.folderId ?? null, id)
    }
    capture()
    container.addEventListener('scroll', capture, { passive: true })
    return () => container.removeEventListener('scroll', capture)
  }, [sidebar, byId, expanded])
  function toggle(id: string) {
    setExpanded(old => {
      const next = new Set(old)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  function rows(key: string | null) {
    const ids = new Set(pages.get(key)?.ids)
    for (const id of [selectedId, moved]) if (id) ids.add(id)
    return [...ids]
      .flatMap(id => {
        const row = byId.get(id)
        return row && !row.pinnedAt && row.folderId === key
          ? [row.conversation]
          : []
      })
      .sort(
        (a, b) =>
          b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id),
      )
  }
  function renderItems(key: string | null, items: ConversationDTO[]) {
    const regular = new Set(pages.get(key)?.ids)
    return (
      <ul className="space-y-0.5">
        {items.map(c =>
          renderRow(
            c,
            regular.has(c.id)
              ? undefined
              : c.id === selectedId
                ? '当前会话'
                : '已移动',
          ),
        )}
      </ul>
    )
  }
  const groups = groupConversations(rows(null), now ?? day)
  return (
    <div ref={root}>
      {error && (
        <button
          type="button"
          className="p-2 text-meta text-muted-foreground"
          onClick={() => void sidebar.refresh().catch(() => {})}
        >
          侧栏加载失败，重试
        </button>
      )}
      {pinnedIds.length > 0 && (
        <section>
          <div className={caption}>置顶</div>
          <ul>
            {pinnedIds.map(id => {
              const row = byId.get(id)
              return row?.pinnedAt ? renderRow(row.conversation) : null
            })}
          </ul>
        </section>
      )}
      {folders.length > 0 && (
        <section className="border-b pb-2 mb-2">
          <div className={caption}>文件夹</div>
          {folders.map(folder => {
            const open = expanded.has(folder.id)
            const Icon = open ? FolderOpen : Folder
            return (
              <div key={folder.id}>
                <div className="group relative flex items-center rounded-md hover:bg-accent">
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-body"
                    aria-expanded={open}
                    onClick={() => toggle(folder.id)}
                  >
                    <ChevronRight
                      className={
                        'text-muted-foreground size-3 shrink-0 transition-transform ' +
                        (open ? 'rotate-90' : '')
                      }
                    />
                    <Icon className="size-4 shrink-0 text-primary" />
                    <span className="flex-1 truncate text-start">
                      {folder.name}
                    </span>
                    <span className="text-caption text-muted-foreground group-hover:invisible group-has-focus-visible:invisible group-has-data-popup-open:invisible [@media(hover:none)]:invisible">
                      {folder.count}
                    </span>
                  </button>
                  {folderMenu?.(folder)}
                </div>
                {open && (
                  <div className="ms-3.5 border-l ps-1">
                    <ConversationSection
                      sidebar={sidebar}
                      sectionKey={folder.id}
                      empty={!folder.count}
                    >
                      {renderItems(folder.id, rows(folder.id))}
                      {!folder.count && (
                        <button
                          type="button"
                          className="text-muted-foreground hover:bg-accent w-full rounded-md p-2 text-start text-meta"
                          onClick={() => onNewInFolder?.(folder.id)}
                        >
                          ＋ 新建会话
                        </button>
                      )}
                    </ConversationSection>
                  </div>
                )}
              </div>
            )
          })}
        </section>
      )}
      {groups.map(group => (
        <section key={group.key}>
          <div className={caption}>{group.label}</div>
          {renderItems(null, group.items)}
        </section>
      ))}
      <ConversationSection sidebar={sidebar} sectionKey={null} />
    </div>
  )
}

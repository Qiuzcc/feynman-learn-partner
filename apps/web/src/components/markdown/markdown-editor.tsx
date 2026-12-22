import { Crepe } from '@milkdown/crepe'
import {
  type Ref,
  useImperativeHandle,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'

import { createCodeConfig, setEditorReadOnly } from './markdown-code'
import { observeHeadings, type MarkdownHeading } from './markdown-outline'
export type { MarkdownHeading } from './markdown-outline'
import { observeReading } from './markdown-reading'
import { observeMermaidHosts, type MermaidHost } from './mermaid-host'
import { MermaidPreview } from './mermaid-preview'

import '@milkdown/crepe/theme/common/style.css'
import '@milkdown/crepe/theme/frame.css'
import './markdown-editor.css'

export type MarkdownEditorHandle = { flush: () => void }
export type MarkdownEditorProps = {
  ref?: Ref<MarkdownEditorHandle>
  onReadyChange?: (ready: boolean) => void
  onHeadingsChange?: (items: MarkdownHeading[]) => void
  readingTitle?: string
  onTitleMatch?: (matches: boolean) => void
  density?: 'comfortable' | 'compact'
  defaultValue: string
  onChange: (markdown: string) => void
  flushOnBlur?: boolean
  readOnly?: boolean
  hideToolbar?: boolean
  scrollable?: boolean
  minimal?: boolean
}

export function MarkdownEditor(props: MarkdownEditorProps) {
  const [failed, setFailed] = useState(false)
  if (failed)
    return (
      <div role="alert" className="p-4 text-meta">
        编辑器初始化失败，
        <button
          type="button"
          className="underline"
          onClick={() => setFailed(false)}
        >
          重试
        </button>
      </div>
    )
  return <EditorInstance {...props} onFailure={() => setFailed(true)} />
}

function EditorInstance({
  onReadyChange,
  onFailure,
  ref,
  onHeadingsChange,
  readingTitle,
  onTitleMatch,
  density = 'comfortable',
  defaultValue,
  onChange,
  flushOnBlur = false,
  readOnly = false,
  hideToolbar = false,
  scrollable = true,
  minimal = false,
}: MarkdownEditorProps & { onFailure: () => void }) {
  const notifyReady = useEffectEvent((value: boolean) => onReadyChange?.(value))
  const fail = useEffectEvent(onFailure)
  const [hosts, setHosts] = useState<MermaidHost[]>([])
  const [copied, setCopied] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const crepeRef = useRef<Crepe | null>(null)
  const syncedReadOnlyRef = useRef(readOnly)
  const flushRef = useRef<(() => void) | null>(null)
  useImperativeHandle(ref, () => ({ flush: () => flushRef.current?.() }), [])
  const readyRef = useRef(false)
  const onChangeRef = useRef(onChange)
  const initialValueRef = useRef(defaultValue)
  // 功能开关只在挂载时读取，避免重建编辑器丢失选区和编辑历史。
  const initialFeaturesRef = useRef(
    minimal || hideToolbar
      ? {
          [Crepe.Feature.Toolbar]: false,
          ...(minimal && { [Crepe.Feature.BlockEdit]: false }),
        }
      : undefined,
  )
  const initialFlushOnBlurRef = useRef(flushOnBlur)

  useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  useEffect(() => {
    const root = rootRef.current
    if (!root) return

    let disposed = false
    let copyTimer: number | undefined
    const crepe = new Crepe({
      root,
      defaultValue: initialValueRef.current,
      features: initialFeaturesRef.current,
      featureConfigs: {
        [Crepe.Feature.CodeMirror]: createCodeConfig(() => {
          if (disposed) return
          setCopied(true)
          window.clearTimeout(copyTimer)
          copyTimer = window.setTimeout(() => setCopied(false), 1500)
        }),
      },
    })
    const stopObserving = observeMermaidHosts(root, setHosts)
    readyRef.current = false
    crepeRef.current = crepe
    const focusEvents = new AbortController()
    crepe.on(listener => {
      flushRef.current = () => listener.flush()
      listener.markdownUpdated((_ctx, markdown) => {
        if (!disposed) onChangeRef.current(markdown)
      })
      // 失焦后的操作可能立即读取草稿，不能等编辑器的防抖回调。
      if (initialFlushOnBlurRef.current) {
        listener.blur(() => listener.flush())
        // CodeMirror 的焦点不经过 ProseMirror 的 blur 插件。
        root.addEventListener(
          'blur',
          event => {
            if (
              event.target instanceof Element &&
              event.target.closest('.cm-editor, .cm-content')
            )
              listener.flush()
          },
          { capture: true, signal: focusEvents.signal },
        )
      }
    })
    void crepe
      .create()
      .then(() => {
        if (disposed) return
        readyRef.current = true
        return setEditorReadOnly(crepe, syncedReadOnlyRef.current)
      })
      .then(() => {
        if (!disposed) notifyReady(true)
      })
      .catch(() => {
        if (!disposed) fail()
      })

    return () => {
      disposed = true
      notifyReady(false)
      flushRef.current = null
      focusEvents.abort()
      stopObserving()
      window.clearTimeout(copyTimer)
      void crepe.destroy().catch(() => {})
      crepeRef.current = null
    }
  }, [])

  useEffect(() => {
    if (syncedReadOnlyRef.current === readOnly) return

    syncedReadOnlyRef.current = readOnly
    // The create effect owns the initial readonly update. Later changes are
    // safe to apply once creation has completed.
    if (crepeRef.current && readyRef.current) {
      void Promise.resolve(setEditorReadOnly(crepeRef.current, readOnly)).catch(
        () => {},
      )
    }
  }, [readOnly])

  useEffect(() => {
    const root = rootRef.current
    if (root && readingTitle !== undefined && readOnly)
      return observeReading(root, readingTitle, onTitleMatch)
  }, [readingTitle, readOnly, onTitleMatch])

  useEffect(() => {
    const root = rootRef.current
    if (root && onHeadingsChange)
      return observeHeadings(root, onHeadingsChange, readingTitle)
  }, [onHeadingsChange, readingTitle])

  return (
    <>
      <div
        ref={rootRef}
        data-density={density}
        data-readonly={readOnly || undefined}
        className={
          scrollable
            ? 'markdown-editor h-full overflow-y-auto'
            : 'markdown-editor'
        }
      />
      {hosts.map(({ id, target, source, editing }) =>
        createPortal(
          <MermaidPreview source={source} editing={editing} />,
          target,
          id,
        ),
      )}
      {copied && (
        <div
          role="status"
          className="pointer-events-none fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-foreground px-3 py-2 text-meta text-background"
        >
          代码已复制
        </div>
      )}
    </>
  )
}

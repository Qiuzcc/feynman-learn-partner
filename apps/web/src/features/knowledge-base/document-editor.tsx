import { Spinner } from '@/components/ui/feedback'
import { CalendarDays, Clock3, Download, Pencil, Star } from 'lucide-react'
import { useState } from 'react'
import { DocumentToolbar, type DocumentNavigation } from './document-toolbar'
import { useDocumentOutline } from './document-outline'
import './document.css'

import { AsyncMarkdownEditor } from '@/components/markdown/async-markdown-editor'
import {
  type MarkdownEditorHandle,
  type MarkdownHeading,
} from '@/components/markdown/markdown-editor'
import type { KnowledgeDocumentDetail } from '@/lib/http/rpc-types'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'

export type DocumentEditorProps = {
  navigation: DocumentNavigation
  metadataPending: boolean
  onToggleFavorite: () => void
  onRename: (name: string) => Promise<boolean> | void
  document: KnowledgeDocumentDetail
  draft: string
  isEditing: boolean
  dirty: boolean
  saving: boolean
  error: string | null
  confirmOpen: boolean
  onExport: () => void
  onEdit: () => void
  onChange: (markdown: string) => void
  onCopyDraft: () => Promise<void>
  onUpdate: () => void
  onBack: () => void
  onContinueEditing: () => void
  onDiscard: () => void
  editorReady: boolean
  onReadyChange: (ready: boolean) => void
  editorRef: React.Ref<MarkdownEditorHandle>
  editorSession: number
  cancelling: boolean
  onCancel: () => void
  onConfirmSave: () => void
}

function CopyDraft({ copy }: { copy: () => Promise<void> }) {
  const [feedback, setFeedback] = useState('')
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 text-foreground">
      <span>修改仍保留在当前编辑器中。请重新保存或复制备份。</span>
      <button
        type="button"
        className="font-medium text-primary underline underline-offset-2"
        onClick={async () => {
          try {
            await copy()
            setFeedback('已复制')
          } catch {
            setFeedback('请手动选择并复制正文')
          }
        }}
      >
        复制内容
      </button>
      <span role="status">{feedback}</span>
    </div>
  )
}
function estimateMinutes(content: string) {
  const count = content.replace(/\s/g, '').length
  return count ? Math.ceil(count / 400) : null
}

function DocumentIntro({
  document,
  editing,
}: {
  document: KnowledgeDocumentDetail
  editing: boolean
}) {
  const date = new Date(document.updatedAt)
  const minutes = estimateMinutes(document.content)
  return (
    <div
      className={
        'mb-2.5 border-b pt-8 pb-5 @max-[601px]:pt-7 ' +
        (editing ? 'border-primary' : '')
      }
    >
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-meta text-muted-foreground">
        {Number.isFinite(date.getTime()) && (
          <time
            dateTime={document.updatedAt}
            className="inline-flex items-center gap-1.5"
          >
            <CalendarDays className="size-3.5" aria-hidden="true" />
            更新于 {date.toLocaleDateString('zh-CN', { dateStyle: 'long' })}
          </time>
        )}
        {minutes && (
          <span className="inline-flex items-center gap-1.5">
            <Clock3 className="size-3.5" aria-hidden="true" />约 {minutes}{' '}
            分钟读完
          </span>
        )}
      </div>
    </div>
  )
}

export function DocumentEditor({
  navigation,
  metadataPending,
  onToggleFavorite,
  onRename,
  document,
  draft,
  isEditing,
  dirty,
  saving,
  error,
  confirmOpen,
  onExport,
  onEdit,
  onChange,
  onCopyDraft,
  onUpdate,
  onBack,
  onContinueEditing,
  onDiscard,
  editorReady,
  onReadyChange,
  editorRef,
  editorSession,
  cancelling,
  onCancel,
  onConfirmSave,
}: DocumentEditorProps) {
  const [headings, setHeadings] = useState<MarkdownHeading[]>([])
  const { viewport, article, sidebar, toggle, progress, expanded } =
    useDocumentOutline(headings)
  const favoriteLabel = document.favorite ? '取消收藏' : '收藏文档'
  return (
    <section
      className="flex h-full min-h-0 min-w-0 flex-col"
      aria-label="知识库文档编辑器"
    >
      <DocumentToolbar
        title={document.title}
        onRename={onRename}
        renameDisabled={metadataPending || saving}
        navigation={navigation}
        onBack={onBack}
        disabled={saving}
      >
        {!isEditing && (
          <button
            type="button"
            aria-pressed={document.favorite}
            aria-label={favoriteLabel}
            title={favoriteLabel}
            disabled={metadataPending}
            onClick={onToggleFavorite}
            className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted aria-pressed:text-amber-500 disabled:opacity-50"
          >
            {metadataPending ? (
              <Spinner />
            ) : (
              <Star
                className="size-4"
                fill={document.favorite ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
            )}
          </button>
        )}
        {toggle}
        {progress}
        {isEditing ? (
          <>
            <span
              role="status"
              className="text-meta text-muted-foreground @max-[600px]:sr-only"
            >
              {saving ? '保存中' : dirty ? '未保存' : '编辑中'}
            </span>
            <button
              type="button"
              className="rounded-lg px-3 h-8 text-meta hover:bg-muted disabled:opacity-50"
              disabled={saving}
              onClick={onCancel}
            >
              取消
            </button>
          </>
        ) : (
          <button
            type="button"
            aria-label="导出为 Markdown"
            title="导出为 Markdown"
            disabled={metadataPending}
            onClick={onExport}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-meta text-muted-foreground hover:bg-muted @max-[601px]:px-2"
          >
            <Download className="size-4" aria-hidden="true" />
            <span className="@max-[601px]:hidden">导出</span>
          </button>
        )}
        <button
          type="button"
          className="bg-primary hover:bg-primary-hover text-primary-foreground inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-meta font-medium disabled:opacity-50"
          disabled={
            metadataPending || (isEditing && (!editorReady || !dirty || saving))
          }
          aria-busy={saving || undefined}
          onClick={isEditing ? onUpdate : onEdit}
        >
          {!isEditing && <Pencil className="size-3.5" aria-hidden="true" />}
          {saving ? <Spinner /> : null}
          {isEditing ? '保存' : '编辑'}
        </button>
      </DocumentToolbar>
      {error && !confirmOpen ? (
        <div
          role="alert"
          className="bg-destructive/10 text-destructive m-3 rounded-md border p-3 text-meta"
        >
          {error}
          {isEditing && dirty && <CopyDraft copy={onCopyDraft} />}
        </div>
      ) : null}
      <div
        ref={viewport}
        className="relative min-h-0 flex-1 overflow-y-auto [&_[data-slot=loading-spinner]]:absolute [&_[data-slot=loading-spinner]]:inset-0 [&_[data-slot=loading-spinner]]:pointer-events-none"
      >
        <div className="document-layout" data-pinned={expanded || undefined}>
          <article ref={article} className="min-w-0 [--editor-gutter:0px]">
            <DocumentIntro document={document} editing={isEditing} />
            <AsyncMarkdownEditor
              onReadyChange={onReadyChange}
              onHeadingsChange={setHeadings}
              decorateReading
              density="comfortable"
              ref={editorRef}
              key={editorSession}
              defaultValue={draft}
              onChange={onChange}
              readOnly={!isEditing || saving}
              scrollable={false}
              flushOnBlur
              minimal
            />
          </article>
          {sidebar}
        </div>
      </div>
      <ConfirmDialog
        destructive
        open={confirmOpen}
        title="有未保存的更改"
        description={
          cancelling
            ? '退出编辑前要保存这些更改吗？'
            : '返回前要保存这些更改吗？'
        }
        cancelLabel="继续编辑"
        secondaryAction={{
          label: cancelling ? '保存更改' : '保存并返回',
          disabled: !editorReady,
          onClick: onConfirmSave,
        }}
        busy={saving}
        error={error}
        confirmLabel="放弃更改"
        onConfirm={onDiscard}
        onCancel={onContinueEditing}
      />
    </section>
  )
}

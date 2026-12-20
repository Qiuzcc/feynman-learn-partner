import { ArrowLeft } from 'lucide-react'

import { MarkdownEditor } from '@/components/markdown/markdown-editor'
import type { KnowledgeDocumentDetail } from '@feynman-learn-partner/contracts'
import { ConfirmDialog } from './confirm-dialog'

export type DocumentEditorProps = {
  document: KnowledgeDocumentDetail
  draft: string
  isEditing: boolean
  dirty: boolean
  saving: boolean
  error: string | null
  confirmOpen: boolean
  onEdit: () => void
  onChange: (markdown: string) => void
  onUpdate: () => void
  onBack: () => void
  onContinueEditing: () => void
  onDiscard: () => void
  onSaveAndReturn: () => void
}

export function DocumentEditor({
  document,
  draft,
  isEditing,
  dirty,
  saving,
  error,
  confirmOpen,
  onEdit,
  onChange,
  onUpdate,
  onBack,
  onContinueEditing,
  onDiscard,
  onSaveAndReturn,
}: DocumentEditorProps) {
  return (
    <section
      className="flex h-full min-w-0 flex-col"
      aria-label="知识库文档编辑器"
    >
      <div className="flex items-center justify-between border-b p-2">
        <button
          type="button"
          aria-label="返回"
          disabled={saving}
          className="hover:bg-muted inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-meta disabled:opacity-50"
          onClick={onBack}
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          返回
        </button>
        <button
          type="button"
          className="bg-primary text-primary-foreground rounded-md px-3 py-1.5 text-body disabled:opacity-50"
          disabled={isEditing && (!dirty || saving)}
          aria-busy={saving || undefined}
          onClick={isEditing ? onUpdate : onEdit}
        >
          {isEditing ? '更新' : '编辑'}
        </button>
      </div>
      {error && !confirmOpen ? (
        <div
          role="alert"
          className="bg-destructive/10 text-destructive m-3 rounded-md border p-3 text-meta"
        >
          {error}
        </div>
      ) : null}
      <div className="@container min-h-0 flex-1 overflow-y-auto">
        <div className="markdown-reading-column mx-auto min-h-full [--editor-gutter:1.5rem]">
          <MarkdownEditor
            density="comfortable"
            key={document.id}
            defaultValue={draft}
            onChange={onChange}
            readOnly={!isEditing || saving}
            scrollable={false}
            flushOnBlur
            minimal
          />
        </div>
      </div>
      <ConfirmDialog
        open={confirmOpen}
        title="有未保存的更改"
        description="返回前要保存这些更改吗？"
        cancelLabel="继续编辑"
        secondaryLabel="保存并返回"
        disabled={saving}
        busy={saving}
        error={error}
        onSecondary={onSaveAndReturn}
        confirmLabel="放弃更改"
        onConfirm={onDiscard}
        onCancel={onContinueEditing}
      />
    </section>
  )
}

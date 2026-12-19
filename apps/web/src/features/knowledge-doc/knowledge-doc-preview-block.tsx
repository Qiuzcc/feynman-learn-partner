import { useState } from 'react'

import { documentPreview } from '@/features/knowledge-doc/knowledge-doc-preview'

import { cn } from '@/lib/utils'

export function DocumentPreviewBlock({ content }: { content: string }) {
  const preview = documentPreview(content)
  const [expanded, setExpanded] = useState(false)
  const canExpand = preview.excerpt.length > 80

  return (
    <div className="mt-2.5">
      <div className="bg-muted/40 rounded-lg border px-3 py-2 wrap-anywhere">
        <div className="text-muted-foreground mb-1.5 text-meta font-medium">
          交付预览 · 正文
        </div>
        <p className="text-body font-medium">{preview.title}</p>
        <p
          className={cn(
            'mt-0.5 text-body',
            canExpand && !expanded && 'line-clamp-2',
          )}
        >
          {preview.excerpt}
        </p>
      </div>
      {canExpand ? (
        <button
          type="button"
          className="text-primary hover:text-primary-hover mt-1.5 text-meta hover:underline underline-offset-2"
          onClick={() => setExpanded(value => !value)}
        >
          {expanded ? '收起预览' : '展开预览'}
        </button>
      ) : null}
    </div>
  )
}

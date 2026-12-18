import { useState } from 'react'

import {
  documentPreview,
  outlineSections,
} from '@/features/knowledge-doc/knowledge-doc-preview'

import { cn } from '@/lib/utils'

export function OutlinePreview({ content }: { content: string }) {
  const sections = outlineSections(content)
  const [expanded, setExpanded] = useState(false)
  const canExpand = sections.length > 3
  const shown = expanded ? sections : sections.slice(0, 3)

  return (
    <div className="mt-2.5">
      <div
        className={cn(
          'bg-muted/40 relative rounded-lg border px-3 py-2',
          canExpand && !expanded && 'max-h-24 overflow-hidden',
        )}
      >
        <div className="text-muted-foreground mb-1.5 text-caption tracking-wide">
          交付预览 · 大纲
        </div>
        <ol className="list-decimal pl-4 text-meta leading-relaxed">
          {shown.map(section => (
            <li key={section}>{section}</li>
          ))}
        </ol>
        {canExpand && !expanded ? (
          <div
            aria-hidden
            className="from-background/90 pointer-events-none absolute inset-x-px bottom-px h-7 rounded-b-lg bg-gradient-to-b to-transparent"
          />
        ) : null}
      </div>
      {canExpand ? (
        <button
          type="button"
          className="text-muted-foreground hover:text-foreground mt-1.5 text-meta underline underline-offset-2"
          onClick={() => setExpanded(value => !value)}
        >
          {expanded ? '收起预览' : '展开预览'}
        </button>
      ) : null}
    </div>
  )
}

export function DocumentPreviewBlock({ content }: { content: string }) {
  const preview = documentPreview(content)
  const [expanded, setExpanded] = useState(false)
  const canExpand = preview.excerpt.length > 80

  return (
    <div className="mt-2.5">
      <div
        className={cn(
          'bg-muted/40 relative rounded-lg border px-3 py-2',
          canExpand && !expanded && 'max-h-24 overflow-hidden',
        )}
      >
        <div className="text-muted-foreground mb-1.5 text-caption tracking-wide">
          交付预览 · 正文
        </div>
        <p className="text-body font-medium">{preview.title}</p>
        <p
          className={cn(
            'text-muted-foreground mt-0.5 text-meta leading-relaxed',
            !expanded && 'line-clamp-2',
          )}
        >
          {preview.excerpt}
        </p>
        {canExpand && !expanded ? (
          <div
            aria-hidden
            className="from-background/90 pointer-events-none absolute inset-x-px bottom-px h-7 rounded-b-lg bg-gradient-to-b to-transparent"
          />
        ) : null}
      </div>
      {canExpand ? (
        <button
          type="button"
          className="text-muted-foreground hover:text-foreground mt-1.5 text-meta underline underline-offset-2"
          onClick={() => setExpanded(value => !value)}
        >
          {expanded ? '收起预览' : '展开预览'}
        </button>
      ) : null}
    </div>
  )
}

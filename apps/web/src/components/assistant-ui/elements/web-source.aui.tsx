import { ArrowUpRight, Globe } from 'lucide-react'
import { useState } from 'react'

export type WebSource = {
  url: string
  host: string
  title: string
  icon?: string
}

function SiteIcon({ source }: { source: WebSource }) {
  const [failed, setFailed] = useState<string>()
  return source.icon && source.icon !== failed ? (
    <img
      className="size-4 shrink-0 rounded-full object-contain"
      src={source.icon}
      alt=""
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setFailed(source.icon)}
    />
  ) : (
    <Globe aria-hidden className="size-4 shrink-0 text-muted-foreground" />
  )
}

export function WebSourceLink({ source }: { source: WebSource }) {
  return (
    <a
      href={source.url}
      target="_blank"
      rel="noopener noreferrer"
      title={source.title}
      className="flex min-w-0 w-fit max-w-full items-center gap-2 rounded-md py-1 text-muted-foreground hover:text-primary focus-visible:text-primary focus-visible:ring-2"
    >
      <SiteIcon source={source} />
      <span className="truncate">{source.title}</span>
      {source.host !== source.title && (
        <span className="hidden max-w-48 truncate text-meta text-muted-foreground/95 sm:inline">
          {source.host}
        </span>
      )}
      <ArrowUpRight
        aria-hidden
        className="size-3.5 shrink-0 text-muted-foreground"
      />
    </a>
  )
}
export function SourceIcons({ sources }: { sources: readonly WebSource[] }) {
  if (!sources.length) return null
  return (
    <span aria-hidden className="hidden shrink-0 -space-x-1 sm:flex">
      {sources.map(s => (
        <span className="rounded-full bg-background p-0.5" key={s.host}>
          <SiteIcon source={s} />
        </span>
      ))}
    </span>
  )
}

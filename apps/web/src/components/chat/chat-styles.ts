export const chatStyles = {
  root: 'aui-root aui-thread-root bg-background @container relative flex h-full flex-col',
  viewport:
    'relative flex flex-1 flex-col overflow-x-auto overflow-y-auto scroll-smooth',
  content: 'mx-auto flex w-full flex-1 flex-col px-4 pt-4',
  footer:
    'aui-thread-viewport-footer bg-background flex shrink-0 flex-col gap-4 overflow-visible pb-4 md:pb-6',
  shell:
    'border-foreground/10 hover:border-foreground/20 hover:shadow-sm focus-within:border-foreground/25 data-[dragging=true]:border-ring flex w-full cursor-text flex-col gap-2 rounded-(--composer-radius) border bg-(--composer-bg) p-(--composer-padding) transition-[border-color,box-shadow] data-[dragging=true]:border-dashed data-[dragging=true]:bg-[color-mix(in_oklab,var(--color-accent)_50%,var(--color-background))]',
  input:
    'aui-composer-input caret-primary placeholder:text-muted-foreground/60 max-h-48 min-h-10 w-full resize-none bg-transparent px-2.5 py-1 text-body leading-6 outline-none',
  actions:
    'aui-composer-action-wrapper relative flex items-center justify-between',
  start: 'aui-composer-action-start flex items-center gap-1.5 min-w-0',
  end: 'flex items-center gap-1.5',
  send: 'aui-composer-send hover:bg-primary-hover size-7 rounded-full',
  attachment:
    'aui-composer-add-attachment text-muted-foreground hover:text-foreground hover:bg-muted-foreground/15 dark:border-muted-foreground/15 dark:hover:bg-muted-foreground/30 size-7 rounded-full active:scale-[0.96] motion-reduce:transition-none',
  model:
    'text-muted-foreground hover:bg-muted hover:text-foreground data-[popup-open]:bg-primary-soft data-[popup-open]:text-primary inline-flex h-7 max-w-56 items-center gap-1 rounded-lg px-2 text-meta min-w-0',
} as const

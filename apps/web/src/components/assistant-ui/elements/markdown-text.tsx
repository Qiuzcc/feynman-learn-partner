import 'katex/dist/katex.min.css'

import {
  StreamdownTextPrimitive,
  type StreamdownTextComponents,
} from '@assistant-ui/react-streamdown'
import { cjk } from '@streamdown/cjk'
import { code } from '@streamdown/code'
import { math } from '@streamdown/math'
import { memo, createContext, useContext, type ComponentProps } from 'react'
import {
  Block,
  defaultComponents as native,
  parseMarkdownIntoBlocks,
  StreamdownContext,
  useIsCodeFenceIncomplete,
  type BlockProps,
} from 'streamdown'
import { ThreadComponentsContext } from './thread-components-context'
import { DiagramScrollContext } from './diagram-scroll'
import { cn } from '@/lib/utils'

const streamdownPlugins = { code, math, cjk }
const BlockSource = createContext('')
function MarkdownBlock(props: BlockProps) {
  return (
    <BlockSource.Provider value={props.content}>
      <Block {...props} />
    </BlockSource.Provider>
  )
}

function DiagramCode({
  source,
  start,
  end,
}: {
  source: string
  start?: number
  end?: number
}) {
  const { Mermaid } = useContext(ThreadComponentsContext)
  const diagramScroll = useContext(DiagramScrollContext)
  const { isAnimating } = useContext(StreamdownContext)
  const incomplete = useIsCodeFenceIncomplete()
  const raw = useContext(BlockSource).slice(start, end).trimEnd()
  const lines = raw.split('\n')
  const opening = lines[0].trimStart().match(/^(```+|~~~+)/)?.[0]
  const closing =
    lines
      .at(-1)
      ?.replace(/^(?:\s*>)+/, '')
      .trim() ?? ''
  const closed =
    !!opening &&
    lines.length > 1 &&
    closing.length >= opening.length &&
    [...closing].every(c => c === opening[0])
  if (!closed && !isAnimating)
    return (
      <div>
        <span>图表源码未闭合</span>
        <pre className="overflow-auto">{source}</pre>
      </div>
    )
  return Mermaid ? (
    <Mermaid
      source={source}
      complete={closed && !incomplete}
      {...diagramScroll}
    />
  ) : null
}

function Code(props: ComponentProps<typeof native.code>) {
  const { Mermaid } = useContext(ThreadComponentsContext)
  if (
    Mermaid &&
    'data-block' in props &&
    /(^|\s)language-mermaid(\s|$)/i.test(props.className ?? '') &&
    typeof props.children === 'string'
  ) {
    const position = props.node?.position
    return (
      <DiagramCode
        source={props.children.replace(/\n$/, '')}
        start={position?.start.offset}
        end={position?.end.offset}
      />
    )
  }
  return <native.code {...props} />
}

const MarkdownTextImpl = () => {
  return (
    <StreamdownTextPrimitive
      BlockComponent={MarkdownBlock}
      parseMarkdownIntoBlocksFn={parseMarkdownIntoBlocks}
      className="aui-md"
      components={defaultComponents}
      defer
      mode="streaming"
      plugins={streamdownPlugins}
      shikiTheme={['github-light', 'github-dark']}
    />
  )
}

export const MarkdownText = memo(MarkdownTextImpl)

const defaultComponents: StreamdownTextComponents = {
  code: Code,
  h1: ({ className, ...props }) => (
    <h1
      className={cn(
        'aui-md-h1 mt-5 mb-2 scroll-m-20 text-xl font-semibold first:mt-0 last:mb-0',
        className,
      )}
      {...props}
    />
  ),
  h2: ({ className, ...props }) => (
    <h2
      className={cn(
        'aui-md-h2 mt-5 mb-2 scroll-m-20 text-lg font-semibold first:mt-0 last:mb-0',
        className,
      )}
      {...props}
    />
  ),
  h3: ({ className, ...props }) => (
    <h3
      className={cn(
        'aui-md-h3 mt-4 mb-1.5 scroll-m-20 text-base font-semibold first:mt-0 last:mb-0',
        className,
      )}
      {...props}
    />
  ),
  h4: ({ className, ...props }) => (
    <h4
      className={cn(
        'aui-md-h4 mt-3.5 mb-1 scroll-m-20 text-base font-medium first:mt-0 last:mb-0',
        className,
      )}
      {...props}
    />
  ),
  h5: ({ className, ...props }) => (
    <h5
      className={cn(
        'aui-md-h5 mt-3 mb-1 text-sm font-semibold first:mt-0 last:mb-0',
        className,
      )}
      {...props}
    />
  ),
  h6: ({ className, ...props }) => (
    <h6
      className={cn(
        'aui-md-h6 mt-3 mb-1 text-sm font-medium first:mt-0 last:mb-0',
        className,
      )}
      {...props}
    />
  ),
  p: ({ className, ...props }) => (
    <p
      className={cn(
        'aui-md-p my-3 leading-relaxed first:mt-0 last:mb-0',
        className,
      )}
      {...props}
    />
  ),
  a: ({ className, ...props }) => (
    <a
      className={cn(
        'aui-md-a text-primary hover:text-primary/80 underline underline-offset-2',
        className,
      )}
      {...props}
    />
  ),
  blockquote: ({ className, ...props }) => (
    <blockquote
      className={cn(
        'aui-md-blockquote border-muted-foreground/30 text-muted-foreground my-3 border-s-2 ps-4',
        className,
      )}
      {...props}
    />
  ),
  ul: ({ className, ...props }) => (
    <ul
      className={cn(
        'aui-md-ul marker:text-muted-foreground my-3 ms-5 list-disc [&>li]:mt-1',
        className,
      )}
      {...props}
    />
  ),
  ol: ({ className, ...props }) => (
    <ol
      className={cn(
        'aui-md-ol marker:text-muted-foreground my-3 ms-5 list-decimal [&>li]:mt-1',
        className,
      )}
      {...props}
    />
  ),
  hr: ({ className, ...props }) => (
    <hr
      className={cn('aui-md-hr border-muted-foreground/20 my-3', className)}
      {...props}
    />
  ),
  table: ({ className, ...props }) => (
    <div className="aui-md-table-wrapper my-3 overflow-x-auto">
      <table
        className={cn(
          'aui-md-table w-full border-separate border-spacing-0',
          className,
        )}
        {...props}
      />
    </div>
  ),
  th: ({ className, ...props }) => (
    <th
      className={cn(
        'aui-md-th bg-muted px-3 py-1.5 text-start font-medium first:rounded-ss-lg last:rounded-se-lg [[align=center]]:text-center [[align=right]]:text-right',
        className,
      )}
      {...props}
    />
  ),
  td: ({ className, ...props }) => (
    <td
      className={cn(
        'aui-md-td border-muted-foreground/20 border-s border-b px-3 py-1.5 text-start last:border-e [[align=center]]:text-center [[align=right]]:text-right',
        className,
      )}
      {...props}
    />
  ),
  tr: ({ className, ...props }) => (
    <tr
      className={cn(
        'aui-md-tr m-0 border-b p-0 first:border-t [&:last-child>td:first-child]:rounded-es-lg [&:last-child>td:last-child]:rounded-ee-lg',
        className,
      )}
      {...props}
    />
  ),
  li: ({ className, ...props }) => (
    <li className={cn('aui-md-li leading-relaxed', className)} {...props} />
  ),
  strong: ({ className, ...props }) => (
    <strong
      className={cn('aui-md-strong font-semibold', className)}
      {...props}
    />
  ),
  sup: ({ className, ...props }) => (
    <sup
      className={cn('aui-md-sup [&>a]:text-xs [&>a]:no-underline', className)}
      {...props}
    />
  ),
}

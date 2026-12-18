import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function ScrollViewport({
  className,
  onScroll,
  ...props
}: ComponentProps<'div'>) {
  const [scrolling, setScrolling] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(timer.current), [])

  return (
    <div
      {...props}
      className={cn('auto-hide-scrollbar overflow-y-auto', className)}
      data-scrolling={scrolling}
      onScroll={event => {
        setScrolling(true)
        clearTimeout(timer.current)
        timer.current = setTimeout(() => setScrolling(false), 500)
        onScroll?.(event)
      }}
    />
  )
}

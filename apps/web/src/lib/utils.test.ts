import { describe, expect, it } from 'vitest'

import { cn } from './utils'

describe('semantic typography class merging', () => {
  it.each(['title', 'body', 'meta', 'caption'] as const)(
    'keeps text-%s alongside text color classes in both orders',
    size => {
      const fontSize = `text-${size}`

      expect(cn(fontSize, 'text-primary-foreground')).toBe(
        `${fontSize} text-primary-foreground`,
      )
      expect(cn('text-primary-foreground', fontSize)).toBe(
        `text-primary-foreground ${fontSize}`,
      )
    },
  )
})

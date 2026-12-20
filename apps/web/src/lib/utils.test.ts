import { expect, it } from 'vitest'
import { cn } from './utils'

it.each(['hero', 'page', 'stat'])(
  'merges %s as a font size independently of text color and breakpoints',
  role => {
    const size = 'text-' + role
    expect(cn('text-title text-primary', size)).toBe('text-primary ' + size)
    expect(cn(size, 'text-body')).toBe('text-body')
    expect(cn(size, 'sm:text-stat')).toBe(size + ' sm:text-stat')
    expect(cn(size, 'text-meta/6')).toBe('text-meta/6')
  },
)

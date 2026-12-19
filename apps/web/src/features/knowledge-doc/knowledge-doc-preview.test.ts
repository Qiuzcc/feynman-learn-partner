import { describe, expect, it } from 'vitest'

import {
  countCharacters,
  documentTitle,
  formatCount,
} from './knowledge-doc-preview'

describe('knowledge doc metadata', () => {
  it('prefers the first heading and falls back to the first nonempty line', () => {
    expect(documentTitle('引言\n# 题目\n第一行')).toBe('题目')
    expect(documentTitle('\n正文没有标题\n第二行')).toBe('正文没有标题')
    expect(documentTitle('')).toBeUndefined()
  })

  it('counts visible characters without markdown markers', () => {
    expect(countCharacters('# 题目\n正文 内容')).toBe(6)
    expect(countCharacters('')).toBe(0)
  })

  it('formats counts for the Chinese locale', () => {
    expect(formatCount(1240)).toBe('1,240')
  })
})

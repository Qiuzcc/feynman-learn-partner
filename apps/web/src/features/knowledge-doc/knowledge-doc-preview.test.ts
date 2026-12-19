import { describe, expect, it } from 'vitest'

import {
  countCharacters,
  documentPreview,
  formatCount,
} from './knowledge-doc-preview'

describe('knowledge doc preview', () => {
  it('builds a document preview', () => {
    expect(documentPreview('# 题目\n第一行\n\n第二行')).toEqual({
      title: '题目',
      excerpt: '第一行 第二行',
    })
    expect(documentPreview('正文没有标题')).toEqual({
      title: '正文没有标题',
      excerpt: '',
    })
  })

  it('counts visible characters without markdown markers', () => {
    expect(countCharacters('# 题目\n正文 内容')).toBe(6)
    expect(countCharacters('')).toBe(0)
  })

  it('formats counts for the Chinese locale', () => {
    expect(formatCount(1240)).toBe('1,240')
  })
})

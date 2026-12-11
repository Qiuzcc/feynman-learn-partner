import { describe, expect, it } from 'vitest'

import {
  countCharacters,
  documentPreview,
  formatCount,
  outlineSections,
} from './knowledge-doc-preview'

describe('knowledge doc preview', () => {
  it('lists sections after the first H1', () => {
    expect(outlineSections('# 标题\n## A\n### B\n- 列表')).toEqual(['A', 'B'])
    expect(outlineSections('## 无一级标题\n### B')).toEqual(['无一级标题', 'B'])
    expect(outlineSections('')).toEqual([])
  })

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

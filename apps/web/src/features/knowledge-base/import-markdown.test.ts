import { describe, expect, it } from 'vitest'
import { readMarkdown } from './import-markdown'

describe('readMarkdown', () => {
  it('保留 UTF-8 正文，以 Unicode 码点计数，接受带 BOM 的文件', async () => {
    const content = '# 网络\r\n' + '😀'.repeat(199994)
    const file = new File(['\uFEFF', content], '笔记.MARKDOWN')
    expect(await readMarkdown(file)).toEqual({
      fileName: '笔记.MARKDOWN',
      content,
    })
  })

  it.each([
    ['笔记.docx', '正文'],
    ['笔记.md', ' \t\n'],
    ['笔记.md', new Uint8Array([0xc3, 0x28])],
    ['笔记.md', '正文\u0000'],
    ['笔记.md', '字'.repeat(200001)],
  ] as const)('拒绝非法文件 %s（%#）', async (name, body) => {
    await expect(readMarkdown(new File([body], name))).rejects.toThrow()
  })
})

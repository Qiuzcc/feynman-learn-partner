import { it, expect } from 'vitest'
import { reportMarkdown } from './report-markdown'
it('导出指定轮次以及当轮转写，不带内部标识', () => {
  const text = reportMarkdown('讲解', {
    id: 'private',
    sessionId: 'private',
    documentId: 'private',
    contentVersion: 'private',
    transcriptVersion: 2,
    round: 2,
    createdAt: '',
    summary: '简洁',
    changes: '有改进',
    followUpQuestions: ['为什么？'],
    knowledgePoints: [
      { id: 'private', name: '散射', status: 'partial', reason: '缺少例子' },
    ],
    mastered: 0,
    total: 1,
    transcript: ['第一句', '尾句'],
  })
  for (const word of [
    '讲解',
    '第 2 轮',
    '0 / 1',
    '简洁',
    '有改进',
    '为什么？',
    '散射',
    '理解不充分',
    '缺少例子',
    '尾句',
  ])
    expect(text).toContain(word)
  expect(text).not.toContain('private')
})

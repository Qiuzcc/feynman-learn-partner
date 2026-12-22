import type { Report } from '@feynman-learn-partner/contracts'

const labels = {
  mastered: '已掌握',
  partial: '理解不充分',
  misunderstood: '存在误解',
  unverified: '尚未验证',
}
export function reportMarkdown(
  title: string,
  report: Report & { transcript?: string[] },
) {
  return (
    [
      '# ' + title + ' · 第 ' + report.round + ' 轮复述报告',
      '已掌握 ' + report.mastered + ' / ' + report.total + ' 项',
      '## 讲解反馈',
      report.summary,
      ...(report.changes ? ['## 本轮变化', report.changes] : []),
      '## 下一道追问',
      report.followUpQuestions.map(q => '- ' + q).join('\n') ||
        '这轮没有新的追问。',
      '## 本轮知识点',
      ...report.knowledgePoints.map(
        p => '### ' + p.name + ' · ' + labels[p.status] + '\n\n' + p.reason,
      ),
      ...(report.transcript?.length
        ? ['## 本轮转写', ...report.transcript]
        : []),
    ].join('\n\n') + '\n'
  )
}

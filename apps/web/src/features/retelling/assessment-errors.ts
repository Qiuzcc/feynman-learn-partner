import { ConversationApiError } from '@/lib/http/request'

export type ReviewFailure =
  'tooLong' | 'model' | 'busy' | 'unconfirmed' | 'conflict' | 'retry'

export function reviewFailure(error: unknown): ReviewFailure {
  if (error instanceof ConversationApiError) {
    if (error.status === 413) return 'tooLong'
    if (error.status === 409) {
      if (error.code === 'assessment_busy') return 'busy'
      if (error.code === 'model_not_configured') return 'model'
      if (error.code === 'empty_transcript') return 'unconfirmed'
      return 'conflict'
    }
  }
  return 'retry'
}

export const failureMessages = {
  tooLong:
    '原文和转写等内容超出模型的上下文容量。请先在设置中选择上下文更大的默认模型，再提交评估。',
  model: '请先在设置中配置可用的默认模型，再提交评估。',
  busy: '本轮正在评估，请稍后重新加载查看结果。',
  unconfirmed: '有文字尚未确认，请返回复述，补讲未保存的部分。',
  conflict: '复述内容已变化或仍在录音，请重新加载后再操作。',
  retry: '请检查网络和默认模型设置后重试。',
}

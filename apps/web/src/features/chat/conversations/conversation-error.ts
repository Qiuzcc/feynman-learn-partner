import { ConversationApiError } from '@/lib/http/request'

export function errorMessage(error: unknown): string {
  if (
    error instanceof ConversationApiError &&
    error.code === 'OM_REBUILD_FAILED'
  )
    return '暂时无法处理会话记录，请稍后重试。'
  return error instanceof Error ? error.message : String(error)
}

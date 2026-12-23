import { ConversationApiError } from './http/request'
export function documentLimitMessage(cause: unknown) {
  if (!(cause instanceof ConversationApiError)) return
  if (cause.code === 'guest_library_full')
    return '游客知识库最多保存 5 篇文档，请删除不需要的文档后再试。'
  if (cause.code === 'guest_document_too_long')
    return '游客文档最多 2 万个字符，请缩短后再试。'
}

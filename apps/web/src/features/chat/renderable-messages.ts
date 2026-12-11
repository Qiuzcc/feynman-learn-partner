import type { UIMessage } from 'ai'

function persistedErrorText(part: unknown): string | null {
  if (
    typeof part !== 'object' ||
    part === null ||
    !('type' in part) ||
    part.type !== 'error' ||
    !('error' in part) ||
    typeof part.error !== 'object' ||
    part.error === null ||
    !('message' in part.error) ||
    typeof part.error.message !== 'string'
  ) {
    return null
  }
  return `Error: ${part.error.message}`
}

export function renderableMessages(messages: UIMessage[]): UIMessage[] {
  return messages.map(message => {
    if (!message.parts.some(part => persistedErrorText(part))) return message
    return {
      ...message,
      parts: message.parts.map(part => {
        const errorText = persistedErrorText(part)
        return errorText === null
          ? part
          : ({ type: 'text', text: errorText } as UIMessage['parts'][number])
      }),
    }
  })
}

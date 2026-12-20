export const CONVERSATION_TITLE_PREVIEW_LENGTH = 30

export function getConversationTitlePreview(text: string): string {
  const normalized = text.trim().replace(/\s+/g, ' ')
  return Array.from(normalized)
    .slice(0, CONVERSATION_TITLE_PREVIEW_LENGTH)
    .join('')
}

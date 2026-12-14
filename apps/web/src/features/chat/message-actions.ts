export function isLatestMessageOfRole(
  messages: readonly { role: string }[],
  index: number,
  role: 'user' | 'assistant',
): boolean {
  if (index < 0 || index >= messages.length) return false
  if (messages[index]?.role !== role) return false
  return messages.findLastIndex(message => message.role === role) === index
}

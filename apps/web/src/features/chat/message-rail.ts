export type MessageRailMessage = {
  id: string
  role: string
}

export type MessageRailTurn = {
  id: string
  messageIndex: number
  messageIds: string[]
}

export type MessageRailBar = {
  id: string
  turnIndex: number
  messageIndex: number
  turnCount: number
}

export type MessageMinimapController = {
  jumpToMessageIndex: (index: number) => void
  getFirstVisibleMessageIndex: () => number | null
}

export const MESSAGE_RAIL_GAP = 8
export const MESSAGE_RAIL_MAX_BARS = 48

export function projectMessageTurns(
  messages: readonly MessageRailMessage[],
): MessageRailTurn[] {
  const turns: MessageRailTurn[] = []

  messages.forEach((message, messageIndex) => {
    if (message.role !== 'user' && message.role !== 'assistant') return

    const current = turns.at(-1)
    if (message.role === 'assistant' && current) {
      current.messageIds.push(message.id)
      return
    }

    turns.push({
      id: message.id,
      messageIndex,
      messageIds: [message.id],
    })
  })

  return turns
}

export function aggregateMessageTurns(
  turns: readonly MessageRailTurn[],
  maxBars: number,
): MessageRailBar[] {
  if (turns.length === 0) return []

  const cap = Math.max(1, Math.floor(maxBars))
  const step = Math.max(1, Math.ceil(turns.length / cap))
  const bars: MessageRailBar[] = []

  for (let turnIndex = 0; turnIndex < turns.length; turnIndex += step) {
    const turn = turns[turnIndex]!
    bars.push({
      id: turn.id,
      turnIndex,
      messageIndex: turn.messageIndex,
      turnCount: Math.min(step, turns.length - turnIndex),
    })
  }

  return bars
}

export function getMessageRailMaxBars(railHeight: number): number {
  return Math.max(
    1,
    Math.min(
      MESSAGE_RAIL_MAX_BARS,
      Math.floor((railHeight - 3) / MESSAGE_RAIL_GAP) + 1,
    ),
  )
}

export function shouldShowMessageMinimap(
  messageCount: number,
  scrollHeight: number,
  clientHeight: number,
): boolean {
  return messageCount >= 2 && scrollHeight >= clientHeight + 1
}

export function summarizeMessageParts(
  parts: readonly { type: string; text?: string }[],
  maxLength: number,
): string {
  const text = parts
    .filter(part => part.type === 'text')
    .map(part => part.text ?? '')
    .join('')
    .trim()
    .replace(/\s+/g, ' ')

  return Array.from(text).slice(0, Math.max(0, maxLength)).join('')
}

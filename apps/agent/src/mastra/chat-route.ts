import { chatRoute } from '@mastra/ai-sdk'

export function createChatRoute() {
  return chatRoute({
    path: '/chat/:agentId',
    version: 'v7',
  })
}

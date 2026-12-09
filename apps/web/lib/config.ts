export const MASTRA_URL =
  process.env.NEXT_PUBLIC_MASTRA_URL ?? 'http://localhost:4111'

export const CHAT_ENDPOINT = `${MASTRA_URL.replace(/\/$/, '')}/chat/personalAssistant`

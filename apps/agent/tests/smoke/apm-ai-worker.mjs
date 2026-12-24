// Imported only after the worker has initialized its optional APM adapter.
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { Agent } from '@mastra/core/agent'
import { Mastra } from '@mastra/core/mastra'
import { generateText } from 'ai'

export async function mountAiRoutes(app, aiOrigin) {
  const provider = createOpenAICompatible({
    name: 'fixture',
    baseURL: aiOrigin + '/v1',
    apiKey: 'PRIVATE_TEST_SENTINEL_KEY',
    queryParams: { key: 'PRIVATE_TEST_SENTINEL_URL' },
  })
  const model = provider.chatModel('unit-test')
  const agent = new Agent({
    id: 'test',
    name: 'Test',
    instructions: 'PRIVATE_TEST_SENTINEL_SYSTEM',
    model,
  })
  const mastra = new Mastra({ agents: { agent }, logger: false })
  const prompt = 'PRIVATE_TEST_SENTINEL_PROMPT'
  app.get('/ai/direct', async c =>
    c.text((await generateText({ model, prompt, maxRetries: 0 })).text),
  )
  app.get('/ai/agent', async c =>
    c.text((await mastra.getAgent('agent').generate(prompt)).text),
  )
  app.get('/ai/error', async c => {
    try {
      await generateText({
        model: provider.chatModel('model?apiKey=PRIVATE_TEST_SENTINEL_MODEL'),
        prompt,
        maxRetries: 0,
      })
      return c.text('unexpected')
    } catch {
      return c.text('failed', 502)
    }
  })
  return async () => {
    await mastra.shutdown()
  }
}

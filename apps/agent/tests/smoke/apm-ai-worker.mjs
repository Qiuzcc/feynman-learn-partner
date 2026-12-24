// Imported only after the worker has initialized its optional APM adapter.
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { Agent } from '@mastra/core/agent'
import { Mastra } from '@mastra/core/mastra'
import { generateText } from 'ai'

export async function mountAiRoutes(app, aiOrigin) {
  const model = createOpenAICompatible({
    name: 'fixture',
    baseURL: aiOrigin + '/v1',
    apiKey: 'fixture-key',
  }).chatModel('unit-test')
  const agent = new Agent({
    id: 'test',
    name: 'Test',
    instructions: 'Respond briefly',
    model,
  })
  const mastra = new Mastra({ agents: { agent }, logger: false })
  const prompt = 'fixture prompt'
  app.get('/ai/direct', async c =>
    c.text((await generateText({ model, prompt, maxRetries: 0 })).text),
  )
  app.get('/ai/agent', async c =>
    c.text((await mastra.getAgent('agent').generate(prompt)).text),
  )
  return async () => {
    await mastra.shutdown()
  }
}

// Imported only after the worker has initialized its optional APM adapter.
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { Agent } from '@mastra/core/agent'
import { Mastra } from '@mastra/core/mastra'
import {
  createUIMessageStreamResponse,
  generateText,
  tool,
  stepCountIs,
} from 'ai'
import { z } from 'zod'
import { InMemoryStore } from '@mastra/core/storage'
import { handleChatStream } from '@mastra/ai-sdk'

export async function mountAiRoutes(app, aiOrigin, source) {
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
  const workflows = {}
  if (source) {
    const { generateWelcomeSuggestions } =
      await import('../../src/services/conversation/suggestions-service.ts')
    const { assess } =
      await import('../../src/services/retelling/assessment.ts')
    const { createKnowledgeDocGenerator } =
      await import('../../src/mastra/workflows/knowledge-doc-generator.ts')
    app.get('/ai/suggestions', async c => {
      const list = await generateWelcomeSuggestions({
        runtimeConfig: {
          baseUrl: aiOrigin + '/v1',
          modelId: 'suggestions',
          providerName: 'fixture',
        },
        apiKey: 'PRIVATE_TEST_SENTINEL_KEY',
        workingMemory: null,
      })
      return c.text(String(list.length))
    })
    app.get('/ai/assessment', async c => {
      const report = await assess(
        {
          markdown: 'PRIVATE_TEST_SENTINEL_TEXT',
          transcript: ['PRIVATE_TEST_SENTINEL_TRANSCRIPT'],
          previous: null,
          checklist: null,
        },
        provider.chatModel('assessment'),
      )
      return c.text(String(report.mastered))
    })
    const generator = createKnowledgeDocGenerator({
      createModel: () => ({ model: provider.chatModel('outline') }),
    })
    const { createKnowledgeDocWorkflow } =
      await import('../../src/mastra/workflows/knowledge-doc.ts')
    workflows.document = createKnowledgeDocWorkflow({
      generator,
      getMemory: async () => ({
        getThreadById: async () => ({
          resourceId: 'r',
          metadata: { runtimeConfig: { modelEntryId: 'm', connectionId: 'c' } },
        }),
        recall: async () => ({
          messages: [
            {
              id: 'msg1',
              role: 'user',
              createdAt: new Date(),
              resourceId: 'r',
              threadId: 't',
              content: {
                format: 2,
                parts: [
                  { type: 'text', text: 'PRIVATE_TEST_SENTINEL_TRANSCRIPT' },
                ],
              },
            },
          ],
        }),
      }),
      saveDocument: async () => {
        throw Error('Unexpected persistence')
      },
    })
  }
  const storage = new InMemoryStore({ id: 'fixture' })
  const mastra = new Mastra({
    agents: { agent },
    workflows,
    storage,
    logger: false,
  })
  app.get('/ai/stream', async c => {
    const stream = await handleChatStream({
      mastra,
      agentId: 'agent',
      version: 'v7',
      params: {
        maxRetries: 0,
        abortSignal: c.req.raw.signal,
        messages: [
          {
            role: 'user',
            id: 'test',
            parts: [{ type: 'text', text: 'PRIVATE_TEST_SENTINEL_STREAM' }],
          },
        ],
      },
    })
    return createUIMessageStreamResponse({ stream })
  })
  app.get('/ai/workflow', async c => {
    const run = await mastra.getWorkflow('document').createRun()
    const result = await run.start({
      inputData: { resourceId: 'r', threadId: 't' },
    })
    if (result.status !== 'suspended') return c.text(result.status, 500)
    const { outline } = result.suspendPayload['generate-outline']
    const document = await run.resume({
      step: 'generate-outline',
      resumeData: { outline },
    })
    if (
      document.status !== 'suspended' ||
      document.suspendPayload['generate-document'].document !== outline
    )
      return c.text('resume failed', 500)
    return c.text(outline)
  })
  const prompt = 'PRIVATE_TEST_SENTINEL_PROMPT'
  app.get('/ai/direct', async c =>
    c.text((await generateText({ model, prompt, maxRetries: 0 })).text),
  )
  app.get('/ai/agent', async c =>
    c.text((await mastra.getAgent('agent').generate(prompt)).text),
  )
  app.get('/ai/tool', async c => {
    let count = 0
    const result = await generateText({
      model: provider.chatModel('tool'),
      prompt,
      stopWhen: stepCountIs(2),
      tools: {
        lookup: tool({
          description: 'fixture lookup',
          inputSchema: z.object({ key: z.string() }),
          execute: async () => {
            count++
            return 'PRIVATE_TEST_SENTINEL_TOOL_OUTPUT'
          },
        }),
      },
    })
    return c.text(count === 1 ? result.text : 'wrong execution count')
  })
  app.get('/ai/retry', async c =>
    c.text(
      (
        await generateText({
          model: provider.chatModel('retry'),
          prompt,
          maxRetries: 1,
        })
      ).text,
    ),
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
    await storage.close()
  }
}

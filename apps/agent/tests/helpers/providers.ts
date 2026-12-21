import { createServer } from 'node:http'
import { once } from 'node:events'

function delay(ms: number) {
  return ms > 0
    ? new Promise(resolve => setTimeout(resolve, ms))
    : Promise.resolve()
}

function promptText(body: Record<string, unknown>): string {
  if (!Array.isArray(body.messages)) return ''
  return body.messages
    .map(message => {
      if (!message || typeof message !== 'object') return ''
      const content = (message as { content?: unknown }).content
      return typeof content === 'string'
        ? content
        : JSON.stringify(content ?? '')
    })
    .join('\n')
}

function lastUserText(body: Record<string, unknown>): string {
  if (!Array.isArray(body.messages)) return ''
  for (const message of [...body.messages].reverse()) {
    if (
      !message ||
      typeof message !== 'object' ||
      (message as { role?: unknown }).role !== 'user'
    )
      continue
    const content = (message as { content?: unknown }).content
    if (typeof content === 'string') return content
  }
  return ''
}

export async function startProviders(host = '127.0.0.1', port = 0) {
  const calls: Array<{
    path: string | undefined
    authorization: string | undefined
    body: Record<string, unknown>
  }> = []
  let fallbackCalls = 0
  let abortedStreams = 0
  let abortedCompletions = 0
  let active = 0
  let maxActive = 0
  let chatGate: Promise<void> | undefined
  let chunkDelay = 0
  let requestDelay = 0
  let failuresRemaining = 0
  const server = createServer(async (request, response) => {
    let raw = ''
    for await (const chunk of request) raw += chunk
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
    const path = request.url
    calls.push({ path, authorization: request.headers.authorization, body })
    if (requestDelay) await delay(requestDelay)
    if (path === '/v1/tools/search') {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(
        JSON.stringify({
          results: [
            {
              rerank_score: 1,
              title: 'search-result',
              url: 'https://example.invalid/result',
              snippet: 'snippet',
              summary: 'summary',
              site_name: null,
              site_icon: null,
              date: null,
              authority: 1,
            },
          ],
        }),
      )
      return
    }
    if (path === '/v1/tools/fetch') {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(
        JSON.stringify({ title: 'page-title', content: 'page-content' }),
      )
      return
    }
    if (path !== '/v1/chat/completions') {
      fallbackCalls += 1
      response.writeHead(404, { 'content-type': 'application/json' })
      response.end(
        JSON.stringify({ error: { message: 'Unexpected test endpoint' } }),
      )
      return
    }

    const modelId =
      typeof body.model === 'string' ? body.model : 'unknown-model'
    const prompt = promptText(body)
    if (body.stream === true) {
      active += 1
      maxActive = Math.max(maxActive, active)
      response.once('close', () => {
        if (!response.writableEnded) abortedStreams += 1
      })
      try {
        if (chatGate) await chatGate
        if (failuresRemaining > 0) {
          failuresRemaining -= 1
          response.writeHead(500, { 'content-type': 'application/json' })
          response.end(
            JSON.stringify({
              error: { message: 'Synthetic provider failure' },
            }),
          )
          return
        }
        response.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache',
        })
        const base = {
          id: `chatcmpl-${modelId}`,
          object: 'chat.completion.chunk',
          created: 1,
          model: modelId,
        }
        // 来自旧轮次的工具结果不能吞掉本轮搜索。
        const roles = Array.isArray(body.messages)
          ? body.messages.map(message => message?.role)
          : []
        const hasToolResult =
          roles.lastIndexOf('tool') > roles.lastIndexOf('user')
        const userText = lastUserText(body)
        const search = userText.includes('joint-search')
        if (search) {
          const delta = {
            reasoning_content: hasToolResult ? 'after-search' : 'before-search',
          }
          response.write(
            `data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`,
          )
        }
        if (search && !hasToolResult) {
          const toolCalls = [
            {
              index: 0,
              id: 'call-joint-search',
              type: 'function',
              function: {
                name: 'webSearchTool',
                arguments: JSON.stringify({ query: 'joint-query' }),
              },
            },
          ]
          if (userText.includes('joint-search-and-memory')) {
            toolCalls.push({
              index: 1,
              id: 'call-joint-memory',
              type: 'function',
              function: {
                name: 'updateWorkingMemory',
                arguments: JSON.stringify({
                  memory: { name: 'joint-private-name' },
                }),
              },
            })
          }
          response.write(
            `data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { tool_calls: toolCalls }, finish_reason: null }] })}\n\n`,
          )
          response.write(
            `data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] })}\n\n`,
          )
          response.end('data: [DONE]\n\n')
          return
        }
        const marker = `reply:${modelId}`
        const middle = Math.ceil(marker.length / 2)
        for (const content of [marker.slice(0, middle), marker.slice(middle)]) {
          if (response.destroyed) return
          response.write(
            `data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { content }, finish_reason: null }] })}\n\n`,
          )
          if (chunkDelay) await delay(chunkDelay)
        }
        if (response.destroyed) return
        response.write(
          `data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })}\n\n`,
        )
        response.end('data: [DONE]\n\n')
      } finally {
        active -= 1
      }
      return
    }

    response.once('close', () => {
      if (!response.writableEnded) abortedCompletions += 1
    })
    if (chatGate) await chatGate
    const content = prompt.includes('"suggestions"')
      ? JSON.stringify({
          suggestions: [1, 2, 3].map(index => `suggestion:${modelId}:${index}`),
        })
      : prompt.includes('简短、准确的中文标题')
        ? `title:${modelId}`
        : Array.isArray(body.messages) &&
            body.messages.some(message => message.role === 'system')
          ? `# workflow:${modelId}\n\n## 第一节\n\n${lastUserText(body)}`
          : 'pong'
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ choices: [{ message: { content } }] }))
  })
  server.listen(port, host)
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string')
    throw new Error('Provider address unavailable')
  return {
    url: `http://127.0.0.1:${address.port}/v1`,
    calls,
    get fallbackCalls() {
      return fallbackCalls
    },
    get abortedCompletions() {
      return abortedCompletions
    },
    get abortedStreams() {
      return abortedStreams
    },
    get searchCalls() {
      return calls.filter(call => call.path === '/v1/tools/search').length
    },
    get streamCalls() {
      return calls.filter(
        call =>
          call.path === '/v1/chat/completions' && call.body.stream === true,
      ).length
    },
    get completionCalls() {
      return calls.filter(
        call =>
          call.path === '/v1/chat/completions' && call.body.stream !== true,
      ).length
    },
    get fetchCalls() {
      return calls.filter(call => call.path === '/v1/tools/fetch').length
    },
    get active() {
      return active
    },
    get maxActive() {
      return maxActive
    },
    setChatGate(gate?: Promise<void>) {
      chatGate = gate
    },
    setDelay(ms: number) {
      requestDelay = ms
    },
    setChunkDelay(ms: number) {
      chunkDelay = ms
    },
    failNextChat() {
      failuresRemaining += 1
    },
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close(error => (error ? reject(error) : resolve())),
      ),
  }
}

/** Only local, synthetic model and MCP responses. Never forward credentials. */
export function createBailianFixture(modelUrl?: string) {
  const calls: { host: string; path: string }[] = []
  const fetchImpl: typeof fetch = async (input, init) => {
    const { hostname: host, pathname: path } = new URL(
      input instanceof Request ? input.url : String(input),
    )
    calls.push({ host, path })
    if (
      host !== 'test.cn-beijing.maas.aliyuncs.com' ||
      new Headers(init?.headers).get('authorization') !== 'Bearer synthetic'
    )
      return new Response(null, { status: 403 })
    if (path === '/compatible-mode/v1/chat/completions') {
      if (modelUrl)
        return fetch(modelUrl + '/chat/completions', {
          method: 'POST',
          body: init?.body ?? null,
          signal: init?.signal ?? null,
        })
      return Response.json({ choices: [{ message: { content: 'OK' } }] })
    }
    if (
      !/^\/api\/v1\/mcp\/servers\/(WebSearch|WebFetch)\/tools(\/call)?$/.test(
        path,
      )
    )
      throw Error('Unexpected fixture request')
    const search = path.includes('WebSearch')
    const name = search ? 'web_search' : 'web_fetch'
    if (!init?.body)
      return Response.json({
        success: true,
        data: [
          {
            name,
            inputSchema: {
              properties: { [search ? 'query' : 'url']: { type: 'string' } },
            },
          },
        ],
      })
    const body = JSON.parse(String(init.body))
    if (body.tool_name !== name || !body.tool_params[search ? 'query' : 'url'])
      return Response.json({ success: false })
    const text = JSON.stringify(
      search
        ? {
            results: [
              {
                url: 'https://example.com',
                title: 'Example',
                snippet: 'result',
              },
            ],
          }
        : { title: 'Example', content: 'example body' },
    )
    return Response.json({
      success: true,
      data: { isError: false, content: [{ type: 'text', text }] },
    })
  }
  return { calls, fetchImpl }
}

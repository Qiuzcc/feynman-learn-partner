import { describe, expect, it, vi } from 'vitest'

import {
  getKnowledgeDocRun,
  listKnowledgeDocRuns,
  revealKnowledgeDocRun,
  resumeKnowledgeDocRun,
  saveKnowledgeDocDraft,
  startKnowledgeDocRun,
  type KnowledgeDocRun,
} from './knowledge-doc-api'

const RESOURCE_ID = 'resource/a'
const THREAD_ID = 'thread/a'
const RUN_ID = 'run/a'
const ENCODED_RESOURCE_ID = 'resource%2Fa'
const ENCODED_THREAD_ID = 'thread%2Fa'
const ENCODED_RUN_ID = 'run%2Fa'
const BASE = 'http://localhost:4111'

const run: KnowledgeDocRun = {
  runId: RUN_ID,
  threadId: THREAD_ID,
  status: 'suspended',
  stage: 'outline',
  outline: '# 标题',
  document: null,
  title: null,
  draft: null,
  result: null,
  error: null,
  anchorMessageId: 'm1',
  hasAnchor: true,
  steps: [{ id: 'review-outline', status: 'waiting_user' }],
  stats: { messageCount: 1, sourceCount: 0 },
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function fetchReturning(response: Response) {
  return vi.fn<typeof fetch>().mockResolvedValue(response)
}

function requestInit(fetchImpl: ReturnType<typeof fetchReturning>) {
  return fetchImpl.mock.calls[0]?.[1]
}

describe('knowledge doc API client', () => {
  it('starts a run', async () => {
    const fetchImpl = fetchReturning(jsonResponse({ runId: RUN_ID }, 201))

    await expect(
      startKnowledgeDocRun(RESOURCE_ID, THREAD_ID, fetchImpl),
    ).resolves.toEqual({ runId: RUN_ID })
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(`${BASE}/knowledge-docs/runs`)
    expect(requestInit(fetchImpl)?.method).toBe('POST')
    expect(JSON.parse(String(requestInit(fetchImpl)?.body))).toEqual({
      resourceId: RESOURCE_ID,
      threadId: THREAD_ID,
    })
  })

  it('lists runs for a thread', async () => {
    const fetchImpl = fetchReturning(jsonResponse({ runs: [run] }))

    await expect(
      listKnowledgeDocRuns(RESOURCE_ID, THREAD_ID, fetchImpl),
    ).resolves.toEqual([run])
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `${BASE}/knowledge-docs/runs?resourceId=${ENCODED_RESOURCE_ID}&threadId=${ENCODED_THREAD_ID}`,
    )
    expect(requestInit(fetchImpl)?.method).toBe('GET')
  })

  it('gets a single run', async () => {
    const fetchImpl = fetchReturning(jsonResponse({ run }))

    await expect(
      getKnowledgeDocRun(RESOURCE_ID, RUN_ID, fetchImpl),
    ).resolves.toEqual(run)
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `${BASE}/knowledge-docs/runs/${ENCODED_RUN_ID}?resourceId=${ENCODED_RESOURCE_ID}`,
    )
  })

  it('resumes with the edited outline', async () => {
    const fetchImpl = fetchReturning(jsonResponse({ runId: RUN_ID }, 202))

    await expect(
      resumeKnowledgeDocRun(
        RESOURCE_ID,
        RUN_ID,
        { outline: '# 新标题' },
        fetchImpl,
      ),
    ).resolves.toEqual({ runId: RUN_ID })
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `${BASE}/knowledge-docs/runs/${ENCODED_RUN_ID}/resume`,
    )
    expect(requestInit(fetchImpl)?.method).toBe('POST')
    expect(JSON.parse(String(requestInit(fetchImpl)?.body))).toEqual({
      resourceId: RESOURCE_ID,
      outline: '# 新标题',
    })
  })

  it('saves a draft and accepts 204', async () => {
    const fetchImpl = fetchReturning(new Response(null, { status: 204 }))

    await expect(
      saveKnowledgeDocDraft(RESOURCE_ID, RUN_ID, '草稿', fetchImpl),
    ).resolves.toBeUndefined()
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `${BASE}/knowledge-docs/runs/${ENCODED_RUN_ID}/draft`,
    )
    expect(requestInit(fetchImpl)?.method).toBe('PATCH')
    expect(JSON.parse(String(requestInit(fetchImpl)?.body))).toEqual({
      resourceId: RESOURCE_ID,
      content: '草稿',
    })
  })

  it('reveals the saved document folder and accepts 204', async () => {
    const fetchImpl = fetchReturning(new Response(null, { status: 204 }))

    await expect(
      revealKnowledgeDocRun(RESOURCE_ID, RUN_ID, fetchImpl),
    ).resolves.toBeUndefined()
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `${BASE}/knowledge-docs/runs/${ENCODED_RUN_ID}/reveal`,
    )
    expect(requestInit(fetchImpl)?.method).toBe('POST')
    expect(JSON.parse(String(requestInit(fetchImpl)?.body))).toEqual({
      resourceId: RESOURCE_ID,
    })
  })

  it('surfaces backend errors', async () => {
    const fetchImpl = fetchReturning(
      jsonResponse({ error: 'Workflow run is not suspended' }, 409),
    )

    await expect(
      resumeKnowledgeDocRun(RESOURCE_ID, RUN_ID, { document: 'x' }, fetchImpl),
    ).rejects.toMatchObject({
      message: 'Workflow run is not suspended',
      status: 409,
    })
  })
})

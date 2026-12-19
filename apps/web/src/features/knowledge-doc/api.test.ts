import { testScope } from '@/test/scope'
import { describe, expect, it, vi } from 'vitest'

import type { KnowledgeDocRun } from '@feynman-learn-partner/contracts'
import { runApi } from './api'

const {
  getKnowledgeDocRun,
  listKnowledgeDocRuns,
  resumeKnowledgeDocRun,
  saveKnowledgeDocDraft,
  startKnowledgeDocRun,
} = runApi(testScope)

const THREAD_ID = 'thread/a'
const RUN_ID = 'run/a'
const ENCODED_THREAD_ID = 'thread%2Fa'
const ENCODED_RUN_ID = 'run%2Fa'
const BASE = location.origin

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
  stats: { messageCount: 1 },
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
  it.each([200, 202])(
    'posts draft consent and reads cancellation (%i)',
    async status => {
      const next = {
        ...run,
        status: status === 200 ? 'cancelled' : 'cancelling',
      }
      const fetchImpl = fetchReturning(jsonResponse({ run: next }, status))
      expect(
        await runApi(testScope).cancelKnowledgeDocRun(RUN_ID, true, fetchImpl),
      ).toEqual(next)
      expect(fetchImpl.mock.calls[0][0]).toBe(
        `${BASE}/knowledge-docs/runs/${ENCODED_RUN_ID}/cancel`,
      )
      expect(requestInit(fetchImpl)).toMatchObject({
        method: 'POST',
        body: JSON.stringify({ discardDraft: true }),
      })
    },
  )

  it('reports the need for draft consent', async () => {
    const fetchImpl = fetchReturning(
      jsonResponse({ code: 'DRAFT_CONFIRMATION_REQUIRED' }, 409),
    )
    await expect(
      runApi(testScope).cancelKnowledgeDocRun(RUN_ID, false, fetchImpl),
    ).rejects.toMatchObject({ code: 'DRAFT_CONFIRMATION_REQUIRED' })
  })

  it('starts a run', async () => {
    const fetchImpl = fetchReturning(jsonResponse({ runId: RUN_ID }, 201))

    await expect(startKnowledgeDocRun(THREAD_ID, fetchImpl)).resolves.toEqual({
      runId: RUN_ID,
    })
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(`${BASE}/knowledge-docs/runs`)
    expect(requestInit(fetchImpl)?.method).toBe('POST')
    expect(JSON.parse(String(requestInit(fetchImpl)?.body))).toEqual({
      threadId: THREAD_ID,
    })
  })

  it('lists runs for a thread', async () => {
    const fetchImpl = fetchReturning(jsonResponse({ runs: [run] }))

    await expect(listKnowledgeDocRuns(THREAD_ID, fetchImpl)).resolves.toEqual([
      run,
    ])
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `${BASE}/knowledge-docs/runs?threadId=${ENCODED_THREAD_ID}`,
    )
    expect(requestInit(fetchImpl)?.method).toBe('GET')
  })

  it('gets a single run', async () => {
    const fetchImpl = fetchReturning(jsonResponse({ run }))

    await expect(getKnowledgeDocRun(RUN_ID, fetchImpl)).resolves.toEqual(run)
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `${BASE}/knowledge-docs/runs/${ENCODED_RUN_ID}`,
    )
  })

  it('resumes with the edited outline', async () => {
    const fetchImpl = fetchReturning(jsonResponse({ runId: RUN_ID }, 202))

    await expect(
      resumeKnowledgeDocRun(RUN_ID, { outline: '# 新标题' }, fetchImpl),
    ).resolves.toEqual({ runId: RUN_ID })
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `${BASE}/knowledge-docs/runs/${ENCODED_RUN_ID}/resume`,
    )
    expect(requestInit(fetchImpl)?.method).toBe('POST')
    expect(JSON.parse(String(requestInit(fetchImpl)?.body))).toEqual({
      outline: '# 新标题',
    })
  })

  it('saves a draft and accepts 204', async () => {
    const fetchImpl = fetchReturning(new Response(null, { status: 204 }))

    await expect(
      saveKnowledgeDocDraft(RUN_ID, '草稿', fetchImpl),
    ).resolves.toBeUndefined()
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `${BASE}/knowledge-docs/runs/${ENCODED_RUN_ID}/draft`,
    )
    expect(requestInit(fetchImpl)?.method).toBe('PATCH')
    expect(JSON.parse(String(requestInit(fetchImpl)?.body))).toEqual({
      content: '草稿',
    })
  })

  it('surfaces backend errors', async () => {
    const fetchImpl = fetchReturning(
      jsonResponse({ error: 'Workflow run is not suspended' }, 409),
    )

    await expect(
      resumeKnowledgeDocRun(RUN_ID, { document: 'x' }, fetchImpl),
    ).rejects.toMatchObject({
      message: 'Workflow run is not suspended',
      status: 409,
    })
  })
})

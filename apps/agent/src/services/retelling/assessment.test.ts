import { it, expect, vi } from 'vitest'
import { createOpenAICompatibleModel } from '../../mastra/models/model'
import { assess } from './assessment'

const checklist = Array.from({ length: 8 }, (_, i) => ({
  id: 'p' + i,
  name: '知识点' + i,
}))
const input = {
  markdown: '# 原文',
  transcript: ['已经纠正'],
  previous: null,
  checklist: null,
}
function answer(mastered = 5) {
  return {
    summary: '整体反馈',
    changes: '',
    followUpQuestions: ['还有呢？'],
    knowledgePoints: checklist.map((point, i) => ({
      ...point,
      reason: '判断依据',
      status:
        i < mastered
          ? 'mastered'
          : i === 7
            ? 'unverified'
            : i === 6
              ? 'misunderstood'
              : 'partial',
    })),
  }
}
function modelFor(
  content: unknown,
  finish_reason = 'stop',
  usage?: { prompt_tokens: number },
) {
  const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () =>
    Response.json({
      id: 'response',
      usage,
      created: 1,
      model: 'local',
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: JSON.stringify(content) },
          finish_reason,
        },
      ],
    }),
  )
  const model = createOpenAICompatibleModel({
    baseURL: 'http://127.0.0.1:1',
    modelId: 'local',
    fetchImpl,
  })
  return { model, fetchImpl }
}

async function twoRounds() {
  const first = modelFor(answer())
  const previous = await assess(input, first.model)
  const second = modelFor({
    ...answer(6),
    knowledgePoints: answer(6).knowledgePoints.reverse(),
  })
  const result = await assess(
    { ...input, transcript: ['已经纠正', '补讲'], previous, checklist },
    second.model,
  )
  expect(result.knowledgePoints.map(point => point.id)).toEqual(
    checklist.map(point => point.id),
  )
  return [
    [previous.mastered, previous.total, first.fetchImpl.mock.calls.length],
    [result.mastered, result.total, second.fetchImpl.mock.calls.length],
  ]
}

it('首次只调用一次，首次五项补讲六项', async () =>
  expect(await twoRounds()).toEqual([
    [5, 8, 1],
    [6, 8, 1],
  ]))

it('拒绝空清单、非法状态、重复项和无效依据', async () => {
  const points = answer().knowledgePoints
  for (const knowledgePoints of [
    [],
    [points[0], points[0]],
    [{ ...points[0], status: 'other' }],
    [{ ...points[0], reason: ' ' }],
    [{ ...points[0], name: '\u0000' }],
    [points[0], { ...points[1], name: points[0]!.name }],
  ]) {
    const { model } = modelFor({ ...answer(), knowledgePoints })
    await expect(assess(input, model)).rejects.toMatchObject({ status: 502 })
  }
})

it('拒绝漏项、增项、伪造标识和替换名称', async () => {
  const points = answer().knowledgePoints
  for (const knowledgePoints of [
    points.slice(1),
    [...points, { ...points[0], id: 'x', name: 'x' }],
    [...points.slice(1), { ...points[0], id: 'x' }],
    [...points.slice(1), { ...points[0], name: 'x' }],
  ]) {
    const { model } = modelFor({ ...answer(), knowledgePoints })
    await expect(assess({ ...input, checklist }, model)).rejects.toMatchObject({
      status: 502,
    })
  }
})

it('不接受截断回复，超过上下文容量时不重试', async () => {
  const { model, fetchImpl } = modelFor(answer(), 'length')
  await expect(assess(input, model)).rejects.toMatchObject({ status: 502 })
  fetchImpl.mockResolvedValueOnce(
    Response.json(
      {
        error: {
          message: 'maximum context length 机密',
          code: 'context_length_exceeded',
        },
      },
      { status: 400 },
    ),
  )
  await expect(assess(input, model)).rejects.toMatchObject({ status: 413 })
  fetchImpl.mockResolvedValueOnce(
    Response.json({ error: { message: '机密' } }, { status: 503 }),
  )
  await expect(assess(input, model)).rejects.toMatchObject({ status: 502 })
  expect(fetchImpl).toHaveBeenCalledTimes(3)
})

it('仅返回高输入用量时仍接受完整报告', async () => {
  const { model } = modelFor(answer(), 'stop', { prompt_tokens: 210000 })
  await expect(assess(input, model)).resolves.toMatchObject({ mastered: 5 })
})

it('要求兼容模型返回 JSON 并禁用流式响应', async () => {
  const { model, fetchImpl } = modelFor(answer())
  await assess(input, model)
  const body = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))
  expect(body.response_format).toEqual({ type: 'json_object' })
  expect(body.stream).not.toBe(true)
})

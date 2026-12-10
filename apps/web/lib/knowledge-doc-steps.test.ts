import { describe, expect, it } from 'vitest'

import type { KnowledgeDocRun } from './knowledge-doc-api'
import {
  STEP_LABELS,
  activeStepIndex,
  stageKey,
} from './knowledge-doc-steps'

function makeStepRun(
  overrides: Partial<KnowledgeDocRun> = {},
): KnowledgeDocRun {
  return {
    runId: 'run-1',
    threadId: 'thread-a',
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
    steps: [
      { id: 'extract-history', status: 'done' },
      { id: 'generate-outline', status: 'done' },
      { id: 'review-outline', status: 'waiting_user' },
      { id: 'generate-document', status: 'pending' },
      { id: 'review-document', status: 'pending' },
      { id: 'save-document', status: 'pending' },
    ],
    stats: { messageCount: 1, sourceCount: 0 },
    ...overrides,
  }
}

describe('knowledge doc steps', () => {
  it('labels every step id', () => {
    expect(STEP_LABELS['extract-history']).toBe('提取会话')
    expect(STEP_LABELS['review-document']).toBe('确认正文')
    expect(STEP_LABELS['save-document']).toBe('保存文档')
  })

  it('keys the shared draft by run and stage only while suspended', () => {
    expect(stageKey(makeStepRun())).toBe('run-1:outline')
    expect(
      stageKey(makeStepRun({ status: 'running', stage: 'document' })),
    ).toBeNull()
    expect(stageKey(null)).toBeNull()
  })

  it('finds the active step', () => {
    expect(activeStepIndex(makeStepRun())).toBe(2)
    expect(
      activeStepIndex(
        makeStepRun({
          status: 'failed',
          steps: makeStepRun().steps.map((step, index) =>
            index === 1 ? { ...step, status: 'failed' as const } : step,
          ),
        }),
      ),
    ).toBe(1)
  })

  it('falls back to the last done step or zero', () => {
    const done = makeStepRun({ status: 'success', stage: 'saved' })
    expect(
      activeStepIndex({
        ...done,
        steps: done.steps.map(step => ({ ...step, status: 'done' as const })),
      }),
    ).toBe(5)
    expect(activeStepIndex(makeStepRun({ steps: [] }))).toBe(0)
  })
})

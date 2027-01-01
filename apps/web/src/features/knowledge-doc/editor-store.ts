import { createStore } from 'zustand/vanilla'

type EditorState = {
  stageKey: string | null
  editorDraft: { key: string; content: string } | null
  clientAnchor: { messageId: string; runId: string } | null
}

// Each provider owns a fresh store for its workspace and thread.
export function createEditorStore() {
  return createStore<EditorState>(() => ({
    stageKey: null,
    editorDraft: null,
    clientAnchor: null,
  }))
}

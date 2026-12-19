import { syntaxHighlighting } from '@codemirror/language'
import { EditorState, Prec } from '@codemirror/state'
import { classHighlighter } from '@lezer/highlight'
import type { Crepe } from '@milkdown/crepe'
import {
  setCodeMirrorTheme,
  type CodeMirrorFeatureConfig,
} from '@milkdown/crepe/feature/code-mirror'

import { renderMermaidMarker } from './mermaid-host'

export function createCodeConfig(onCopy: () => void): CodeMirrorFeatureConfig {
  return {
    extensions: [syntaxHighlighting(classHighlighter)],
    theme: [],
    renderPreview: renderMermaidMarker,
    previewToggleText: only => (only ? '编辑源码' : '完成'),
    copyText: '复制',
    onCopy,
  }
}

// Crepe 7.24 只在节点内容更新时刷新内层编辑器的只读标记。
// 通过公开的扩展重配置入口同步已挂载的代码块，不触碰文档和撤销历史。
export function setEditorReadOnly(crepe: Crepe, readOnly: boolean) {
  const result = crepe.setReadonly(readOnly)
  crepe.editor.action(
    setCodeMirrorTheme(Prec.highest(EditorState.readOnly.of(readOnly))),
  )
  return result
}

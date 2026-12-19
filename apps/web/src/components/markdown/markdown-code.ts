import { syntaxHighlighting } from '@codemirror/language'
import { classHighlighter } from '@lezer/highlight'
import type { CodeMirrorFeatureConfig } from '@milkdown/crepe/feature/code-mirror'

export function createCodeConfig(onCopy: () => void): CodeMirrorFeatureConfig {
  return {
    theme: syntaxHighlighting(classHighlighter),
    copyText: '复制',
    onCopy,
  }
}

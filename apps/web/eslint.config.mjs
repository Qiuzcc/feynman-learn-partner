import { dirname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { forbiddenReason } from './scripts/architecture/rules.mjs'
import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import betterTailwindcss from 'eslint-plugin-better-tailwindcss'
import react from 'eslint-plugin-react'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import globals from 'globals'
import tseslint from 'typescript-eslint'

// 编辑器即时提示直接引用，完整解析和跨文件循环由 check:deps 负责。
const src = fileURLToPath(new URL('./src/', import.meta.url))
const localPath = file => relative(src, file).split(sep).join('/')
const dependencyDirection = {
  meta: { type: 'problem', schema: [] },
  create(context) {
    const from = localPath(context.filename)
    function check(node) {
      const name = node.source?.value
      if (typeof name !== 'string') return
      const target = name.startsWith('@/')
        ? resolve(src, name.slice(2))
        : name.startsWith('.') && resolve(dirname(context.filename), name)
      if (!target) return
      const reason = forbiddenReason(from, localPath(target))
      if (reason) context.report({ node: node.source, message: reason })
    }
    return {
      ImportDeclaration: check,
      ExportNamedDeclaration: check,
      ExportAllDeclaration: check,
      ImportExpression: check,
    }
  },
}

export default defineConfig([
  {
    files: ['src/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'],
    ignores: ['**/*.{test,spec}.*', '**/__tests__/**', 'src/test/**'],
    plugins: { architecture: { rules: { direction: dependencyDirection } } },
    rules: { 'architecture/direction': 'error' },
  },
  // .next 是迁移前的 Next 产物，仍留在磁盘上，不参与 lint；
  // routeTree.gen.ts 由 @tanstack/router-plugin 生成，提交但不受控格式。
  globalIgnores([
    '.next/**',
    'out/**',
    'dist/**',
    'coverage/**',
    'src/routeTree.gen.ts',
  ]),
  {
    files: ['**/*.{ts,tsx,mts,cts}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat['recommended-latest'],
      reactRefresh.configs.vite,
    ],
    plugins: { react, 'better-tailwindcss': betterTailwindcss },
    settings: {
      react: { version: 'detect' },
      'better-tailwindcss': {
        entryPoint: './src/globals.css',
      },
    },
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'warn',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
      // TanStack Virtual 的 useVirtualizer 返回值无法安全 memo，是已知库限制。
      'react-hooks/incompatible-library': 'warn',
      // 本项目约定 context / 常量 / 类型与组件同文件（如 knowledge-doc-context），
      // 该规则只影响 fast refresh 粒度，不影响正确性，故关闭。
      'react-refresh/only-export-components': 'off',
      // 迁移前由 eslint-config-next/core-web-vitals 提供，这里显式保留有价值的几条。
      'react/jsx-key': 'error',
      'react/jsx-no-target-blank': 'error',
      'react/jsx-no-duplicate-props': 'error',
      'react/no-unescaped-entities': 'error',
      'better-tailwindcss/no-restricted-classes': [
        'warn',
        {
          restrict: [
            {
              pattern: '(?:^|:)text-(?:2xs|xs|sm|base|lg|xl|2xl)(?=$|[/!])',
              message:
                '请使用 text-title / text-body / text-meta / text-caption 语义字号',
            },
            {
              pattern:
                '(?:^|:)text-\\[(?:\\d|\\.|calc\\(|var\\()[^\\]]*\\](?=$|[/!])',
              message:
                '请使用 text-title / text-body / text-meta / text-caption 语义字号，避免任意值字号',
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      'src/features/chat/assistant-ui/elements/markdown-text.tsx',
      'src/features/chat/assistant-ui/elements/tool-fallback.aui.tsx',
      'src/features/chat/assistant-ui/elements/tool-group.aui.tsx',
      'src/features/chat/assistant-ui/elements/reasoning.tsx',
      'src/features/chat/assistant-ui/elements/file.tsx',
      'src/features/chat/assistant-ui/elements/image.tsx',
      'src/features/chat/assistant-ui/elements/media-player.tsx',
      'src/features/chat/assistant-ui/elements/surfaces.tsx',
      'src/features/chat/assistant-ui/elements/context-usage.aui.tsx',
      'src/features/chat/assistant-ui/elements/virtual-message-list.tsx',
      'src/features/chat/assistant-ui/elements/follow-up-suggestions.aui.tsx',
      'src/features/chat/assistant-ui/elements/slash-command.aui.tsx',
    ],
    rules: {
      'better-tailwindcss/no-restricted-classes': [
        'warn',
        {
          restrict: [
            {
              pattern:
                '(?:^|:)text-\\[(?:\\d|\\.|calc\\(|var\\()[^\\]]*\\](?=$|[/!])',
              message:
                '请使用 text-title / text-body / text-meta / text-caption 语义字号，避免任意值字号',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['*.config.ts', '*.config.mjs', 'vitest.setup.ts'],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
  },
])

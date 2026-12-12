import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import betterTailwindcss from 'eslint-plugin-better-tailwindcss'
import react from 'eslint-plugin-react'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default defineConfig([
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
    files: ['**/*.{ts,tsx}'],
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
      'no-restricted-syntax': [
        'warn',
        {
          selector: 'Literal[value=/text-\\[[^\\]]+\\]/]',
          message:
            '请使用 text-title / text-body / text-meta / text-caption 语义字号，避免任意值字号',
        },
        {
          selector: 'TemplateElement[value.raw=/text-\\[[^\\]]+\\]/]',
          message:
            '请使用 text-title / text-body / text-meta / text-caption 语义字号，避免任意值字号',
        },
      ],
      'better-tailwindcss/no-restricted-classes': [
        'warn',
        {
          restrict: [
            {
              pattern: '(?:^|:)text-(?:2xs|xs|sm|base|lg|xl|2xl)(?=$|[/!])',
              message:
                '请使用 text-title / text-body / text-meta / text-caption 语义字号',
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
      'better-tailwindcss/no-restricted-classes': 'off',
      'no-restricted-syntax': [
        'warn',
        {
          selector: 'Literal[value=/text-\\[[^\\]]+\\]/]',
          message:
            '请使用 text-title / text-body / text-meta / text-caption 语义字号，避免任意值字号',
        },
        {
          selector: 'TemplateElement[value.raw=/text-\\[[^\\]]+\\]/]',
          message:
            '请使用 text-title / text-body / text-meta / text-caption 语义字号，避免任意值字号',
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

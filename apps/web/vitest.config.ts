import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

import { defineConfig } from 'vitest/config'

// 刻意不复用 vite.config.ts：vitest.config.ts 存在时会完全取代它。
// 这里不带 define，IS_DESKTOP 才能在测试里用 vi.stubEnv 动态改；
// 构建侧该表达式被静态折叠为常量（已用产物对比验证）。
// alias 两处重复是有意为之，改一处时请同步另一处。
export default defineConfig({
  envDir: false,
  resolve: {
    alias: {
      'virtual:rum-renderer': createRequire(
        new URL('../desktop/package.json', import.meta.url),
      )
        .resolve('@arms/rum-electron/browser')
        .replace(/\.js$/, '.mjs'),
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['**/*.test.ts', '**/*.test.tsx'],
    setupFiles: ['./src/test/setup.ts'],
    restoreMocks: true,
  },
})

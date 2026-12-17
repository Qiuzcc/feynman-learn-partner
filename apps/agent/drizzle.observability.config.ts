import { defineConfig } from 'drizzle-kit'

const url = process.env.OBSERVABILITY_DATABASE_URL?.trim()
if (!url) throw new Error('Missing OBSERVABILITY_DATABASE_URL')

// 观测表由 Mastra 创建，Studio 直接从数据库读取表结构。
export default defineConfig({
  dialect: 'postgresql',
  dbCredentials: { url },
})

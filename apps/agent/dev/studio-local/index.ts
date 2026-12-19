import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseEnv } from 'node:util'
import { Pool } from 'pg'
import { createLocalStudio } from './service'

// mastra dev 会切换工作目录。按启动脚本传入的项目根目录定位文件，只取观测库地址。
const envFile = resolve(
  process.env.STUDIO_PROJECT_ROOT!,
  process.env.DEV_ENV_FILE || '.env',
)
const connectionString =
  process.env.OBSERVABILITY_DATABASE_URL?.trim() ||
  parseEnv(readFileSync(envFile, 'utf8')).OBSERVABILITY_DATABASE_URL?.trim()
if (!connectionString) throw new Error('Missing OBSERVABILITY_DATABASE_URL')

export const mastra = createLocalStudio(new Pool({ connectionString, max: 5 }))

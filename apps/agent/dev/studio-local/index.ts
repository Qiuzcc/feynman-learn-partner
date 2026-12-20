import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseEnv } from 'node:util'
import { Pool } from 'pg'
import { createLocalStudio } from './service'

// mastra dev 会切换工作目录。按启动脚本传入的项目根目录定位文件，只取目标库地址。
const envFile = resolve(
  process.env.STUDIO_PROJECT_ROOT!,
  process.env.DEV_ENV_FILE || '.env',
)
const target = process.env.STUDIO_TARGET
if (target !== 'app' && target !== 'obs')
  throw new Error('Invalid STUDIO_TARGET')
const key = target === 'app' ? 'DATABASE_URL' : 'OBSERVABILITY_DATABASE_URL'
const connectionString =
  process.env[key]?.trim() ||
  parseEnv(readFileSync(envFile, 'utf8'))[key]?.trim()
if (!connectionString) throw new Error(`Missing ${key}`)

const pool = new Pool({
  connectionString,
  max: 5,
  options: '-c default_transaction_read_only=on',
})
export const mastra = createLocalStudio(target, pool)

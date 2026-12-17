import { createDatabasePools } from '../db/pools'
import { promptFirstUser } from '../identity-validation/first-user'
import { readBackendConfig } from '../config/env'

async function main() {
  if (
    !process.stdin.isTTY ||
    !process.stdout.isTTY ||
    process.argv.length !== 2
  )
    throw new Error('TTY')
  const config = readBackendConfig(process.env)
  if (config.registrationOpen) throw new Error('registration')
  const pools = createDatabasePools(process.env)
  try {
    await promptFirstUser(pools.appPool, config)
  } finally {
    await pools.close()
  }
}
main().catch(() => {
  console.error(
    '初始化失败，请确认通过 TTY 无参数执行、已关闭注册、配置有效且尚无账户',
  )
  process.exitCode = 1
})

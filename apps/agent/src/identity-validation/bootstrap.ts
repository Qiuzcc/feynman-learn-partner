import { randomBytes } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { prepareIdentityDatabase } from '../../tests/helpers/postgres'
import { promptFirstUser } from './first-user'

async function main() {
  if (
    !process.stdin.isTTY ||
    process.argv.length !== 2 ||
    (process.env.REGISTRATION_OPEN && process.env.REGISTRATION_OPEN !== 'false')
  )
    throw new Error('需要关闭注册并交互运行')
  const pools = await prepareIdentityDatabase()
  try {
    await promptFirstUser(pools.appPool, {
      baseURL: 'http://127.0.0.1',
      origins: [],
      secret: randomBytes(32).toString('hex'),
    })
  } finally {
    await pools.close()
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch(() => {
    console.error('初始化失败，请检查终端、注册开关、账户与测试库状态')
    process.exitCode = 1
  })
}

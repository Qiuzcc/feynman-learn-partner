import { randomBytes } from 'node:crypto'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { pathToFileURL } from 'node:url'
import { drizzle } from 'drizzle-orm/node-postgres'
import { sql } from 'drizzle-orm'
import { user } from '../db/schema'
import { prepareIdentityDatabase } from '../db/test-postgres'
import { createAuth, type AuthOptions, type Pools } from './auth'

export async function bootstrapFirstUser(
  pool: Pools['appPool'],
  options: Omit<AuthOptions, 'db'>,
  input: { email: string; name: string; password: string },
): Promise<void> {
  if (options.registrationOpen) throw new Error('注册开放时禁止初始化')
  await drizzle(pool).transaction(async tx => {
    await tx.execute(sql`lock table ${user} in share row exclusive mode`)
    if ((await tx.select({ id: user.id }).from(user).limit(1)).length)
      throw new Error('已有账户')
    const auth = createAuth(
      { ...options, db: tx, registrationOpen: true },
      false,
    )
    await auth.api.signUpEmail({ body: input })
  })
}

async function main() {
  if (
    !process.stdin.isTTY ||
    process.argv.length !== 2 ||
    (process.env.REGISTRATION_OPEN && process.env.REGISTRATION_OPEN !== 'false')
  )
    throw new Error('需要关闭注册并交互运行')
  const pools = await prepareIdentityDatabase()
  let muted = false
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!muted) process.stdout.write(chunk)
      done()
    },
  })
  const rl = createInterface({ input: process.stdin, output, terminal: true })
  try {
    const email = await rl.question('邮箱：')
    const name = await rl.question('昵称：')
    process.stdout.write('密码：')
    muted = true
    const password = await rl.question('')
    await bootstrapFirstUser(
      pools.appPool,
      {
        baseURL: 'http://127.0.0.1',
        origins: [],
        secret: randomBytes(32).toString('hex'),
      },
      { email, name, password },
    )
    console.log('\n首账户已创建')
  } finally {
    rl.close()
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

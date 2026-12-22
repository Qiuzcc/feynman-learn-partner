import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { withProject, settings, setup, root, docker } from './fixture.mjs'

const url = 'http://127.0.0.1:8080'
function command(project, action, folder) {
  const env = { ...project.env, SELFHOST_ENV_FILE: project.config }
  return execFileSync(
    'sh',
    ['docker/selfhost/' + action + '.sh', project.name, folder],
    {
      cwd: root,
      env,
      encoding: 'utf8',
      stdio: 'pipe',
      maxBuffer: 32 * 1024 * 1024,
    },
  )
}
function sql(p, role, query) {
  return p.compose(
    'exec',
    '-T',
    'postgres',
    'psql',
    '-At',
    '-v',
    'ON_ERROR_STOP=1',
    '-U',
    role,
    '-d',
    role,
    '-c',
    query,
  )
}
async function client(p, signup = false, email = 'first@example.com') {
  const base = 'http://' + p.compose('port', 'web', '8080')
  const credentials = {
    email,
    name: 'Synthetic',
    password: 'local-synthetic-only',
  }
  let cookie = '',
    user = ''
  async function call(
    path,
    body,
    status = 200,
    method = body ? 'POST' : 'GET',
    version,
  ) {
    const res = await fetch(base + path, {
      method,
      headers: {
        origin: url,
        cookie,
        'content-type': 'application/json',
        ...(user && { 'X-Expected-User-Id': user }),
        ...(version == null ? {} : { 'If-Match': '"' + version + '"' }),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    assert.equal(res.status, status, path)
    if (res.headers.has('set-cookie'))
      cookie = res.headers
        .getSetCookie()
        .map(c => c.split(';')[0])
        .join('; ')
    return res.headers.get('content-type')?.includes('json')
      ? res.json()
      : res.text()
  }
  const auth = await call(
    '/auth/' + (signup ? 'sign-up' : 'sign-in') + '/email',
    credentials,
  )
  user = auth.user.id
  return { user, call, cookie }
}
const chat = id => ({
  messages: [
    {
      id: crypto.randomUUID(),
      role: 'user',
      parts: [{ type: 'text', text: 'recovery-message' }],
    },
  ],
  memory: { thread: id },
})
async function seed(p) {
  const { call, cookie } = await client(p, true)
  await client(p, true, 'second@example.com')
  const version = (await call('/settings')).version
  const result = await call(
    '/settings/models',
    {
      providerId: 'local',
      providerName: 'local',
      baseUrl: 'http://provider:4112/v1',
      apiKey: 'synthetic-model',
      models: [
        {
          modelId: 'test',
          contextWindow: 200000,
          reasoningLevels: ['high'],
        },
      ],
    },
    200,
    'POST',
    version,
  )
  const defaults = await call(
    '/settings/conversation-defaults',
    { modelEntryId: result.models[0].id, contextUsageLimit: 200000 },
    200,
    'PUT',
    result.version,
  )
  await call(
    '/settings/web-search',
    { apiKey: 'synthetic-search' },
    200,
    'PUT',
    defaults.version,
  )
  const id = (await call('/conversations', {}, 201)).conversation.id
  assert.match(await call('/chat/personalAssistant', chat(id)), /text-delta/)
  const { runId } = await call('/knowledge-docs/runs', { threadId: id }, 201)
  const run = '/knowledge-docs/runs/' + runId
  let documentId
  for (const stage of ['outline', 'document', 'saved']) {
    for (let attempt = 0; ; attempt++) {
      const state = (await call(run)).run
      if (
        state.stage === stage &&
        state.status === (stage === 'saved' ? 'success' : 'suspended')
      ) {
        if (stage === 'saved') documentId = state.result.documentId
        else await call(run + '/resume', { [stage]: 'synthetic-' + stage }, 202)
        break
      }
      assert.ok(attempt < 120, stage)
      await delay(200)
    }
  }
  sql(
    p,
    'feynman_observability',
    'CREATE TABLE public.recovery_marker AS SELECT 42 AS value',
  )
  return { cookie, id, documentId }
}
test('同卷重建、拒绝错误目标和损坏备份、新卷恢复后旧会话失效', t =>
  withProject(t, async source =>
    withProject(t, async target => {
      const data = settings({
        BACKEND_REGISTRATION_OPEN: 'true',
        BACKEND_OBSERVABILITY_ENABLED: 'true',
      })
      for (const p of [source, target]) {
        setup(
          p,
          p === source
            ? {
                ...data,
                BACKEND_PUBLIC_MODEL_PROVIDER: 'deepseek',
                BACKEND_PUBLIC_MODEL_ID: 'deepseek-flash',
                BACKEND_PUBLIC_MODEL_API_KEY: 'synthetic-only',
              }
            : data,
        )
        p.files.push(join(root, 'docker/selfhost/tests/compose.smoke.yaml'))
      }
      const dir = join(source.dir, 'backup')
      const backup = () => command(source, 'backup', dir)
      const restore = () => command(target, 'restore', dir)
      const up = p => p.compose('up', '--build', '-d', '--wait')
      const volume = p =>
        docker(
          'inspect',
          '--format',
          '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}',
          p.compose('ps', '-q', 'postgres'),
        )
      const session = async (p, cookie) =>
        (
          await fetch(
            'http://' + p.compose('port', 'web', '8080') + '/identity',
            { headers: { cookie, origin: url } },
          )
        ).status
      up(source)
      const { cookie, id, documentId } = await seed(source)
      const guest = await fetch(
        'http://' + source.compose('port', 'web', '8080') + '/guest-sessions',
        {
          method: 'POST',
          headers: { origin: url, 'content-type': 'application/json' },
          body: JSON.stringify({ intent: 'knowledge' }),
        },
      )
      assert.equal(guest.status, 201)
      assert.equal((await guest.json()).kind, 'anonymous')
      const guestCookie = guest.headers
        .getSetCookie()
        .map(line => line.split(';')[0])
        .join('; ')
      assert.equal(await session(source, guestCookie), 200)
      const pg = source.compose('ps', '-q', 'postgres')
      const original = volume(source)
      source.compose('up', '--force-recreate', '-d', '--wait')
      assert.notEqual(source.compose('ps', '-q', 'postgres'), pg)
      assert.equal(volume(source), original)
      assert.equal(await session(source, cookie), 200)
      assert.throws(backup, /stop/)
      source.compose('stop', 'web', 'agent')
      const originalConfig = readFileSync(source.config, 'utf8')
      writeFileSync(
        source.config,
        originalConfig.replace(data.BACKEND_SECRET, settings().BACKEND_SECRET),
      )
      assert.throws(backup, /mismatch/)
      writeFileSync(source.config, originalConfig)
      backup()
      assert.throws(() => command(source, 'restore', dir), /existing/)
      const dump = join(dir, 'feynman_app.dump')
      renameSync(dump, dump + '.bak')
      assert.throws(restore, /missing/)
      writeFileSync(dump, 'broken')
      assert.throws(restore, /checksum/)
      writeFileSync(dump, readFileSync(join(dir, 'feynman_observability.dump')))
      assert.throws(restore, /checksum/)
      renameSync(dump + '.bak', dump)
      const config = readFileSync(target.config, 'utf8')
      writeFileSync(
        target.config,
        config.replace(
          data.BACKEND_ENCRYPTION_KEY,
          settings().BACKEND_ENCRYPTION_KEY,
        ),
      )
      assert.throws(restore, /mismatch/)
      assert.throws(() => docker('volume', 'inspect', target.name + '_pgdata'))
      writeFileSync(target.config, config)
      restore()
      assert.throws(restore, /existing/)
      assert.notEqual(volume(target), original)
      assert.equal(target.compose('ps', '-q', 'web', 'agent'), '')
      up(target)
      assert.equal(await session(target, cookie), 401)
      assert.equal(await session(target, guestCookie), 401)
      for (const p of [target, source]) {
        if (p === source) up(source)
        assert.equal(
          sql(
            p,
            'feynman_observability',
            'SELECT value FROM public.recovery_marker',
          ),
          '42',
        )
        assert.equal(
          sql(
            p,
            'feynman_app',
            'SELECT count(*) FROM auth."user" WHERE NOT is_anonymous',
          ),
          '2',
        )
        assert.equal(
          sql(
            p,
            'feynman_app',
            "SELECT count(*) FROM app.model_connections WHERE credential_source='public' AND encrypted_api_key IS NULL",
          ),
          '1',
        )
        const { call } = await client(p)
        const version = (await call('/settings')).version
        await call('/settings/web-search', { apiKey: '' }, 200, 'PUT', version)
        assert.equal(
          JSON.parse(
            p.compose(
              'exec',
              '-T',
              'provider',
              'node',
              '-e',
              "fetch('http://127.0.0.1:4113').then(r=>r.text()).then(console.log)",
            ),
          ).restoredSearch,
          true,
        )
        assert.match(
          JSON.stringify(
            await call('/knowledge-docs/' + documentId + '/visit', {}),
          ),
          /synthetic-document/,
        )
        assert.match(
          JSON.stringify(
            await call('/conversations/' + id + '/messages?limit=50'),
          ),
          /recovery-message/,
        )
        assert.match(
          await call('/chat/personalAssistant', chat(id)),
          /text-delta/,
        )
        await call('/conversations', {}, 201)
      }
    }),
  ))

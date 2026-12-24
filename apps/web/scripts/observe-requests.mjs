import assert from 'node:assert/strict'

export function observeRequests(page) {
  const requests = new Map(),
    responses = new Map()
  const key = r => r.method() + ' ' + new URL(r.url()).pathname
  const request = r => requests.set(key(r), (requests.get(key(r)) ?? 0) + 1)
  const response = r => {
    const id = key(r.request())
    if (!responses.has(id)) responses.set(id, [])
    responses.get(id).push(r.status())
  }
  page.on('request', request)
  page.on('response', response)
  const count = (method, path) => requests.get(method + ' ' + path) ?? 0
  return {
    count,
    verify(method, path, expected) {
      const id = method + ' ' + path
      const statuses = responses.get(id) ?? []
      assert.equal(
        count(method, path),
        expected,
        id + ' responses ' + statuses.join(','),
      )
      assert.equal(statuses.length, expected, id + ' response count')
      assert.ok(
        statuses.every(s => s >= 200 && s < 300),
        id + ' status ' + statuses.join(','),
      )
    },
    dispose() {
      page.off('request', request)
      page.off('response', response)
    },
  }
}

export async function checkWelcomeDraft(page, requests) {
  const prompt = page
    .getByRole('group', { name: '推荐问题' })
    .getByRole('button')
    .first()
  const input = page.getByLabel('消息输入框')
  const expected = await prompt.textContent()
  const paths = [
    '/guest-sessions',
    '/conversations',
    '/chat/personalAssistant',
    '/suggestions/welcome',
  ]
  const counts = () => paths.map(path => requests.count('POST', path))
  const before = counts()
  await prompt.click()
  await input.evaluate(el => {
    if (document.activeElement !== el) throw Error('点击推荐未聚焦输入框')
  })
  assert.equal(await input.inputValue(), expected)
  await input.fill('')
  await prompt.waitFor()
  assert.deepEqual(counts(), before)
}

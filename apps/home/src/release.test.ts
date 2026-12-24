// @vitest-environment jsdom
import { it, expect } from 'vitest'
import { renderRelease } from './release'
const repo = 'https://github.com/Qiuzcc/feynman-learn-partner/releases'
const valid = {
  version: '1.0',
  platform: 'macOS',
  arch: 'arm64',
  url: repo + '/download/v1.0/product.dmg',
}
it.each([
  null,
  { ...valid, version: ' ' },
  { ...valid, arch: '' },
  ...[
    'https://example.org/file.dmg',
    repo + '/download/v1/../../x',
    repo,
    repo + '/download/v1/',
  ].map(url => ({ ...valid, url })),
])('unavailable release %j', value => {
  document.body.innerHTML = renderRelease(value)
  expect(document.links).toHaveLength(1)
  expect(document.links[0]?.href).toBe(repo)
})
it('links the verified asset and escapes text', () => {
  document.body.innerHTML = renderRelease({ ...valid, platform: 'macOS <i>' })
  expect(document.links[0]?.href).toBe(valid.url)
  expect(document.querySelector('i')).toBeNull()
  for (const value of ['macOS <i>', valid.arch, valid.version])
    expect(document.body.textContent).toContain(value)
})

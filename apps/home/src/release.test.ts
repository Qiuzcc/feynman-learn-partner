// @vitest-environment jsdom
import { it, expect } from 'vitest'
import { release, renderRelease } from './release'
const repo = 'https://github.com/Qiuzcc/feynman-learn-partner/releases'
it('offers desktop downloads on GitHub Releases by default', () => {
  document.body.innerHTML = renderRelease(release)
  const link = document.links[0]
  expect(link?.href).toBe(repo)
  expect(link?.textContent).toContain('下载桌面端')
  expect(link?.target).toBe('_blank')
  expect(link?.relList.contains('noopener')).toBe(true)
  expect(document.body.textContent).not.toContain('暂未发布')
})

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

import { execFileSync } from 'node:child_process'
import { constants, cpSync, existsSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'
import electron from 'electron'
import runtime from 'electron/package.json' with { type: 'json' }
import metadata from '../package.json' with { type: 'json' }

// Dock 从应用包读取名称。保留 Electron 可执行文件名，让开发模式仍能加载本地项目。
export function macDevExecutable(cache) {
  const { productName } = metadata
  const dir = join(cache, runtime.version, process.arch)
  const bundle = join(dir, productName + '.app')
  const executable = join(bundle, 'Contents/MacOS/Electron')
  if (existsSync(executable)) return executable

  const staging = join(dir, 'staging-' + process.pid)
  cpSync(resolve(electron, '../../..'), staging, {
    recursive: true,
    verbatimSymlinks: true,
    mode: constants.COPYFILE_FICLONE,
  })
  const plist = join(staging, 'Contents/Info.plist')
  for (const key of ['CFBundleName', 'CFBundleDisplayName']) {
    execFileSync('plutil', ['-replace', key, '-string', productName, plist])
  }
  execFileSync('plutil', [
    '-replace',
    'CFBundleIdentifier',
    '-string',
    'com.example.feynman-learn-partner.dev',
    plist,
  ])
  renameSync(staging, bundle)
  return executable
}

if (import.meta.main) {
  if (process.platform === 'darwin') {
    const executable = macDevExecutable(
      resolve(import.meta.dirname, '../node_modules/.cache/desktop'),
    )
    process.execve(
      executable,
      [executable, ...process.argv.slice(2)],
      process.env,
    )
  } else {
    await import('electron/cli.js')
  }
}

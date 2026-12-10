import { spawn } from 'node:child_process'
import { dirname } from 'node:path'

/**
 * 在系统文件管理器中定位文件：macOS 用 Finder，Windows 用资源管理器，
 * 其他平台退化为打开所在目录。
 */
export function revealInFileManager(filePath: string): void {
  const [command, args] =
    process.platform === 'darwin'
      ? ['open', ['-R', filePath]]
      : process.platform === 'win32'
        ? ['explorer', [`/select,${filePath}`]]
        : ['xdg-open', [dirname(filePath)]]

  const child = spawn(command, args, { detached: true, stdio: 'ignore' })
  child.unref()
}

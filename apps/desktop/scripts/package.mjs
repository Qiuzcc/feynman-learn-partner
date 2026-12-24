import { resolve } from 'node:path'
import { readSelfhostConfig } from './package-config.mjs'
import { buildPackage } from './package-build.mjs'

if (import.meta.main && process.argv.length > 2)
  throw Error('本地只支持自托管打包，无需参数')
await buildPackage(readSelfhostConfig(resolve(import.meta.dirname, '../../..')))

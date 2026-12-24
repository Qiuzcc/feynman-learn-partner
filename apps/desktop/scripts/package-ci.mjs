import { readCloudConfig } from './package-config.mjs'
import { buildPackage } from './package-build.mjs'

if (process.env.GITHUB_ACTIONS !== 'true')
  throw Error('官方包仅支持 GitHub Actions')
await buildPackage(readCloudConfig(process.env))

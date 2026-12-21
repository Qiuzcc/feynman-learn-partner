import { runBackendCli } from '../src/main'
import { mountApiDocs } from './api-docs'

runBackendCli({ mountApiDocs, cookiePrefix: 'feynman-dev' })

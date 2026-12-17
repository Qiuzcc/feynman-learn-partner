import { createServer } from 'node:http'
import { startProviders } from './providers.ts'
const providers = await startProviders('0.0.0.0', 4112)
providers.setChunkDelay(450)
createServer((req, res) =>
  res.end(
    JSON.stringify({
      aborted: providers.abortedStreams,
      active: providers.active,
      restoredSearch: providers.calls.some(
        call =>
          call.path === '/v1/tools/search' &&
          call.authorization === 'Bearer synthetic-search',
      ),
    }),
  ),
).listen(4113)

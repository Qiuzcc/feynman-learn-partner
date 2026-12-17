import { createServer } from 'node:http'
import { startProviders } from './providers.ts'
const providers = await startProviders('0.0.0.0', 4112)
providers.setChunkDelay(450)
createServer((req, res) =>
  res.end(
    JSON.stringify({
      aborted: providers.abortedStreams,
      active: providers.active,
    }),
  ),
).listen(4113)

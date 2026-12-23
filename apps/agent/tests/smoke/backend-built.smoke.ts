import { probeEntry } from '../helpers/entry-probe'

await probeEntry('built')
await probeEntry('bootstrap')
console.log('Built backend passed')

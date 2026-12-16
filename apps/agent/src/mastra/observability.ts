import {
  MastraStorageExporter,
  Observability,
  SensitiveDataFilter,
} from '@mastra/observability'

const SENSITIVE_FIELDS = [
  'password',
  'token',
  'secret',
  'key',
  'apikey',
  'auth',
  'authorization',
  'bearer',
  'bearertoken',
  'jwt',
  'credential',
  'clientsecret',
  'privatekey',
  'refresh',
  'ssn',
  'accesstoken',
  'refreshtoken',
  'authtoken',
  'websearchapikey',
  'xapikey',
  'providerapikey',
  'connectionapikey',
  'openiapikey',
  'deepseekapikey',
  'runtime-api-key',
]

export function createObservability(): Observability {
  return new Observability({
    configs: {
      default: {
        serviceName: 'feynman-learn-partner-agent',
        sampling: { type: 'always' },
        exporters: [new MastraStorageExporter()],
        spanOutputProcessors: [
          new SensitiveDataFilter({ sensitiveFields: SENSITIVE_FIELDS }),
        ],
      },
    },
  })
}

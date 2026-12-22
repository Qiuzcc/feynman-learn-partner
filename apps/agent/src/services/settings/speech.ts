import { PublicServiceError } from '../guest/errors'
import { openServiceKey } from './bailian-credentials'
import { workspace, speechInput } from '../../schemas/settings'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type {
  SpeechSettingsResponse,
  SpeechProvider,
} from '../../schemas/settings'
import type { Owner } from '../../auth/identity'
import type { BackendPools } from '../../db/pools'
import { speechSettings, userSettings } from '../../db/schema'
import type { createCredentials, Scope } from './credentials'
import { SettingsError, type SpeechConfig } from './settings-types'
import { SPEECH_PROVIDER_PRESETS } from './speech-provider-presets'

type Database = BackendPools['db']
type Credentials = ReturnType<typeof createCredentials>
const { bailian, volcengine } = SPEECH_PROVIDER_PRESETS

function scope(userId: string, provider: SpeechProvider): Scope {
  return { userId, purpose: 'speech', id: provider }
}

function summary(
  {
    displayName,
    modelLabel,
    apiKeyUrl,
    docsUrl,
  }: typeof bailian | typeof volcengine,
  configured: boolean,
) {
  return { displayName, modelLabel, apiKeyUrl, docsUrl, configured }
}

export async function readSpeechSettings(
  db: Pick<Database, 'select'>,
  userId: string,
): Promise<SpeechSettingsResponse> {
  const rows = await db
    .select({
      version: userSettings.version,
      active: userSettings.activeSpeechProvider,
      provider: speechSettings.provider,
      workspaceId: speechSettings.workspaceId,
      status: speechSettings.status,
      lastTestedAt: speechSettings.lastTestedAt,
      lastError: speechSettings.lastError,
    })
    .from(userSettings)
    .leftJoin(speechSettings, eq(speechSettings.userId, userSettings.userId))
    .where(eq(userSettings.userId, userId))
  const testStatus = (row: (typeof rows)[number] | undefined) =>
    row
      ? {
          status: (row.status ?? 'untested') as
            'untested' | 'connected' | 'error',
          lastTestedAt: row.lastTestedAt?.toISOString() ?? null,
          lastError: row.lastError,
        }
      : {}
  const ali = rows.find(row => row.provider === bailian.provider)
  const volc = rows.find(row => row.provider === volcengine.provider)
  return {
    version: rows[0]?.version ?? 0,
    active: rows[0]?.active ?? null,
    providers: [
      {
        ...summary(bailian, Boolean(ali)),
        ...testStatus(ali),
        provider: bailian.provider,
        workspaceId: ali?.workspaceId ?? null,
      },
      {
        ...summary(volcengine, Boolean(volc)),
        ...testStatus(volc),
        provider: volcengine.provider,
      },
    ],
  }
}

export function speechConfig(
  provider: SpeechProvider,
  apiKey: string,
  workspaceId: string | null | undefined,
): SpeechConfig {
  if (
    provider === bailian.provider &&
    workspaceId &&
    workspace.safeParse(workspaceId).success
  ) {
    return {
      provider,
      apiKey,
      workspaceId,
      model: bailian.model,
      auth: bailian.auth,
      endpoint: bailian.endpoint.replace('{workspaceId}', workspaceId),
    }
  }
  if (provider === volcengine.provider) {
    return {
      provider,
      apiKey,
      resourceId: volcengine.resourceId,
      model: volcengine.model,
      auth: volcengine.auth,
      endpoint: volcengine.endpoint,
    }
  }
  throw new SettingsError(409, 'Invalid speech configuration')
}

export async function prepareSpeechSettings(
  db: Pick<Database, 'select'>,
  credentials: Credentials,
  userId: string,
  version: number,
  input: z.infer<typeof speechInput>,
) {
  const { provider } = input
  const [row] = await db
    .select({ version: userSettings.version, setting: speechSettings })
    .from(userSettings)
    .leftJoin(
      speechSettings,
      and(
        eq(speechSettings.userId, userSettings.userId),
        eq(speechSettings.provider, provider),
      ),
    )
    .where(eq(userSettings.userId, userId))
  if ((row?.version ?? 0) !== version)
    throw new SettingsError(409, 'Settings version conflict')
  const previous = row?.setting
  const key =
    input.apiKey ||
    (previous &&
      (await openServiceKey(
        db,
        credentials,
        scope(userId, provider),
        previous,
      )))
  if (!key) throw new SettingsError(400, 'API key is required')
  const workspaceId =
    input.provider === bailian.provider
      ? (input.workspaceId ?? previous?.workspaceId)
      : null
  if (provider === bailian.provider && !workspaceId)
    throw new SettingsError(400, 'Workspace ID is required')
  if (
    provider === 'bailian' &&
    (/^sk-sp-/i.test(key) ||
      (!input.apiKey &&
        previous?.bailianCredentialId &&
        previous.workspaceId !== workspaceId))
  )
    throw new SettingsError(400, 'Invalid Bailian credential or workspace')
  return {
    ...speechConfig(provider, key, workspaceId),
    bailianCredentialId: input.apiKey
      ? null
      : (previous?.bailianCredentialId ?? null),
  }
}

export async function writeSpeechSettings(
  tx: Pick<Database, 'insert' | 'update'>,
  credentials: Credentials,
  userId: string,
  config: SpeechConfig & { bailianCredentialId?: string | null },
  activate = true,
) {
  const { provider } = config
  const values = {
    bailianCredentialId: config.bailianCredentialId ?? null,
    status: 'connected',
    lastError: null,
    lastTestedAt: new Date(),
    encryptedApiKey: config.bailianCredentialId
      ? null
      : credentials.seal(scope(userId, provider), config.apiKey),
    workspaceId:
      config.provider === bailian.provider ? config.workspaceId : null,
  }
  await tx
    .insert(speechSettings)
    .values({ userId, provider, ...values })
    .onConflictDoUpdate({
      target: [speechSettings.userId, speechSettings.provider],
      set: values,
    })
  if (activate)
    await tx
      .update(userSettings)
      .set({ activeSpeechProvider: provider })
      .where(eq(userSettings.userId, userId))
}

export function createSpeechResolver({
  publicServices,
  db,
  credentials,
}: {
  db: Database
  publicServices?:
    import('../../config/public-services').PublicServices | undefined
  credentials: Credentials
}) {
  return async function resolveSpeech({
    userId,
    kind,
  }: Owner): Promise<SpeechConfig> {
    if (kind === 'anonymous') {
      if (!publicServices?.speech) throw new PublicServiceError('speech')
      return publicServices.speech
    }
    const [row] = await db
      .select({ setting: speechSettings })
      .from(userSettings)
      .innerJoin(
        speechSettings,
        and(
          eq(speechSettings.userId, userSettings.userId),
          eq(speechSettings.provider, userSettings.activeSpeechProvider),
        ),
      )
      .where(eq(userSettings.userId, userId))
    const setting = row?.setting
    if (!setting)
      throw new SettingsError(409, 'Speech service is not configured')
    const key = await openServiceKey(
      db,
      credentials,
      scope(userId, setting.provider),
      setting,
    )
    return speechConfig(setting.provider, key, setting.workspaceId)
  }
}

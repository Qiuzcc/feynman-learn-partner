import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type {
  SpeechSettingsResponse,
  SpeechProvider,
} from '@feynman-learn-partner/contracts'
import type { Owner } from '../../auth/identity'
import type { BackendPools } from '../../db/pools'
import { speechSettings, userSettings } from '../../db/schema'
import type { createCredentials, Scope } from './credentials'
import { SettingsError, type SpeechConfig } from './settings-types'
import { SPEECH_PROVIDER_PRESETS } from './speech-provider-presets'

type Database = BackendPools['db']
type Credentials = ReturnType<typeof createCredentials>
const { bailian, volcengine } = SPEECH_PROVIDER_PRESETS

const workspace = z
  .string()
  .regex(/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/)
const apiKey = z
  .string()
  .trim()
  .max(4096)
  .regex(/^[!-~]*$/)
  .optional()

export const speechInput = z.discriminatedUnion('provider', [
  z.strictObject({
    provider: z.literal(bailian.provider),
    apiKey,
    workspaceId: z.string().trim().pipe(workspace).optional(),
  }),
  z.strictObject({
    provider: z.literal(volcengine.provider),
    apiKey,
  }),
])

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
    })
    .from(userSettings)
    .leftJoin(speechSettings, eq(speechSettings.userId, userSettings.userId))
    .where(eq(userSettings.userId, userId))
  const ali = rows.find(row => row.provider === bailian.provider)
  const volc = rows.find(row => row.provider === volcengine.provider)
  return {
    version: rows[0]?.version ?? 0,
    active: rows[0]?.active ?? null,
    providers: [
      {
        ...summary(bailian, Boolean(ali)),
        provider: bailian.provider,
        workspaceId: ali?.workspaceId ?? null,
      },
      {
        ...summary(volcengine, Boolean(volc)),
        provider: volcengine.provider,
      },
    ],
  }
}

function speechConfig(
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
      credentials.open(scope(userId, provider), previous.encryptedApiKey))
  if (!key) throw new SettingsError(400, 'API key is required')
  const workspaceId =
    input.provider === bailian.provider
      ? (input.workspaceId ?? previous?.workspaceId)
      : null
  if (provider === bailian.provider && !workspaceId)
    throw new SettingsError(400, 'Workspace ID is required')
  return speechConfig(provider, key, workspaceId)
}

export async function writeSpeechSettings(
  tx: Pick<Database, 'insert' | 'update'>,
  credentials: Credentials,
  userId: string,
  config: SpeechConfig,
) {
  const { provider } = config
  const values = {
    encryptedApiKey: credentials.seal(scope(userId, provider), config.apiKey),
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
  await tx
    .update(userSettings)
    .set({ activeSpeechProvider: provider })
    .where(eq(userSettings.userId, userId))
}

export function createSpeechResolver({
  db,
  credentials,
}: {
  db: Database
  credentials: Credentials
}) {
  return async function resolveSpeech({
    userId,
  }: Owner): Promise<SpeechConfig> {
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
    const key = credentials.open(
      scope(userId, setting.provider),
      setting.encryptedApiKey,
    )
    return speechConfig(setting.provider, key, setting.workspaceId)
  }
}

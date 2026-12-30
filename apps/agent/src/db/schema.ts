import {
  date,
  boolean,
  bigint,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import type {
  AccessMode,
  KnowledgePoint,
  ReasoningLevel,
  SessionView,
} from '@feynman-learn-partner/contracts'
import type { SpeechProvider, WorkflowModels } from '../schemas/settings'
import { sql } from 'drizzle-orm'

export const app = pgSchema('app')
export const auth = pgSchema('auth')

const dates = () => ({
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
})

export const user = auth.table('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  isAnonymous: boolean('is_anonymous').notNull().default(false),
  emailVerified: boolean('email_verified').default(false).notNull(),
  image: text('image'),
  ...dates(),
})

export const session = auth.table(
  'session',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    token: text('token').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    ...dates(),
  },
  t => [index('session_user_idx').on(t.userId)],
)

export const account = auth.table(
  'account',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', {
      withTimezone: true,
    }),
    scope: text('scope'),
    password: text('password'),
    ...dates(),
  },
  t => [index('account_user_idx').on(t.userId)],
)

export const verification = auth.table(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    ...dates(),
  },
  t => [index('verification_identifier_idx').on(t.identifier)],
)

export const threadExecutions = app.table('thread_executions', {
  threadId: text('thread_id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  generation: bigint('generation', { mode: 'bigint' }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
})

export const bailianCredentials = app.table(
  'bailian_credentials',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    workspaceId: text('workspace_id').notNull(),
    encryptedApiKey: text('encrypted_api_key').notNull(),
    ...dates(),
  },
  t => [unique('bailian_id_owner').on(t.userId, t.id)],
)
export const modelConnections = app.table(
  'model_connections',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    providerId: text('provider_id').notNull(),
    providerName: text('provider_name').notNull(),
    baseUrl: text('base_url').notNull(),
    credentialSource: text('credential_source', {
      enum: ['personal', 'public'],
    })
      .notNull()
      .default('personal'),
    encryptedApiKey: text('encrypted_api_key'),
    bailianCredentialId: text('bailian_credential_id'),
    nonce: text('nonce'),
    ...dates(),
  },
  t => [
    foreignKey({
      name: 'model_bailian_owner_fk',
      columns: [t.userId, t.bailianCredentialId],
      foreignColumns: [bailianCredentials.userId, bailianCredentials.id],
    }),
    check(
      'model_credential_source',
      sql`(${t.credentialSource}='public' AND ${t.bailianCredentialId} IS NULL AND ${t.encryptedApiKey} IS NULL AND ${t.nonce} IS NULL) OR (${t.credentialSource}='personal' AND ((${t.bailianCredentialId} IS NULL AND ${t.encryptedApiKey} IS NOT NULL AND ${t.nonce} IS NOT NULL) OR (${t.bailianCredentialId} IS NOT NULL AND ${t.providerId}='bailian' AND ${t.encryptedApiKey} IS NULL AND ${t.nonce} IS NULL)))`,
    ),
    unique('model_connections_id_owner_unique').on(t.id, t.userId),
    unique('model_connections_owner_provider_url_unique').on(
      t.userId,
      t.providerId,
      t.baseUrl,
    ),
  ],
)

export const modelEntries = app.table(
  'model_entries',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    connectionId: text('connection_id').notNull(),
    providerId: text('provider_id').notNull(),
    providerName: text('provider_name').notNull(),
    baseUrl: text('base_url').notNull(),
    modelId: text('model_id').notNull(),
    displayName: text('display_name'),
    contextWindow: integer('context_window'),
    reasoningLevels: text('reasoning_levels').default('[]').notNull(),
    status: text('status').default('untested').notNull(),
    lastTestedAt: timestamp('last_tested_at', { withTimezone: true }),
    lastError: text('last_error'),
    ...dates(),
  },
  t => [
    unique('model_entries_id_owner_unique').on(t.id, t.userId),
    unique('model_entries_connection_model_unique').on(
      t.connectionId,
      t.modelId,
    ),
    index('model_entries_owner_idx').on(t.userId),
    foreignKey({
      columns: [t.connectionId, t.userId],
      foreignColumns: [modelConnections.id, modelConnections.userId],
      name: 'model_entries_connection_owner_fk',
    }),
  ],
)

export const speechSettings = app.table(
  'speech_settings',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    provider: text('provider').$type<SpeechProvider>().notNull(),
    encryptedApiKey: text('encrypted_api_key'),
    bailianCredentialId: text('bailian_credential_id'),
    workspaceId: text('workspace_id'),
    status: text('status').notNull().default('untested'),
    lastTestedAt: timestamp('last_tested_at', { withTimezone: true }),
    lastError: text('last_error'),
    ...dates(),
  },
  t => [
    foreignKey({
      name: 'speech_bailian_owner_fk',
      columns: [t.userId, t.bailianCredentialId],
      foreignColumns: [bailianCredentials.userId, bailianCredentials.id],
    }),
    check(
      'speech_credential_source',
      sql`(${t.bailianCredentialId} IS NULL AND ${t.encryptedApiKey} IS NOT NULL) OR (${t.bailianCredentialId} IS NOT NULL AND ${t.provider}='bailian' AND ${t.encryptedApiKey} IS NULL)`,
    ),
    primaryKey({ columns: [t.userId, t.provider] }),
  ],
)

export type SearchProvider = 'deepseek' | 'bailian' | 'volcengine'
export const webSearchSettings = app.table(
  'web_search_settings',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    provider: text('provider').$type<SearchProvider>().notNull(),
    encryptedApiKey: text('encrypted_api_key'),
    bailianCredentialId: text('bailian_credential_id'),
    nonce: text('nonce'),
    status: text('status').notNull().default('untested'),
    lastTestedAt: timestamp('last_tested_at', { withTimezone: true }),
    lastError: text('last_error'),
    ...dates(),
  },
  t => [
    foreignKey({
      name: 'search_bailian_owner_fk',
      columns: [t.userId, t.bailianCredentialId],
      foreignColumns: [bailianCredentials.userId, bailianCredentials.id],
    }),
    check(
      'search_credential_source',
      sql`(${t.bailianCredentialId} IS NULL AND ${t.encryptedApiKey} IS NOT NULL AND ${t.nonce} IS NOT NULL) OR (${t.bailianCredentialId} IS NOT NULL AND ${t.provider}='bailian' AND ${t.encryptedApiKey} IS NULL AND ${t.nonce} IS NULL)`,
    ),
    primaryKey({ columns: [t.userId, t.provider] }),
  ],
)
export const userSettings = app.table(
  'user_settings',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => user.id, { onDelete: 'cascade' }),
    workflowModels:
      jsonb('workflow_models').$type<
        Extract<WorkflowModels, { mode: 'custom' }>
      >(),
    defaultModelEntryId: text('default_model_entry_id'),
    defaultReasoningLevel: text(
      'default_reasoning_level',
    ).$type<ReasoningLevel>(),
    contextUsageLimit: integer('context_usage_limit').default(200000),
    activeSpeechProvider: text(
      'active_speech_provider',
    ).$type<SpeechProvider>(),
    activeWebSearchProvider: text(
      'active_web_search_provider',
    ).$type<SearchProvider>(),
    webSearchEncryptedApiKey: text('web_search_encrypted_api_key'),
    webSearchNonce: text('web_search_nonce'),
    webSearchStatus: text('web_search_status').default('untested').notNull(),
    webSearchLastTestedAt: timestamp('web_search_last_tested_at', {
      withTimezone: true,
    }),
    webSearchLastError: text('web_search_last_error'),
    version: integer('version').default(0).notNull(),
    ...dates(),
  },
  t => [
    foreignKey({
      columns: [t.userId, t.activeWebSearchProvider],
      foreignColumns: [webSearchSettings.userId, webSearchSettings.provider],
      name: 'user_settings_search_owner_fk',
    }),
    foreignKey({
      columns: [t.userId, t.activeSpeechProvider],
      foreignColumns: [speechSettings.userId, speechSettings.provider],
      name: 'user_settings_speech_owner_fk',
    }),
    foreignKey({
      columns: [t.defaultModelEntryId, t.userId],
      foreignColumns: [modelEntries.id, modelEntries.userId],
      name: 'user_settings_default_owner_fk',
    }),
    check(
      'user_settings_reasoning_check',
      sql`${t.defaultReasoningLevel} in ('none','low','medium','high','xhigh','max')`,
    ),
    check(
      'user_settings_context_check',
      sql`${t.contextUsageLimit} in (200000,400000,1000000)`,
    ),
  ],
)

export const knowledgeRuns = app.table(
  'knowledge_runs',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    threadId: text('thread_id').notNull(),
    anchorMessageId: text('anchor_message_id'),
    modelEntryId: text('model_entry_id'),
    connectionId: text('connection_id'),
    outlineReasoningLevel: text(
      'outline_reasoning_level',
    ).$type<ReasoningLevel>(),
    documentModelEntryId: text('document_model_entry_id'),
    documentConnectionId: text('document_connection_id'),
    documentReasoningLevel: text(
      'document_reasoning_level',
    ).$type<ReasoningLevel>(),
    status: text('status').notNull(),
    savedAt: timestamp('saved_at', { withTimezone: true }),
    blockedStage: text('blocked_stage'),
    blockedCode: text('blocked_code'),
    blockedService: text('blocked_service'),
    blockedScope: text('blocked_scope'),
    suspendedStep: text('suspended_step'),
    ...dates(),
  },
  t => [
    unique('knowledge_runs_id_owner_thread_unique').on(
      t.id,
      t.userId,
      t.threadId,
    ),
    foreignKey({
      columns: [t.documentModelEntryId, t.userId],
      foreignColumns: [modelEntries.id, modelEntries.userId],
      name: 'knowledge_runs_document_model_owner_fk',
    }),
    foreignKey({
      columns: [t.documentConnectionId, t.userId],
      foreignColumns: [modelConnections.id, modelConnections.userId],
      name: 'knowledge_runs_document_connection_owner_fk',
    }),
    check(
      'knowledge_runs_document_binding_check',
      sql`(${t.documentModelEntryId} is null) = (${t.documentConnectionId} is null)`,
    ),
    index('knowledge_runs_owner_thread_idx').on(t.userId, t.threadId),
    foreignKey({
      columns: [t.modelEntryId, t.userId],
      foreignColumns: [modelEntries.id, modelEntries.userId],
      name: 'knowledge_runs_model_owner_fk',
    }),
    foreignKey({
      columns: [t.connectionId, t.userId],
      foreignColumns: [modelConnections.id, modelConnections.userId],
      name: 'knowledge_runs_connection_owner_fk',
    }),
  ],
)

export const knowledgeDocuments = app.table(
  'knowledge_documents',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    sourceType: text('source_type', { enum: ['generated', 'imported'] })
      .default('generated')
      .notNull(),
    threadId: text('thread_id'),
    runId: text('run_id'),
    title: text('title').notNull(),
    content: text('content').notNull(),
    favorite: boolean('favorite').default(false).notNull(),
    ...dates(),
    lastAccessedAt: timestamp('last_accessed_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  t => [
    unique('knowledge_documents_run_owner_unique').on(t.runId, t.userId),
    index('knowledge_documents_owner_accessed_idx').on(
      t.userId,
      t.lastAccessedAt,
      t.id,
    ),
    index('knowledge_documents_owner_created_idx').on(
      t.userId,
      t.createdAt,
      t.id,
    ),
    foreignKey({
      columns: [t.runId, t.userId, t.threadId],
      foreignColumns: [
        knowledgeRuns.id,
        knowledgeRuns.userId,
        knowledgeRuns.threadId,
      ],
      name: 'knowledge_documents_run_owner_fk',
    }),
    check(
      'knowledge_documents_source_check',
      sql`(${t.sourceType} = 'generated' and ${t.threadId} is not null and ${t.runId} is not null)
        or (${t.sourceType} = 'imported' and ${t.threadId} is null and ${t.runId} is null)`,
    ),
    check(
      'knowledge_documents_content_length_check',
      sql`char_length(${t.content}) between 1 and 200000`,
    ),
  ],
)

export const retellingSessions = app.table(
  'retelling_sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    // 原文删除后，复述仍持有开始时的快照和文档标识。
    documentId: text('document_id').notNull(),
    title: text('title').notNull(),
    markdown: text('markdown').notNull(),
    contentVersion: text('content_version').notNull(),
    mode: text('mode').$type<AccessMode>().notNull(),
    status: text('status')
      .$type<SessionView['status']>()
      .default('draft')
      .notNull(),
    revision: integer('revision').default(0).notNull(),
    transcriptVersion: integer('transcript_version').default(0).notNull(),
    epoch: integer('epoch').default(0).notNull(),
    segmentNumber: integer('segment_number').default(0).notNull(),
    streamState: text('stream_state')
      .$type<SessionView['streamState']>()
      .default('idle')
      .notNull(),
    assessmentToken: text('assessment_token'),
    assessmentExpiresAt: timestamp('assessment_expires_at', {
      withTimezone: true,
    }),
    finalReportId: text('final_report_id'),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    memoryStatus: text('memory_status'),
    ...dates(),
  },
  t => [
    unique('retelling_sessions_id_owner_unique').on(t.id, t.userId),
    index('retelling_sessions_owner_status_idx').on(
      t.userId,
      t.status,
      t.updatedAt,
      t.id,
    ),
  ],
)

export const retellingSegments = app.table(
  'retelling_segments',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    sessionId: text('session_id').notNull(),
    number: integer('number').notNull(),
    text: text('text').notNull(),
    durationMs: bigint('duration_ms', { mode: 'number' }).notNull(),
    epoch: integer('epoch').notNull(),
    epochDurationMs: integer('epoch_duration_ms').notNull(),
    lastKey: integer('last_key').notNull(),
  },
  t => [
    unique('retelling_segments_session_order_unique').on(t.sessionId, t.number),
    foreignKey({
      columns: [t.sessionId, t.userId],
      foreignColumns: [retellingSessions.id, retellingSessions.userId],
      name: 'retelling_segments_session_owner_fk',
    }).onDelete('cascade'),
  ],
)

export const retellingReports = app.table(
  'retelling_reports',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    sessionId: text('session_id').notNull(),
    documentId: text('document_id').notNull(),
    contentVersion: text('content_version').notNull(),
    transcriptVersion: integer('transcript_version').notNull(),
    transcript: jsonb('transcript').$type<string[]>().notNull(),
    round: integer('round').notNull(),
    summary: text('summary').notNull(),
    changes: text('changes').notNull(),
    followUpQuestions: jsonb('follow_up_questions').$type<string[]>().notNull(),
    knowledgePoints: jsonb('knowledge_points')
      .$type<KnowledgePoint[]>()
      .notNull(),
    mastered: integer('mastered').notNull(),
    total: integer('total').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  t => [
    foreignKey({
      columns: [t.sessionId, t.userId],
      foreignColumns: [retellingSessions.id, retellingSessions.userId],
      name: 'retelling_reports_session_owner_fk',
    }).onDelete('cascade'),
    unique('retelling_reports_session_version_unique').on(
      t.sessionId,
      t.transcriptVersion,
    ),
    unique('retelling_reports_session_round_unique').on(t.sessionId, t.round),
    index('retelling_reports_document_version_idx').on(
      t.userId,
      t.documentId,
      t.contentVersion,
    ),
  ],
)

const instant = (name: string) => timestamp(name, { withTimezone: true })
export const guestWorkspaces = app.table(
  'guest_workspaces',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => user.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ['active', 'retired', 'deleting'] })
      .notNull()
      .default('active'),
    lastActiveAt: instant('last_active_at').notNull().defaultNow(),
    cleanupStage: text('cleanup_stage').notNull().default('pending'),
    retryAt: instant('retry_at'),
    leaseUntil: instant('lease_until'),
  },
  t => [
    index('guest_cleanup_idx').on(t.status, t.lastActiveAt),
    check('guest_status', sql`${t.status} in ('active','retired','deleting')`),
  ],
)

const businessDay = () => ({
  day: date('day').notNull(),
  service: text('service', { enum: ['model', 'search', 'speech'] }).notNull(),
})
export const publicUsageDaily = app.table(
  'public_usage_daily',
  {
    ...businessDay(),
    scope: text('scope', { enum: ['global', 'user'] }).notNull(),
    subject: text('subject').notNull(),
    reserved: integer('reserved').notNull().default(0),
    used: integer('used').notNull().default(0),
  },
  t => [
    primaryKey({ columns: [t.day, t.service, t.scope, t.subject] }),
    check(
      'daily_values',
      sql`${t.used}>=0 AND ${t.reserved}>=0 AND ${t.scope} in ('user','global') AND ${t.service} in ('model','search','speech')`,
    ),
  ],
)
export const publicUsageReservations = app.table(
  'public_usage_reservations',
  {
    ...businessDay(),
    callId: text('call_id').primaryKey(),
    userId: text('user_id').notNull(),
    units: integer('units').notNull(),
    used: integer('used').notNull().default(0),
    status: text('status', {
      enum: ['reserved', 'sent', 'settled', 'released'],
    })
      .notNull()
      .default('reserved'),
    expiresAt: instant('expires_at').notNull(),
  },
  t => [
    index('usage_expiry_idx').on(t.status, t.expiresAt),
    index('usage_owner_idx').on(t.userId),
    check(
      'reservation_values',
      sql`${t.units}>0 and ${t.used} between 0 and ${t.units} and ${t.status} in ('reserved','sent','settled','released') and ${t.service} in ('model','search','speech')`,
    ),
  ],
)

export const conversationFolders = app.table(
  'conversation_folders',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    ...dates(),
  },
  t => [
    unique().on(t.userId, t.id),
    uniqueIndex('conversation_folder_name').on(t.userId, sql`lower(${t.name})`),
    check(
      'conversation_folder_name_length',
      sql`char_length(${t.name}) between 1 and 40 and ${t.name}=btrim(${t.name})`,
    ),
  ],
)
export const conversationOrganization = app.table(
  'conversation_organization',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    threadId: text('thread_id').notNull(),
    folderId: text('folder_id'),
    pinnedAt: timestamp('pinned_at', { withTimezone: true }),
  },
  t => [
    primaryKey({ columns: [t.userId, t.threadId] }),
    foreignKey({
      name: 'conversation_folder_owner',
      columns: [t.userId, t.folderId],
      foreignColumns: [conversationFolders.userId, conversationFolders.id],
    }),
    index('conversation_by_folder').on(t.userId, t.folderId),
  ],
)

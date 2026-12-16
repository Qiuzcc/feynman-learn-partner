import { defineConfig } from 'drizzle-kit'
import config from './drizzle.config'
import { migrationUrl } from './src/db/migration-url'

export default defineConfig({
  ...config,
  dbCredentials: { url: migrationUrl(process.env.DATABASE_URL) },
})

CREATE TABLE "app"."bailian_credentials" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"workspace_id" text NOT NULL,
	"encrypted_api_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bailian_id_owner" UNIQUE("user_id","id")
);
--> statement-breakpoint
ALTER TABLE "app"."model_connections" ALTER COLUMN "encrypted_api_key" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."model_connections" ALTER COLUMN "nonce" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."speech_settings" ALTER COLUMN "encrypted_api_key" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."web_search_settings" ALTER COLUMN "encrypted_api_key" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."web_search_settings" ALTER COLUMN "nonce" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."model_connections" ADD COLUMN "bailian_credential_id" text;--> statement-breakpoint
ALTER TABLE "app"."speech_settings" ADD COLUMN "bailian_credential_id" text;--> statement-breakpoint
ALTER TABLE "app"."speech_settings" ADD COLUMN "status" text DEFAULT 'untested' NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."speech_settings" ADD COLUMN "last_tested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."speech_settings" ADD COLUMN "last_error" text;--> statement-breakpoint
ALTER TABLE "app"."web_search_settings" ADD COLUMN "bailian_credential_id" text;--> statement-breakpoint
ALTER TABLE "app"."bailian_credentials" ADD CONSTRAINT "bailian_credentials_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."model_connections" ADD CONSTRAINT "model_bailian_owner_fk" FOREIGN KEY ("user_id","bailian_credential_id") REFERENCES "app"."bailian_credentials"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."speech_settings" ADD CONSTRAINT "speech_bailian_owner_fk" FOREIGN KEY ("user_id","bailian_credential_id") REFERENCES "app"."bailian_credentials"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."web_search_settings" ADD CONSTRAINT "search_bailian_owner_fk" FOREIGN KEY ("user_id","bailian_credential_id") REFERENCES "app"."bailian_credentials"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."model_connections" ADD CONSTRAINT "model_credential_source" CHECK (("app"."model_connections"."bailian_credential_id" IS NULL AND "app"."model_connections"."encrypted_api_key" IS NOT NULL AND "app"."model_connections"."nonce" IS NOT NULL) OR ("app"."model_connections"."bailian_credential_id" IS NOT NULL AND "app"."model_connections"."provider_id"='bailian' AND "app"."model_connections"."encrypted_api_key" IS NULL AND "app"."model_connections"."nonce" IS NULL));--> statement-breakpoint
ALTER TABLE "app"."speech_settings" ADD CONSTRAINT "speech_credential_source" CHECK (("app"."speech_settings"."bailian_credential_id" IS NULL AND "app"."speech_settings"."encrypted_api_key" IS NOT NULL) OR ("app"."speech_settings"."bailian_credential_id" IS NOT NULL AND "app"."speech_settings"."provider"='bailian' AND "app"."speech_settings"."encrypted_api_key" IS NULL));--> statement-breakpoint
ALTER TABLE "app"."web_search_settings" ADD CONSTRAINT "search_credential_source" CHECK (("app"."web_search_settings"."bailian_credential_id" IS NULL AND "app"."web_search_settings"."encrypted_api_key" IS NOT NULL AND "app"."web_search_settings"."nonce" IS NOT NULL) OR ("app"."web_search_settings"."bailian_credential_id" IS NOT NULL AND "app"."web_search_settings"."provider"='bailian' AND "app"."web_search_settings"."encrypted_api_key" IS NULL AND "app"."web_search_settings"."nonce" IS NULL));
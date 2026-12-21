CREATE TABLE "app"."web_search_settings" (
	"user_id" text NOT NULL,
	"provider" text NOT NULL,
	"encrypted_api_key" text NOT NULL,
	"nonce" text NOT NULL,
	"status" text DEFAULT 'untested' NOT NULL,
	"last_tested_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "web_search_settings_user_id_provider_pk" PRIMARY KEY("user_id","provider")
);
--> statement-breakpoint
ALTER TABLE "app"."user_settings" ADD COLUMN "active_web_search_provider" text;--> statement-breakpoint
ALTER TABLE "app"."web_search_settings" ADD CONSTRAINT "web_search_settings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."user_settings" ADD CONSTRAINT "user_settings_search_owner_fk" FOREIGN KEY ("user_id","active_web_search_provider") REFERENCES "app"."web_search_settings"("user_id","provider") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
INSERT INTO app.web_search_settings (user_id, provider, encrypted_api_key, nonce, status, last_tested_at, last_error)
SELECT user_id, 'deepseek', web_search_encrypted_api_key,
       COALESCE(web_search_nonce, web_search_encrypted_api_key::jsonb->>'nonce'),
       web_search_status, web_search_last_tested_at, web_search_last_error
FROM app.user_settings WHERE web_search_encrypted_api_key IS NOT NULL
ON CONFLICT (user_id, provider) DO NOTHING;
--> statement-breakpoint
UPDATE app.user_settings SET active_web_search_provider='deepseek'
WHERE active_web_search_provider IS NULL AND web_search_encrypted_api_key IS NOT NULL;

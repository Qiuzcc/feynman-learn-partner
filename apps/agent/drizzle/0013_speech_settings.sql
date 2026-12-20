CREATE TABLE "app"."speech_settings" (
	"user_id" text NOT NULL,
	"provider" text NOT NULL,
	"encrypted_api_key" text NOT NULL,
	"workspace_id" text,
	"resource_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "speech_settings_user_id_provider_pk" PRIMARY KEY("user_id","provider")
);
--> statement-breakpoint
ALTER TABLE "app"."user_settings" ADD COLUMN "active_speech_provider" text;--> statement-breakpoint
ALTER TABLE "app"."speech_settings" ADD CONSTRAINT "speech_settings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."user_settings" ADD CONSTRAINT "user_settings_speech_owner_fk" FOREIGN KEY ("user_id","active_speech_provider") REFERENCES "app"."speech_settings"("user_id","provider") ON DELETE no action ON UPDATE no action;
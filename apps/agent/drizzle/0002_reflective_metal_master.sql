CREATE TABLE "app"."knowledge_documents" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"thread_id" text NOT NULL,
	"run_id" text NOT NULL,
	"title" text NOT NULL,
	"content" text NOT NULL,
	"favorite" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_accessed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "knowledge_documents_run_id_unique" UNIQUE("run_id"),
	CONSTRAINT "knowledge_documents_content_length_check" CHECK (char_length("app"."knowledge_documents"."content") between 1 and 200000)
);
--> statement-breakpoint
CREATE TABLE "app"."knowledge_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"thread_id" text NOT NULL,
	"anchor_message_id" text,
	"model_entry_id" text NOT NULL,
	"connection_id" text NOT NULL,
	"status" text NOT NULL,
	"suspended_step" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "knowledge_runs_id_owner_thread_unique" UNIQUE("id","user_id","thread_id")
);
--> statement-breakpoint
CREATE TABLE "app"."model_connections" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"provider_name" text NOT NULL,
	"base_url" text NOT NULL,
	"encrypted_api_key" text NOT NULL,
	"nonce" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "model_connections_id_owner_unique" UNIQUE("id","user_id"),
	CONSTRAINT "model_connections_owner_provider_url_unique" UNIQUE("user_id","provider_id","base_url")
);
--> statement-breakpoint
CREATE TABLE "app"."model_entries" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"connection_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"provider_name" text NOT NULL,
	"base_url" text NOT NULL,
	"model_id" text NOT NULL,
	"display_name" text,
	"context_window" integer,
	"reasoning_levels" text DEFAULT '[]' NOT NULL,
	"status" text DEFAULT 'untested' NOT NULL,
	"last_tested_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "model_entries_id_owner_unique" UNIQUE("id","user_id"),
	CONSTRAINT "model_entries_connection_model_unique" UNIQUE("connection_id","model_id")
);
--> statement-breakpoint
CREATE TABLE "app"."user_settings" (
	"user_id" text PRIMARY KEY NOT NULL,
	"default_model_entry_id" text,
	"default_reasoning_level" text DEFAULT 'standard' NOT NULL,
	"context_usage_limit" integer DEFAULT 200000,
	"web_search_encrypted_api_key" text,
	"web_search_nonce" text,
	"web_search_status" text DEFAULT 'untested' NOT NULL,
	"web_search_last_tested_at" timestamp with time zone,
	"web_search_last_error" text,
	"version" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_settings_reasoning_check" CHECK ("app"."user_settings"."default_reasoning_level" in ('off','standard','deep')),
	CONSTRAINT "user_settings_context_check" CHECK ("app"."user_settings"."context_usage_limit" in (200000,400000,1024000))
);
--> statement-breakpoint
ALTER TABLE "app"."knowledge_documents" ADD CONSTRAINT "knowledge_documents_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."knowledge_documents" ADD CONSTRAINT "knowledge_documents_run_owner_fk" FOREIGN KEY ("run_id","user_id","thread_id") REFERENCES "app"."knowledge_runs"("id","user_id","thread_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."knowledge_runs" ADD CONSTRAINT "knowledge_runs_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."knowledge_runs" ADD CONSTRAINT "knowledge_runs_model_owner_fk" FOREIGN KEY ("model_entry_id","user_id") REFERENCES "app"."model_entries"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."knowledge_runs" ADD CONSTRAINT "knowledge_runs_connection_owner_fk" FOREIGN KEY ("connection_id","user_id") REFERENCES "app"."model_connections"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."model_connections" ADD CONSTRAINT "model_connections_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."model_entries" ADD CONSTRAINT "model_entries_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."model_entries" ADD CONSTRAINT "model_entries_connection_owner_fk" FOREIGN KEY ("connection_id","user_id") REFERENCES "app"."model_connections"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."user_settings" ADD CONSTRAINT "user_settings_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."user_settings" ADD CONSTRAINT "user_settings_default_owner_fk" FOREIGN KEY ("default_model_entry_id","user_id") REFERENCES "app"."model_entries"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "knowledge_documents_owner_accessed_idx" ON "app"."knowledge_documents" USING btree ("user_id","last_accessed_at","id");--> statement-breakpoint
CREATE INDEX "knowledge_documents_owner_created_idx" ON "app"."knowledge_documents" USING btree ("user_id","created_at","id");--> statement-breakpoint
CREATE INDEX "knowledge_runs_owner_thread_idx" ON "app"."knowledge_runs" USING btree ("user_id","thread_id");--> statement-breakpoint
CREATE INDEX "model_entries_owner_idx" ON "app"."model_entries" USING btree ("user_id");
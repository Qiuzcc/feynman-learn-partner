CREATE TABLE "app"."retelling_segments" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"session_id" text NOT NULL,
	"number" integer NOT NULL,
	"text" text NOT NULL,
	"duration_ms" bigint NOT NULL,
	"epoch" integer NOT NULL,
	"epoch_duration_ms" integer NOT NULL,
	"last_key" integer NOT NULL,
	CONSTRAINT "retelling_segments_session_order_unique" UNIQUE("session_id","number")
);
--> statement-breakpoint
CREATE TABLE "app"."retelling_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"document_id" text NOT NULL,
	"title" text NOT NULL,
	"markdown" text NOT NULL,
	"content_version" text NOT NULL,
	"mode" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"transcript_version" integer DEFAULT 0 NOT NULL,
	"epoch" integer DEFAULT 0 NOT NULL,
	"segment_number" integer DEFAULT 0 NOT NULL,
	"stream_state" text DEFAULT 'idle' NOT NULL,
	"final_report_id" text,
	"finished_at" timestamp with time zone,
	"memory_status" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "retelling_sessions_id_owner_unique" UNIQUE("id","user_id")
);
--> statement-breakpoint
ALTER TABLE "app"."retelling_segments" ADD CONSTRAINT "retelling_segments_session_owner_fk" FOREIGN KEY ("session_id","user_id") REFERENCES "app"."retelling_sessions"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."retelling_sessions" ADD CONSTRAINT "retelling_sessions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "retelling_sessions_owner_status_idx" ON "app"."retelling_sessions" USING btree ("user_id","status","updated_at","id");
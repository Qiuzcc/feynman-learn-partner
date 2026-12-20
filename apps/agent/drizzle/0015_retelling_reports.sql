CREATE TABLE "app"."retelling_reports" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"session_id" text NOT NULL,
	"document_id" text NOT NULL,
	"content_version" text NOT NULL,
	"transcript_version" integer NOT NULL,
	"transcript" jsonb NOT NULL,
	"round" integer NOT NULL,
	"summary" text NOT NULL,
	"changes" text NOT NULL,
	"follow_up_questions" jsonb NOT NULL,
	"knowledge_points" jsonb NOT NULL,
	"mastered" integer NOT NULL,
	"total" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "retelling_reports_session_version_unique" UNIQUE("session_id","transcript_version"),
	CONSTRAINT "retelling_reports_session_round_unique" UNIQUE("session_id","round")
);
--> statement-breakpoint
ALTER TABLE "app"."retelling_sessions" ADD COLUMN "assessment_token" text;--> statement-breakpoint
ALTER TABLE "app"."retelling_sessions" ADD COLUMN "assessment_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "app"."retelling_reports" ADD CONSTRAINT "retelling_reports_session_owner_fk" FOREIGN KEY ("session_id","user_id") REFERENCES "app"."retelling_sessions"("id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "retelling_reports_document_version_idx" ON "app"."retelling_reports" USING btree ("user_id","document_id","content_version");
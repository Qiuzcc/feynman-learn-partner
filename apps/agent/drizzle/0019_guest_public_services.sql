CREATE TABLE "app"."guest_workspaces" (
	"user_id" text PRIMARY KEY NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"last_active_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cleanup_stage" text DEFAULT 'pending' NOT NULL,
	"retry_at" timestamp with time zone,
	"lease_until" timestamp with time zone,
	CONSTRAINT "guest_status" CHECK ("app"."guest_workspaces"."status" in ('active','retired','deleting'))
);
--> statement-breakpoint
CREATE TABLE "app"."public_usage_daily" (
	"day" date NOT NULL,
	"service" text NOT NULL,
	"scope" text NOT NULL,
	"subject" text NOT NULL,
	"reserved" integer DEFAULT 0 NOT NULL,
	"used" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "public_usage_daily_day_service_scope_subject_pk" PRIMARY KEY("day","service","scope","subject"),
	CONSTRAINT "daily_values" CHECK ("app"."public_usage_daily"."used">=0 AND "app"."public_usage_daily"."reserved">=0 AND "app"."public_usage_daily"."scope" in ('user','global') AND "app"."public_usage_daily"."service" in ('model','search','speech'))
);
--> statement-breakpoint
CREATE TABLE "app"."public_usage_reservations" (
	"day" date NOT NULL,
	"service" text NOT NULL,
	"call_id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"units" integer NOT NULL,
	"used" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'reserved' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "reservation_values" CHECK ("app"."public_usage_reservations"."units">0 and "app"."public_usage_reservations"."used" between 0 and "app"."public_usage_reservations"."units" and "app"."public_usage_reservations"."status" in ('reserved','sent','settled','released') and "app"."public_usage_reservations"."service" in ('model','search','speech'))
);
--> statement-breakpoint
ALTER TABLE "app"."model_connections" DROP CONSTRAINT "model_credential_source";--> statement-breakpoint
ALTER TABLE "app"."knowledge_runs" ADD COLUMN "blocked_stage" text;--> statement-breakpoint
ALTER TABLE "app"."knowledge_runs" ADD COLUMN "blocked_code" text;--> statement-breakpoint
ALTER TABLE "app"."knowledge_runs" ADD COLUMN "blocked_service" text;--> statement-breakpoint
ALTER TABLE "app"."knowledge_runs" ADD COLUMN "blocked_scope" text;--> statement-breakpoint
ALTER TABLE "app"."model_connections" ADD COLUMN "credential_source" text DEFAULT 'personal' NOT NULL;--> statement-breakpoint
ALTER TABLE "auth"."user" ADD COLUMN "is_anonymous" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."guest_workspaces" ADD CONSTRAINT "guest_workspaces_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "guest_cleanup_idx" ON "app"."guest_workspaces" USING btree ("status","last_active_at");--> statement-breakpoint
CREATE INDEX "usage_expiry_idx" ON "app"."public_usage_reservations" USING btree ("status","expires_at");--> statement-breakpoint
CREATE INDEX "usage_owner_idx" ON "app"."public_usage_reservations" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "app"."model_connections" ADD CONSTRAINT "model_credential_source" CHECK (("app"."model_connections"."credential_source"='public' AND "app"."model_connections"."bailian_credential_id" IS NULL AND "app"."model_connections"."encrypted_api_key" IS NULL AND "app"."model_connections"."nonce" IS NULL) OR ("app"."model_connections"."credential_source"='personal' AND (("app"."model_connections"."bailian_credential_id" IS NULL AND "app"."model_connections"."encrypted_api_key" IS NOT NULL AND "app"."model_connections"."nonce" IS NOT NULL) OR ("app"."model_connections"."bailian_credential_id" IS NOT NULL AND "app"."model_connections"."provider_id"='bailian' AND "app"."model_connections"."encrypted_api_key" IS NULL AND "app"."model_connections"."nonce" IS NULL))));
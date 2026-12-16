ALTER TABLE "app"."knowledge_runs" ALTER COLUMN "model_entry_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."knowledge_runs" ALTER COLUMN "connection_id" DROP NOT NULL;
ALTER TABLE "app"."knowledge_documents" ALTER COLUMN "thread_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."knowledge_documents" ALTER COLUMN "run_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."knowledge_documents" ADD COLUMN "source_type" text DEFAULT 'generated' NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."knowledge_documents" ADD CONSTRAINT "knowledge_documents_source_check" CHECK (("app"."knowledge_documents"."source_type" = 'generated' and "app"."knowledge_documents"."thread_id" is not null and "app"."knowledge_documents"."run_id" is not null)
        or ("app"."knowledge_documents"."source_type" = 'imported' and "app"."knowledge_documents"."thread_id" is null and "app"."knowledge_documents"."run_id" is null));
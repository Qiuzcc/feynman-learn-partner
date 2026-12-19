ALTER TABLE "app"."knowledge_runs" ADD COLUMN "outline_reasoning_level" text;--> statement-breakpoint
ALTER TABLE "app"."knowledge_runs" ADD COLUMN "document_model_entry_id" text;--> statement-breakpoint
ALTER TABLE "app"."knowledge_runs" ADD COLUMN "document_connection_id" text;--> statement-breakpoint
ALTER TABLE "app"."knowledge_runs" ADD COLUMN "document_reasoning_level" text;--> statement-breakpoint
ALTER TABLE "app"."knowledge_runs" ADD CONSTRAINT "knowledge_runs_document_model_owner_fk" FOREIGN KEY ("document_model_entry_id","user_id") REFERENCES "app"."model_entries"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."knowledge_runs" ADD CONSTRAINT "knowledge_runs_document_connection_owner_fk" FOREIGN KEY ("document_connection_id","user_id") REFERENCES "app"."model_connections"("id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."knowledge_runs" ADD CONSTRAINT "knowledge_runs_document_binding_check" CHECK (("app"."knowledge_runs"."document_model_entry_id" is null) = ("app"."knowledge_runs"."document_connection_id" is null));
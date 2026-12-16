ALTER TABLE "app"."thread_executions" ALTER COLUMN "generation" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "app"."thread_executions" ALTER COLUMN "generation" DROP DEFAULT;
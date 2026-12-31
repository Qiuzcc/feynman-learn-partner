CREATE TABLE "app"."conversation_folders" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_folders_user_id_id_unique" UNIQUE("user_id","id"),
	CONSTRAINT "conversation_folder_name_length" CHECK (char_length("app"."conversation_folders"."name") between 1 and 40 and "app"."conversation_folders"."name"=btrim("app"."conversation_folders"."name"))
);
--> statement-breakpoint
CREATE TABLE "app"."conversation_organization" (
	"user_id" text NOT NULL,
	"thread_id" text NOT NULL,
	"folder_id" text,
	"pinned_at" timestamp with time zone,
	CONSTRAINT "conversation_organization_user_id_thread_id_pk" PRIMARY KEY("user_id","thread_id")
);
--> statement-breakpoint
ALTER TABLE "app"."conversation_folders" ADD CONSTRAINT "conversation_folders_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."conversation_organization" ADD CONSTRAINT "conversation_organization_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "auth"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."conversation_organization" ADD CONSTRAINT "conversation_folder_owner" FOREIGN KEY ("user_id","folder_id") REFERENCES "app"."conversation_folders"("user_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_folder_name" ON "app"."conversation_folders" USING btree ("user_id",lower("name"));--> statement-breakpoint
CREATE INDEX "conversation_by_folder" ON "app"."conversation_organization" USING btree ("user_id","folder_id");
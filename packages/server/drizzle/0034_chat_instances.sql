ALTER TABLE "chat_app" ADD COLUMN "directory_group_ids" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_app" ADD COLUMN "local_credentials" text;
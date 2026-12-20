CREATE TABLE "chat_receipt" (
	"key" text PRIMARY KEY NOT NULL,
	"app_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chat_app" ADD COLUMN "group_ids" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_link" ADD COLUMN "voice" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sync_session" ADD COLUMN "chat_model" text;--> statement-breakpoint
ALTER TABLE "sync_session" ADD COLUMN "chat_effort" text;--> statement-breakpoint
ALTER TABLE "sync_session" ADD COLUMN "chat_schedule" text;--> statement-breakpoint
ALTER TABLE "sync_session" ADD COLUMN "chat_next" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "locale" text DEFAULT 'en' NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_receipt" ADD CONSTRAINT "chat_receipt_app_id_chat_app_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."chat_app"("id") ON DELETE cascade ON UPDATE no action;
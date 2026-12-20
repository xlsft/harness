CREATE TABLE "chat_app" (
	"id" text PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"token" text NOT NULL,
	"cloud" boolean NOT NULL,
	"user_ids" text[] NOT NULL,
	"parent_id" text,
	"owner" text,
	"offset" bigint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chat_link" (
	"id" text PRIMARY KEY NOT NULL,
	"app_id" text NOT NULL,
	"sender" text NOT NULL,
	"user_id" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sync_session" ADD COLUMN "chat_link_id" text;--> statement-breakpoint
ALTER TABLE "sync_session" ADD COLUMN "chat_topic" text;--> statement-breakpoint
ALTER TABLE "chat_link" ADD CONSTRAINT "chat_link_app_id_chat_app_id_fk" FOREIGN KEY ("app_id") REFERENCES "public"."chat_app"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_link" ADD CONSTRAINT "chat_link_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chat_link_sender" ON "chat_link" USING btree ("app_id","sender");--> statement-breakpoint
ALTER TABLE "sync_session" ADD CONSTRAINT "sync_session_chat_link_id_chat_link_id_fk" FOREIGN KEY ("chat_link_id") REFERENCES "public"."chat_link"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sync_session_chat_topic" ON "sync_session" USING btree ("chat_link_id","chat_topic");
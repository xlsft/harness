CREATE TABLE "provider_credential" (
	"id" text PRIMARY KEY NOT NULL,
	"provider_id" text NOT NULL,
	"label" text DEFAULT '' NOT NULL,
	"key_enc" text NOT NULL,
	"key_hint" text NOT NULL,
	"key_aad" text NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "provider_credential" ADD CONSTRAINT "provider_credential_provider_id_provider_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."provider"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "provider_credential_provider_idx" ON "provider_credential" USING btree ("provider_id","priority","created_at");--> statement-breakpoint
INSERT INTO "provider_credential" ("id", "provider_id", "label", "key_enc", "key_hint", "key_aad", "priority", "enabled", "created_at", "updated_at")
SELECT 'legacy:' || "id", "id", '', "api_key_enc", COALESCE("api_key_hint", ''), "id" || ':api_key', 0, true, "created_at", "updated_at"
FROM "provider" WHERE "api_key_enc" IS NOT NULL AND "kind" <> 'speech';
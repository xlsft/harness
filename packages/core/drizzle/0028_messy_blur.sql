CREATE TABLE "artifact_data" (
	"artifact_id" text NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "artifact_data_artifact_id_key_pk" PRIMARY KEY("artifact_id","key")
);
--> statement-breakpoint
ALTER TABLE "artifact" ADD COLUMN "indexable" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "artifact" ADD COLUMN "thumbnail_sha256" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "artifact" ADD COLUMN "thumbnail_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "artifact_data" ADD CONSTRAINT "artifact_data_artifact_id_artifact_id_fk" FOREIGN KEY ("artifact_id") REFERENCES "public"."artifact"("id") ON DELETE cascade ON UPDATE no action;
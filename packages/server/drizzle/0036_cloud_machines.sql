UPDATE "device" SET "revoked_at" = CURRENT_TIMESTAMP
WHERE "kind" IN ('host', 'host_worker', 'host_supervisor', 'host_runner', 'host_cloud')
  AND "revoked_at" IS NULL;
--> statement-breakpoint
DELETE FROM "access_token" WHERE "device_id" IN (
  SELECT "id" FROM "device" WHERE "kind" IN ('host', 'host_worker', 'host_supervisor', 'host_runner', 'host_cloud')
);
--> statement-breakpoint
CREATE SEQUENCE "public"."user_linux_name_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "cloud_binding" (
	"user_id" text NOT NULL,
	"session_id" text NOT NULL,
	"instance_id" text NOT NULL,
	CONSTRAINT "cloud_binding_user_id_session_id_pk" PRIMARY KEY("user_id","session_id")
);
--> statement-breakpoint
CREATE TABLE "cloud_host" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"engine_id" text NOT NULL,
	"revision" text NOT NULL,
	"enabled" boolean NOT NULL,
	"vcpu" integer NOT NULL,
	"ram_gib" integer NOT NULL,
	"disk_gib" integer NOT NULL,
	"hardware_vcpu" integer NOT NULL,
	"hardware_ram_gib" integer NOT NULL,
	"hardware_disk_gib" integer NOT NULL,
	"online" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cloud_instance" (
	"id" text PRIMARY KEY NOT NULL,
	"host_id" text NOT NULL,
	"name" text NOT NULL,
	"revision" text NOT NULL,
	"image_id" text NOT NULL,
	"operation_id" text NOT NULL,
	"state" text NOT NULL,
	"vcpu" integer NOT NULL,
	"ram_gib" integer NOT NULL,
	"disk_gib" integer NOT NULL,
	"user_ids" jsonb NOT NULL,
	"group_ids" jsonb NOT NULL,
	"software_ids" jsonb NOT NULL,
	"allow_internet" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cloud_operation" (
	"id" text PRIMARY KEY NOT NULL,
	"actor_id" text NOT NULL,
	"request_id" text NOT NULL,
	"fingerprint" text NOT NULL,
	"kind" text NOT NULL,
	"instance_id" text NOT NULL,
	"host_id" text NOT NULL,
	"state" text NOT NULL,
	"failure" text NOT NULL,
	"transfer" jsonb,
	"pending_edit" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cloud_plan" (
	"id" text PRIMARY KEY NOT NULL,
	"actor_id" text NOT NULL,
	"kind" text NOT NULL,
	"request" text NOT NULL,
	"fingerprint" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cloud_registration" (
	"id" text PRIMARY KEY NOT NULL,
	"actor_id" text NOT NULL,
	"operation_id" text NOT NULL,
	"address" text NOT NULL,
	"credentials" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"host_id" text,
	CONSTRAINT "cloud_registration_operation_id_unique" UNIQUE("operation_id"),
	CONSTRAINT "cloud_registration_address_unique" UNIQUE("address"),
	CONSTRAINT "cloud_registration_host_id_unique" UNIQUE("host_id")
);
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "safe_linux_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "cloud_binding" ADD CONSTRAINT "cloud_binding_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cloud_binding" ADD CONSTRAINT "cloud_binding_instance_id_cloud_instance_id_fk" FOREIGN KEY ("instance_id") REFERENCES "public"."cloud_instance"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cloud_binding_instance_idx" ON "cloud_binding" USING btree ("instance_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cloud_operation_actor_request_idx" ON "cloud_operation" USING btree ("actor_id","request_id");--> statement-breakpoint
-- All sign-in methods, including directory sync and direct SQL updates, share
-- this mapping. Do not recycle the suffix when a Harness account is deleted:
-- older guests can still contain files owned by that account.
CREATE FUNCTION harness_set_linux_name() RETURNS trigger AS $$
DECLARE
  stem text;
  suffix text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    suffix := substring(OLD.safe_linux_name FROM '_h[0-9]+$');
  END IF;
  IF suffix IS NULL THEN
    suffix := '_h' || nextval('public.user_linux_name_seq')::text;
  END IF;
  stem := btrim(NEW.username);
  IF stem IS NULL OR stem COLLATE "C" !~ '[A-Za-z0-9_]' THEN
    stem := split_part(NEW.email, '@', 1);
  END IF;
  IF stem COLLATE "C" !~ '[A-Za-z0-9_]' THEN
    stem := 'user';
  END IF;
  stem := regexp_replace(lower(stem COLLATE "C"), '[^a-z0-9_-]+', '_', 'g');
  IF stem COLLATE "C" !~ '^[a-z_]' THEN
    stem := 'u_' || stem;
  END IF;
  NEW.safe_linux_name := left(stem, 32 - length(suffix)) || suffix;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER user_linux_name BEFORE INSERT OR UPDATE OF username, email, safe_linux_name
  ON "user" FOR EACH ROW EXECUTE FUNCTION harness_set_linux_name();
--> statement-breakpoint
UPDATE "user" SET safe_linux_name = '';
--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_safe_linux_name_unique" UNIQUE("safe_linux_name");

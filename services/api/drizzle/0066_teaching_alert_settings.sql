CREATE TABLE "teaching_alert_settings" (
	"id" text PRIMARY KEY NOT NULL,
	"rules" jsonb NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "teaching_alert_settings_singleton" CHECK ("teaching_alert_settings"."id" = 'default'),
	CONSTRAINT "teaching_alert_settings_revision" CHECK ("teaching_alert_settings"."revision" > 0)
);
--> statement-breakpoint
ALTER TABLE "teaching_alert_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
REVOKE ALL ON TABLE "public"."teaching_alert_settings" FROM anon, authenticated;

CREATE TABLE "voice_practice_reports" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"data" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "voice_practice_reports_revision" CHECK ("voice_practice_reports"."revision" > 0)
);
--> statement-breakpoint
ALTER TABLE "voice_practice_reports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "voice_practice_reports" ADD CONSTRAINT "voice_practice_reports_user_id_accounts_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "voice_practice_reports_owner" ON "voice_practice_reports" USING btree ("user_id");
--> statement-breakpoint
REVOKE ALL ON TABLE "public"."voice_practice_reports" FROM anon, authenticated;

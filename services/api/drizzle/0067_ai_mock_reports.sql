CREATE TABLE "ai_mock_reports" (
	"account_id" uuid NOT NULL,
	"environment" text NOT NULL,
	"session_hash" text NOT NULL,
	"generation" integer NOT NULL,
	"consent_revision" integer NOT NULL,
	"scope_hash" text NOT NULL,
	"rule_version" text NOT NULL,
	"max_points" integer NOT NULL,
	"entries" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_mock_reports_account_id_environment_session_hash_pk" PRIMARY KEY("account_id","environment","session_hash"),
	CONSTRAINT "ai_mock_reports_environment" CHECK ("ai_mock_reports"."environment" in ('production', 'sandbox')),
	CONSTRAINT "ai_mock_reports_positive" CHECK ("ai_mock_reports"."max_points" > 0)
);
--> statement-breakpoint
ALTER TABLE "ai_mock_reports" ADD CONSTRAINT "ai_mock_reports_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "ai_mock_reports" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON TABLE "public"."ai_mock_reports" FROM anon, authenticated;

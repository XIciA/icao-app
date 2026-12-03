CREATE TABLE "teaching_homework_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"teacher_id" uuid NOT NULL,
	"title" text NOT NULL,
	"tasks" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "teaching_homework_templates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "teaching_homework_templates" ADD CONSTRAINT "teaching_homework_templates_teacher_id_accounts_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "teaching_homework_templates_owner" ON "teaching_homework_templates" USING btree ("teacher_id");
--> statement-breakpoint
REVOKE ALL ON TABLE "public"."teaching_homework_templates" FROM anon, authenticated;

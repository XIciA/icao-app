CREATE TABLE "collaboration_media" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"object_key" text NOT NULL,
	"mime_type" text NOT NULL,
	"name" text NOT NULL,
	"byte_size" integer NOT NULL,
	"duration_millis" integer NOT NULL,
	"bank_id" text,
	"card_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "collaboration_media_object_key_unique" UNIQUE("object_key")
);
--> statement-breakpoint
ALTER TABLE "collaboration_media" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "community_preferences" (
	"user_id" uuid NOT NULL,
	"bank_id" text NOT NULL,
	"card_id" text NOT NULL,
	"enabled" boolean NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_preferences_user_id_bank_id_card_id_pk" PRIMARY KEY("user_id","bank_id","card_id")
);
--> statement-breakpoint
ALTER TABLE "community_preferences" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "teaching_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"student_id" uuid NOT NULL,
	"teacher_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"status" text NOT NULL,
	"data" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "teaching_items_kind" CHECK ("teaching_items"."kind" IN ('lesson','homework','question'))
);
--> statement-breakpoint
ALTER TABLE "teaching_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "teaching_links" (
	"student_id" uuid NOT NULL,
	"teacher_id" uuid NOT NULL,
	"shared_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "teaching_links_student_id_teacher_id_pk" PRIMARY KEY("student_id","teacher_id")
);
--> statement-breakpoint
ALTER TABLE "teaching_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "teaching_profiles" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"role" text NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"status" text NOT NULL,
	"invite_code" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "teaching_profiles_invite_code_unique" UNIQUE("invite_code"),
	CONSTRAINT "teaching_role_check" CHECK ("teaching_profiles"."role" IN ('student','teacher')),
	CONSTRAINT "teaching_status_check" CHECK ("teaching_profiles"."status" IN ('pending','approved'))
);
--> statement-breakpoint
ALTER TABLE "teaching_profiles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "teaching_snapshots" (
	"student_id" uuid NOT NULL,
	"teacher_id" uuid NOT NULL,
	"bank_id" text NOT NULL,
	"card_id" text NOT NULL,
	"data" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "teaching_snapshots_student_id_teacher_id_bank_id_card_id_pk" PRIMARY KEY("student_id","teacher_id","bank_id","card_id")
);
--> statement-breakpoint
ALTER TABLE "teaching_snapshots" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "collaboration_media" ADD CONSTRAINT "collaboration_media_user_id_accounts_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_preferences" ADD CONSTRAINT "community_preferences_user_id_accounts_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teaching_items" ADD CONSTRAINT "teaching_items_student_id_accounts_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teaching_items" ADD CONSTRAINT "teaching_items_teacher_id_accounts_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teaching_links" ADD CONSTRAINT "teaching_links_student_id_accounts_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teaching_links" ADD CONSTRAINT "teaching_links_teacher_id_accounts_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teaching_profiles" ADD CONSTRAINT "teaching_profiles_user_id_accounts_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teaching_snapshots" ADD CONSTRAINT "teaching_snapshots_student_id_accounts_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teaching_snapshots" ADD CONSTRAINT "teaching_snapshots_teacher_id_accounts_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "collaboration_media_owner" ON "collaboration_media" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "teaching_items_student" ON "teaching_items" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "teaching_items_teacher" ON "teaching_items" USING btree ("teacher_id");
--> statement-breakpoint
REVOKE ALL ON TABLE "public"."collaboration_media", "public"."community_preferences", "public"."teaching_items", "public"."teaching_links", "public"."teaching_profiles", "public"."teaching_snapshots" FROM anon, authenticated;

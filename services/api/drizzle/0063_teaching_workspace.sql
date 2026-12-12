ALTER TABLE "teaching_profiles" DROP CONSTRAINT "teaching_status_check";--> statement-breakpoint
ALTER TABLE "teaching_profiles" ADD COLUMN "application_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "teaching_profiles" ADD COLUMN "rejection_reason" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "teaching_profiles" ADD COLUMN "dossier" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "teaching_profiles" ADD CONSTRAINT "teaching_status_check" CHECK ("teaching_profiles"."status" IN ('pending','approved','rejected'));
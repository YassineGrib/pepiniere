CREATE TABLE "q_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"section_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"key" text NOT NULL,
	"type" text NOT NULL,
	"label_ar" text NOT NULL,
	"label_fr" text NOT NULL,
	"help_ar" text,
	"help_fr" text,
	"required" boolean DEFAULT false NOT NULL,
	"unit" text,
	"options" jsonb,
	"columns" jsonb,
	"binding" jsonb
);
--> statement-breakpoint
CREATE TABLE "q_sections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"title_ar" text NOT NULL,
	"title_fr" text NOT NULL,
	"description_ar" text,
	"description_fr" text
);
--> statement-breakpoint
CREATE TABLE "questionnaire_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"title_ar" text NOT NULL,
	"title_fr" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	"created_by" text NOT NULL,
	CONSTRAINT "questionnaire_templates_version_unique" UNIQUE("version")
);
--> statement-breakpoint
ALTER TABLE "q_questions" ADD CONSTRAINT "q_questions_section_id_q_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."q_sections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "q_questions" ADD CONSTRAINT "q_questions_template_id_questionnaire_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."questionnaire_templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "q_sections" ADD CONSTRAINT "q_sections_template_id_questionnaire_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."questionnaire_templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "q_questions_template_key" ON "q_questions" USING btree ("template_id","key");
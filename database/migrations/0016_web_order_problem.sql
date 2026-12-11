CREATE TYPE "public"."web_order_problem_reason" AS ENUM('damaged', 'wrong_item', 'missing', 'expired', 'other');--> statement-breakpoint
CREATE TYPE "public"."web_order_problem_resolution" AS ENUM('refund', 'replacement');--> statement-breakpoint
CREATE TYPE "public"."web_order_problem_status" AS ENUM('open', 'done');--> statement-breakpoint
CREATE TABLE "web_order_problem" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"web_order_id" uuid NOT NULL,
	"reason" "web_order_problem_reason" NOT NULL,
	"lines" jsonb NOT NULL,
	"note" text,
	"resolution" "web_order_problem_resolution" NOT NULL,
	"refund_amount" numeric(12, 2),
	"status" "web_order_problem_status" DEFAULT 'open' NOT NULL,
	"reference" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"done_at" timestamp with time zone,
	CONSTRAINT "web_order_problem_refund_amount" CHECK (("web_order_problem"."resolution"::text = 'refund' and "web_order_problem"."refund_amount" > 0)
          or ("web_order_problem"."resolution"::text = 'replacement' and "web_order_problem"."refund_amount" is null)),
	CONSTRAINT "web_order_problem_done_at" CHECK (("web_order_problem"."status"::text = 'done') = ("web_order_problem"."done_at" is not null)),
	CONSTRAINT "web_order_problem_note_length" CHECK ("web_order_problem"."note" is null or char_length("web_order_problem"."note") <= 500)
);
--> statement-breakpoint
ALTER TABLE "web_order_problem" ADD CONSTRAINT "web_order_problem_web_order_id_web_order_id_fk" FOREIGN KEY ("web_order_id") REFERENCES "public"."web_order"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "web_order_problem" ADD CONSTRAINT "web_order_problem_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "web_order_problem_web_order_id_idx" ON "web_order_problem" USING btree ("web_order_id");--> statement-breakpoint
CREATE INDEX "web_order_problem_status_idx" ON "web_order_problem" USING btree ("status");
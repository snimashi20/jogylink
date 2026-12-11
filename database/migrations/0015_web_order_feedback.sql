CREATE TABLE "web_order_feedback" (
	"web_order_id" uuid PRIMARY KEY NOT NULL,
	"rating" smallint NOT NULL,
	"comment" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "web_order_feedback_rating_range" CHECK ("web_order_feedback"."rating" between 1 and 5),
	CONSTRAINT "web_order_feedback_comment_length" CHECK ("web_order_feedback"."comment" is null or char_length("web_order_feedback"."comment") <= 500)
);
--> statement-breakpoint
ALTER TABLE "web_order_feedback" ADD CONSTRAINT "web_order_feedback_web_order_id_web_order_id_fk" FOREIGN KEY ("web_order_id") REFERENCES "public"."web_order"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "web_order_feedback_created_at_idx" ON "web_order_feedback" USING btree ("created_at");
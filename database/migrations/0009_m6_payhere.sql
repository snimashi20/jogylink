CREATE TABLE "payhere_notification" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"web_order_id" uuid,
	"order_id" text NOT NULL,
	"payment_id" text NOT NULL,
	"status_code" integer NOT NULL,
	"payhere_amount" numeric(12, 2) NOT NULL,
	"payhere_currency" text NOT NULL,
	"method" text,
	"status_message" text,
	"card_no" text,
	"outcome" text NOT NULL,
	"outcome_detail" text,
	"applied_payment_status" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payhere_notification_status_code_known" CHECK ("payhere_notification"."status_code" in (2, 0, -1, -2, -3)),
	CONSTRAINT "payhere_notification_amount_non_negative" CHECK ("payhere_notification"."payhere_amount" >= 0)
);
--> statement-breakpoint
ALTER TABLE "payhere_notification" ADD CONSTRAINT "payhere_notification_web_order_id_web_order_id_fk" FOREIGN KEY ("web_order_id") REFERENCES "public"."web_order"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payhere_notification_event_unique" ON "payhere_notification" USING btree ("order_id","payment_id","status_code");--> statement-breakpoint
CREATE INDEX "payhere_notification_order_idx" ON "payhere_notification" USING btree ("web_order_id","received_at");--> statement-breakpoint
CREATE INDEX "payhere_notification_outcome_idx" ON "payhere_notification" USING btree ("outcome","received_at");
CREATE TYPE "public"."stock_reservation_status" AS ENUM('active', 'released', 'committed');
--> statement-breakpoint
CREATE TABLE "stock_reservation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"web_order_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"status" "stock_reservation_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_reservation_quantity_positive" CHECK ("stock_reservation"."quantity" > 0)
);
--> statement-breakpoint
ALTER TABLE "stock_movement" DROP CONSTRAINT "stock_movement_direction_valid";
--> statement-breakpoint
ALTER TABLE "stock_quarantine" DROP CONSTRAINT "stock_quarantine_exit_fields_consistent";
--> statement-breakpoint
ALTER TABLE "stock_movement" ALTER COLUMN "batch_id" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "stock_movement" ADD COLUMN "web_order_id" uuid;
--> statement-breakpoint
ALTER TABLE "stock_movement" ADD COLUMN "return_id" uuid;
--> statement-breakpoint
ALTER TABLE "stock_movement" ADD COLUMN "return_unit" "unit_type";
--> statement-breakpoint
ALTER TABLE "stock_quarantine" ADD COLUMN "location" "stock_location" DEFAULT 'LORRY-QUARANTINE' NOT NULL;
--> statement-breakpoint
ALTER TABLE "stock_reservation" ADD CONSTRAINT "stock_reservation_web_order_id_web_order_id_fk" FOREIGN KEY ("web_order_id") REFERENCES "public"."web_order"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "stock_reservation" ADD CONSTRAINT "stock_reservation_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "stock_reservation" ADD CONSTRAINT "stock_reservation_batch_id_batch_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batch"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "stock_reservation_order_batch_unique" ON "stock_reservation" USING btree ("web_order_id","batch_id");
--> statement-breakpoint
CREATE INDEX "stock_reservation_batch_status_idx" ON "stock_reservation" USING btree ("batch_id","status");
--> statement-breakpoint
CREATE INDEX "stock_reservation_order_status_idx" ON "stock_reservation" USING btree ("web_order_id","status");
--> statement-breakpoint
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_web_order_id_web_order_id_fk" FOREIGN KEY ("web_order_id") REFERENCES "public"."web_order"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_return_id_return_id_fk" FOREIGN KEY ("return_id") REFERENCES "public"."return"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_direction_valid" CHECK (("stock_movement"."kind" = 'receipt' and "stock_movement"."batch_id" is not null and "stock_movement"."web_order_id" is null and "stock_movement"."return_id" is null and "stock_movement"."return_unit" is null and "stock_movement"."from_location" is null and "stock_movement"."to_location" = 'STORE')
          or ("stock_movement"."kind" = 'transfer' and "stock_movement"."batch_id" is not null and "stock_movement"."web_order_id" is null and "stock_movement"."return_id" is null and "stock_movement"."return_unit" is null and "stock_movement"."from_location" is not null and "stock_movement"."to_location" is not null and "stock_movement"."from_location" <> "stock_movement"."to_location")
          or ("stock_movement"."kind"::text = 'web_order' and "stock_movement"."batch_id" is not null and "stock_movement"."web_order_id" is not null and "stock_movement"."return_id" is null and "stock_movement"."return_unit" is null and "stock_movement"."from_location" = 'STORE' and "stock_movement"."to_location" is null)
          or ("stock_movement"."kind"::text = 'return_quarantine' and "stock_movement"."batch_id" is null and "stock_movement"."web_order_id" is null and "stock_movement"."return_id" is not null and "stock_movement"."return_unit" is not null and (("stock_movement"."from_location" is null and "stock_movement"."to_location" = 'LORRY-QUARANTINE') or ("stock_movement"."from_location" = 'LORRY-QUARANTINE' and "stock_movement"."to_location" = 'QUARANTINE') or ("stock_movement"."from_location" = 'QUARANTINE' and "stock_movement"."to_location" = 'DISPOSED'))));
--> statement-breakpoint
ALTER TABLE "stock_quarantine" ADD CONSTRAINT "stock_quarantine_location_valid" CHECK ("stock_quarantine"."location" in ('LORRY-QUARANTINE', 'QUARANTINE', 'DISPOSED'));
--> statement-breakpoint
ALTER TABLE "stock_quarantine" ADD CONSTRAINT "stock_quarantine_exit_fields_consistent" CHECK (("stock_quarantine"."claim_id" is null and "stock_quarantine"."outcome" is null and "stock_quarantine"."exited_at" is null)
          or ("stock_quarantine"."claim_id" is not null and "stock_quarantine"."outcome" in ('recovered', 'partial', 'rejected') and "stock_quarantine"."exited_at" is not null and "stock_quarantine"."location" = 'DISPOSED'));

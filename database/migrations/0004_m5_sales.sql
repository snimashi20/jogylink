CREATE TYPE "public"."payment_type" AS ENUM('cash', 'part_cash', 'credit');--> statement-breakpoint
CREATE TYPE "public"."price_type" AS ENUM('wholesale', 'retail');--> statement-breakpoint
CREATE TYPE "public"."sale_status" AS ENUM('completed', 'reversed');--> statement-breakpoint
CREATE TABLE "sale" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"receipt_no" text NOT NULL,
	"shop_id" uuid NOT NULL,
	"route_label" text,
	"sold_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" "sale_status" DEFAULT 'completed' NOT NULL,
	"reversal_reason" text,
	"reversed_at" timestamp with time zone,
	"goods_total" numeric(12, 2) NOT NULL,
	"returns_deducted" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"net_bill" numeric(12, 2) NOT NULL,
	"previous_balance" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"total_due" numeric(12, 2) NOT NULL,
	"paid_amount" numeric(12, 2) NOT NULL,
	"outstanding_balance" numeric(12, 2) NOT NULL,
	"payment_type" "payment_type" NOT NULL,
	"due_date" timestamp with time zone,
	"signature_received" boolean DEFAULT false NOT NULL,
	"signer_name" text,
	"signature_photo_url" text,
	"signature_refused_reason" text,
	"returns_snapshot" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"served_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sale_receipt_no_unique" UNIQUE("receipt_no"),
	CONSTRAINT "sale_goods_total_non_negative" CHECK ("sale"."goods_total" >= 0),
	CONSTRAINT "sale_returns_deducted_non_negative" CHECK ("sale"."returns_deducted" >= 0),
	CONSTRAINT "sale_net_bill_non_negative" CHECK ("sale"."net_bill" >= 0),
	CONSTRAINT "sale_paid_amount_non_negative" CHECK ("sale"."paid_amount" >= 0),
	CONSTRAINT "sale_outstanding_non_negative" CHECK ("sale"."outstanding_balance" >= 0)
);
--> statement-breakpoint
CREATE TABLE "sale_line" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sale_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"batch_id" uuid,
	"batch_code" text NOT NULL,
	"qty" integer NOT NULL,
	"unit_price" numeric(12, 2) NOT NULL,
	"unit_cost" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"price_type" "price_type" DEFAULT 'wholesale' NOT NULL,
	"line_total" numeric(12, 2) NOT NULL,
	CONSTRAINT "sale_line_qty_positive" CHECK ("sale_line"."qty" > 0),
	CONSTRAINT "sale_line_unit_price_non_negative" CHECK ("sale_line"."unit_price" >= 0),
	CONSTRAINT "sale_line_unit_cost_non_negative" CHECK ("sale_line"."unit_cost" >= 0),
	CONSTRAINT "sale_line_total_non_negative" CHECK ("sale_line"."line_total" >= 0)
);
--> statement-breakpoint
ALTER TABLE "sale" ADD CONSTRAINT "sale_shop_id_shop_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shop"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale" ADD CONSTRAINT "sale_served_by_user_id_fk" FOREIGN KEY ("served_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_line" ADD CONSTRAINT "sale_line_sale_id_sale_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sale"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_line" ADD CONSTRAINT "sale_line_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sale_shop_id_idx" ON "sale" USING btree ("shop_id");--> statement-breakpoint
CREATE INDEX "sale_sold_at_idx" ON "sale" USING btree ("sold_at");--> statement-breakpoint
CREATE INDEX "sale_line_sale_id_idx" ON "sale_line" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "sale_line_product_id_idx" ON "sale_line" USING btree ("product_id");

CREATE TYPE "public"."expiry_stage" AS ENUM('safe', 'watch', 'act_now', 'blocked');--> statement-breakpoint
CREATE TYPE "public"."po_call_outcome" AS ENUM('agreed', 'partly_available', 'cannot_supply');--> statement-breakpoint
CREATE TYPE "public"."po_line_status" AS ENUM('open', 'partial', 'received', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."po_status" AS ENUM('draft', 'confirmed', 'partially_received', 'received', 'closed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."stock_alert_outcome" AS ENUM('marked_sell_first', 'discount_decided', 'claim_started', 'quarantined', 'write_off', 'po_created');--> statement-breakpoint
CREATE TYPE "public"."stock_alert_status" AS ENUM('open', 'actioned', 'resolved', 'superseded');--> statement-breakpoint
CREATE TYPE "public"."stock_alert_type" AS ENUM('reorder', 'expiry');--> statement-breakpoint
CREATE TABLE "product_stock_policy" (
	"product_id" uuid PRIMARY KEY NOT NULL,
	"reorder_level" integer,
	"safety_stock" integer DEFAULT 0 NOT NULL,
	"green_min_days" integer,
	"yellow_min_days" integer,
	"orange_min_days" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	CONSTRAINT "product_stock_policy_reorder_level_non_negative" CHECK ("product_stock_policy"."reorder_level" is null or "product_stock_policy"."reorder_level" >= 0),
	CONSTRAINT "product_stock_policy_safety_stock_non_negative" CHECK ("product_stock_policy"."safety_stock" >= 0),
	CONSTRAINT "product_stock_policy_days_positive" CHECK (("product_stock_policy"."green_min_days" is null or "product_stock_policy"."green_min_days" >= 1)
          and ("product_stock_policy"."yellow_min_days" is null or "product_stock_policy"."yellow_min_days" >= 1)
          and ("product_stock_policy"."orange_min_days" is null or "product_stock_policy"."orange_min_days" >= 1)),
	CONSTRAINT "product_stock_policy_days_in_order" CHECK (("product_stock_policy"."green_min_days" is null or "product_stock_policy"."yellow_min_days" is null or "product_stock_policy"."green_min_days" > "product_stock_policy"."yellow_min_days")
          and ("product_stock_policy"."yellow_min_days" is null or "product_stock_policy"."orange_min_days" is null or "product_stock_policy"."yellow_min_days" > "product_stock_policy"."orange_min_days")
          and ("product_stock_policy"."green_min_days" is null or "product_stock_policy"."orange_min_days" is null or "product_stock_policy"."green_min_days" > "product_stock_policy"."orange_min_days"))
);
--> statement-breakpoint
CREATE TABLE "purchase_order_line" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"po_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"ordered_qty" integer NOT NULL,
	"received_qty" integer DEFAULT 0 NOT NULL,
	"agreed_unit_price" numeric(12, 2),
	"status" "po_line_status" DEFAULT 'open' NOT NULL,
	CONSTRAINT "purchase_order_line_ordered_positive" CHECK ("purchase_order_line"."ordered_qty" > 0),
	CONSTRAINT "purchase_order_line_received_non_negative" CHECK ("purchase_order_line"."received_qty" >= 0),
	CONSTRAINT "purchase_order_line_price_non_negative" CHECK ("purchase_order_line"."agreed_unit_price" is null or "purchase_order_line"."agreed_unit_price" >= 0),
	CONSTRAINT "purchase_order_line_status_matches_qty" CHECK (("purchase_order_line"."status" = 'open' and "purchase_order_line"."received_qty" = 0)
          or ("purchase_order_line"."status" = 'partial' and "purchase_order_line"."received_qty" > 0 and "purchase_order_line"."received_qty" < "purchase_order_line"."ordered_qty")
          or ("purchase_order_line"."status" = 'received' and "purchase_order_line"."received_qty" >= "purchase_order_line"."ordered_qty")
          or ("purchase_order_line"."status" = 'cancelled' and "purchase_order_line"."received_qty" = 0))
);
--> statement-breakpoint
CREATE TABLE "purchase_order_receipt" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"po_line_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"qty" integer NOT NULL,
	"over_received_qty" integer DEFAULT 0 NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"recorded_by" uuid NOT NULL,
	CONSTRAINT "purchase_order_receipt_qty_positive" CHECK ("purchase_order_receipt"."qty" > 0),
	CONSTRAINT "purchase_order_receipt_over_in_range" CHECK ("purchase_order_receipt"."over_received_qty" >= 0 and "purchase_order_receipt"."over_received_qty" <= "purchase_order_receipt"."qty")
);
--> statement-breakpoint
CREATE TABLE "purchase_order" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"po_number" text NOT NULL,
	"supplier_id" uuid NOT NULL,
	"status" "po_status" DEFAULT 'draft' NOT NULL,
	"alert_id" uuid,
	"call_logged_at" timestamp with time zone,
	"call_outcome" "po_call_outcome",
	"call_notes" text,
	"agreed_terms" text,
	"expected_date" date,
	"cancelled_reason" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_order_po_number_unique" UNIQUE("po_number"),
	CONSTRAINT "purchase_order_number_format" CHECK ("purchase_order"."po_number" ~ '^PO-[0-9]{4}-[0-9]{5}$'),
	CONSTRAINT "purchase_order_call_logged_together" CHECK (("purchase_order"."call_logged_at" is null) = ("purchase_order"."call_outcome" is null)),
	CONSTRAINT "purchase_order_confirmed_needs_call" CHECK (coalesce("purchase_order"."status" not in ('confirmed', 'partially_received', 'received', 'closed')
          or "purchase_order"."call_outcome" in ('agreed', 'partly_available'), false)),
	CONSTRAINT "purchase_order_agreed_needs_expected_date" CHECK ("purchase_order"."call_outcome" is null or "purchase_order"."call_outcome" = 'cannot_supply' or "purchase_order"."expected_date" is not null),
	CONSTRAINT "purchase_order_cannot_supply_is_cancelled" CHECK ("purchase_order"."call_outcome" is distinct from 'cannot_supply' or "purchase_order"."status" = 'cancelled'),
	CONSTRAINT "purchase_order_cancel_needs_reason" CHECK ("purchase_order"."status" <> 'cancelled' or "purchase_order"."cancelled_reason" is not null)
);
--> statement-breakpoint
CREATE TABLE "stock_alert" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" "stock_alert_type" NOT NULL,
	"dedupe_key" text NOT NULL,
	"product_id" uuid NOT NULL,
	"batch_id" uuid,
	"supplier_id" uuid,
	"stage" "expiry_stage",
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" "stock_alert_status" DEFAULT 'open' NOT NULL,
	"outcome" "stock_alert_outcome",
	"outcome_note" text,
	"resolution" text,
	"superseded_by" uuid,
	"po_id" uuid,
	"raised_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actioned_at" timestamp with time zone,
	"actioned_by" uuid,
	"closed_at" timestamp with time zone,
	CONSTRAINT "stock_alert_shape_matches_type" CHECK (("stock_alert"."type" = 'expiry' and "stock_alert"."batch_id" is not null and "stock_alert"."stage" is not null and "stock_alert"."stage" <> 'safe')
          or ("stock_alert"."type" = 'reorder' and "stock_alert"."batch_id" is null and "stock_alert"."stage" is null)),
	CONSTRAINT "stock_alert_outcome_logged_together" CHECK (("stock_alert"."outcome" is null) = ("stock_alert"."actioned_at" is null)
          and ("stock_alert"."outcome" is null) = ("stock_alert"."actioned_by" is null)),
	CONSTRAINT "stock_alert_status_matches_fields" CHECK (coalesce(("stock_alert"."status" = 'open' and "stock_alert"."outcome" is null and "stock_alert"."closed_at" is null)
          or ("stock_alert"."status" = 'actioned' and "stock_alert"."outcome" is not null and "stock_alert"."closed_at" is null)
          or ("stock_alert"."status" = 'resolved' and "stock_alert"."resolution" = 'auto_resolved' and "stock_alert"."closed_at" is not null)
          or ("stock_alert"."status" = 'superseded' and "stock_alert"."superseded_by" is not null and "stock_alert"."closed_at" is not null), false)),
	CONSTRAINT "stock_alert_resolution_only_when_resolved" CHECK ("stock_alert"."resolution" is null or "stock_alert"."status" = 'resolved'),
	CONSTRAINT "stock_alert_outcome_allowed" CHECK (coalesce("stock_alert"."outcome" is null
          or ("stock_alert"."type" = 'reorder' and "stock_alert"."outcome" = 'po_created')
          or ("stock_alert"."type" = 'expiry' and "stock_alert"."stage" = 'watch' and "stock_alert"."outcome" = 'marked_sell_first')
          or ("stock_alert"."type" = 'expiry' and "stock_alert"."stage" = 'act_now' and "stock_alert"."outcome" in ('discount_decided', 'claim_started'))
          or ("stock_alert"."type" = 'expiry' and "stock_alert"."stage" = 'blocked' and "stock_alert"."outcome" in ('quarantined', 'claim_started', 'write_off')), false)),
	CONSTRAINT "stock_alert_po_created_links_po" CHECK ("stock_alert"."outcome" is distinct from 'po_created' or "stock_alert"."po_id" is not null)
);
--> statement-breakpoint
ALTER TABLE "product_stock_policy" ADD CONSTRAINT "product_stock_policy_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_stock_policy" ADD CONSTRAINT "product_stock_policy_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_line" ADD CONSTRAINT "purchase_order_line_po_id_purchase_order_id_fk" FOREIGN KEY ("po_id") REFERENCES "public"."purchase_order"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_line" ADD CONSTRAINT "purchase_order_line_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_receipt" ADD CONSTRAINT "purchase_order_receipt_po_line_id_purchase_order_line_id_fk" FOREIGN KEY ("po_line_id") REFERENCES "public"."purchase_order_line"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_receipt" ADD CONSTRAINT "purchase_order_receipt_recorded_by_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_alert_id_stock_alert_id_fk" FOREIGN KEY ("alert_id") REFERENCES "public"."stock_alert"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order" ADD CONSTRAINT "purchase_order_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_alert" ADD CONSTRAINT "stock_alert_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_alert" ADD CONSTRAINT "stock_alert_superseded_by_stock_alert_id_fk" FOREIGN KEY ("superseded_by") REFERENCES "public"."stock_alert"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_alert" ADD CONSTRAINT "stock_alert_po_id_purchase_order_id_fk" FOREIGN KEY ("po_id") REFERENCES "public"."purchase_order"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_alert" ADD CONSTRAINT "stock_alert_actioned_by_user_id_fk" FOREIGN KEY ("actioned_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_order_line_po_product_unique" ON "purchase_order_line" USING btree ("po_id","product_id");--> statement-breakpoint
CREATE INDEX "purchase_order_line_product_idx" ON "purchase_order_line" USING btree ("product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "purchase_order_receipt_line_batch_unique" ON "purchase_order_receipt" USING btree ("po_line_id","batch_id");--> statement-breakpoint
CREATE INDEX "purchase_order_status_idx" ON "purchase_order" USING btree ("status");--> statement-breakpoint
CREATE INDEX "purchase_order_supplier_idx" ON "purchase_order" USING btree ("supplier_id");--> statement-breakpoint
CREATE UNIQUE INDEX "stock_alert_active_dedupe_unique" ON "stock_alert" USING btree ("dedupe_key") WHERE "stock_alert"."status" in ('open', 'actioned');--> statement-breakpoint
CREATE INDEX "stock_alert_status_type_idx" ON "stock_alert" USING btree ("status","type");--> statement-breakpoint
CREATE INDEX "stock_alert_product_idx" ON "stock_alert" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "stock_alert_batch_idx" ON "stock_alert" USING btree ("batch_id");
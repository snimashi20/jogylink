CREATE TYPE "public"."claim_status" AS ENUM('claimed', 'recovered', 'partial', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."claim_trigger_reason" AS ENUM('value', 'age', 'manual');--> statement-breakpoint
CREATE TYPE "public"."return_reason" AS ENUM('expired', 'damaged', 'quality', 'other');--> statement-breakpoint
CREATE TABLE "return" (
	"id" uuid PRIMARY KEY NOT NULL,
	"shop_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"batch_id" uuid,
	"supplier_id" uuid,
	"sale_uuid" uuid,
	"sale_line_no" integer,
	"return_unit" "unit_type" NOT NULL,
	"qty_returned" integer NOT NULL,
	"units_per_pack" integer,
	"is_partial" boolean DEFAULT false NOT NULL,
	"credit_amount" numeric(12, 2) NOT NULL,
	"unit_cost_snapshot" numeric(12, 2),
	"reason" "return_reason" NOT NULL,
	"note" text,
	"photo_url" text,
	"photo_sha256" text,
	"signature_received" boolean NOT NULL,
	"signer_name" text,
	"signature_refused_reason" text,
	"returned_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"recorded_by" uuid,
	"claim_id" uuid,
	"quarantine_exited_at" timestamp with time zone,
	CONSTRAINT "return_qty_positive" CHECK ("return"."qty_returned" > 0),
	CONSTRAINT "return_credit_positive" CHECK ("return"."credit_amount" > 0),
	CONSTRAINT "return_cost_positive_when_set" CHECK ("return"."unit_cost_snapshot" is null or "return"."unit_cost_snapshot" > 0),
	CONSTRAINT "return_sale_line_pair" CHECK (("return"."sale_uuid" is null) = ("return"."sale_line_no" is null)
          and ("return"."sale_line_no" is null or "return"."sale_line_no" > 0)),
	CONSTRAINT "return_partial_pack_rules" CHECK (("return"."return_unit" = 'piece' and "return"."is_partial" = true and "return"."units_per_pack" is not null and "return"."units_per_pack" >= 2 and "return"."qty_returned" < "return"."units_per_pack")
          or ("return"."is_partial" = false and "return"."units_per_pack" is null)
          or ("return"."return_unit" = 'weight' and "return"."units_per_pack" is null)),
	CONSTRAINT "return_note_when_other" CHECK ("return"."reason" <> 'other' or ("return"."note" is not null and length(btrim("return"."note")) > 0)),
	CONSTRAINT "return_sha256_format" CHECK ("return"."photo_sha256" is null or "return"."photo_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "return_signature_invariants" CHECK (("return"."signature_received" = true and "return"."signer_name" is not null and length(btrim("return"."signer_name")) > 0 and "return"."signature_refused_reason" is null)
          or ("return"."signature_received" = false and "return"."signature_refused_reason" is not null and length(btrim("return"."signature_refused_reason")) > 0 and "return"."signer_name" is null))
);
--> statement-breakpoint
CREATE TABLE "supplier_claim" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"supplier_id" uuid NOT NULL,
	"status" "claim_status" DEFAULT 'claimed' NOT NULL,
	"total_claimed_cost" numeric(12, 2) NOT NULL,
	"is_cost_estimated" boolean DEFAULT false NOT NULL,
	"recovered_amount" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"loss_amount" numeric(12, 2) DEFAULT '0.00' NOT NULL,
	"trigger_reason" "claim_trigger_reason",
	"outcome_note" text,
	"claimed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"created_by" uuid,
	CONSTRAINT "supplier_claim_total_positive" CHECK ("supplier_claim"."total_claimed_cost" > 0),
	CONSTRAINT "supplier_claim_loss_adds_up" CHECK ("supplier_claim"."status" = 'claimed' or "supplier_claim"."loss_amount" = "supplier_claim"."total_claimed_cost" - "supplier_claim"."recovered_amount"),
	CONSTRAINT "supplier_claim_status_invariants" CHECK (("supplier_claim"."status" = 'claimed' and "supplier_claim"."recovered_amount" = 0 and "supplier_claim"."loss_amount" = 0 and "supplier_claim"."resolved_at" is null)
          or ("supplier_claim"."status" = 'recovered' and "supplier_claim"."recovered_amount" = "supplier_claim"."total_claimed_cost" and "supplier_claim"."loss_amount" = 0 and "supplier_claim"."resolved_at" is not null)
          or ("supplier_claim"."status" = 'rejected' and "supplier_claim"."recovered_amount" = 0 and "supplier_claim"."loss_amount" = "supplier_claim"."total_claimed_cost" and "supplier_claim"."resolved_at" is not null)
          or ("supplier_claim"."status" = 'partial' and "supplier_claim"."recovered_amount" > 0 and "supplier_claim"."recovered_amount" < "supplier_claim"."total_claimed_cost" and "supplier_claim"."resolved_at" is not null)),
	CONSTRAINT "supplier_claim_note_when_resolved" CHECK ("supplier_claim"."status" = 'claimed' or ("supplier_claim"."outcome_note" is not null and length(btrim("supplier_claim"."outcome_note")) > 0))
);
--> statement-breakpoint
ALTER TABLE "return" ADD CONSTRAINT "return_shop_id_shop_id_fk" FOREIGN KEY ("shop_id") REFERENCES "public"."shop"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return" ADD CONSTRAINT "return_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return" ADD CONSTRAINT "return_recorded_by_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "return" ADD CONSTRAINT "return_claim_id_supplier_claim_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."supplier_claim"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supplier_claim" ADD CONSTRAINT "supplier_claim_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "return_shop_idx" ON "return" USING btree ("shop_id","returned_at");--> statement-breakpoint
CREATE INDEX "return_supplier_idx" ON "return" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "return_claim_idx" ON "return" USING btree ("claim_id");--> statement-breakpoint
CREATE INDEX "return_returned_at_idx" ON "return" USING btree ("returned_at");--> statement-breakpoint
CREATE INDEX "supplier_claim_supplier_idx" ON "supplier_claim" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "supplier_claim_status_idx" ON "supplier_claim" USING btree ("status");--> statement-breakpoint
CREATE INDEX "supplier_claim_claimed_at_idx" ON "supplier_claim" USING btree ("claimed_at");
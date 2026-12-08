CREATE TYPE "public"."stock_location" AS ENUM('STORE', 'LORRY', 'LORRY-QUARANTINE', 'QUARANTINE', 'DISPOSED');--> statement-breakpoint
CREATE TYPE "public"."stock_movement_kind" AS ENUM('receipt', 'transfer');--> statement-breakpoint
CREATE TABLE "stock_balance" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"location" "stock_location" NOT NULL,
	"quantity" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_balance_quantity_non_negative" CHECK ("stock_balance"."quantity" >= 0)
);
--> statement-breakpoint
CREATE TABLE "stock_movement" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"idempotency_key" text NOT NULL,
	"kind" "stock_movement_kind" NOT NULL,
	"product_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"from_location" "stock_location",
	"to_location" "stock_location",
	"quantity" integer NOT NULL,
	"recorded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_movement_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "stock_movement_quantity_positive" CHECK ("stock_movement"."quantity" > 0),
	CONSTRAINT "stock_movement_direction_valid" CHECK (("stock_movement"."kind" = 'receipt' and "stock_movement"."from_location" is null and "stock_movement"."to_location" = 'STORE')
          or ("stock_movement"."kind" = 'transfer' and "stock_movement"."from_location" is not null and "stock_movement"."to_location" is not null and "stock_movement"."from_location" <> "stock_movement"."to_location"))
);
--> statement-breakpoint
CREATE TABLE "stock_quarantine" (
	"return_id" uuid PRIMARY KEY NOT NULL,
	"product_id" uuid NOT NULL,
	"batch_id" uuid,
	"return_unit" "unit_type" NOT NULL,
	"quantity" integer NOT NULL,
	"is_partial" boolean NOT NULL,
	"recorded_by" uuid,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"claim_id" uuid,
	"outcome" text,
	"exited_at" timestamp with time zone,
	CONSTRAINT "stock_quarantine_quantity_positive" CHECK ("stock_quarantine"."quantity" > 0),
	CONSTRAINT "stock_quarantine_exit_fields_consistent" CHECK (("stock_quarantine"."claim_id" is null and "stock_quarantine"."outcome" is null and "stock_quarantine"."exited_at" is null)
          or ("stock_quarantine"."claim_id" is not null and "stock_quarantine"."outcome" in ('recovered', 'partial', 'rejected') and "stock_quarantine"."exited_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "stock_balance" ADD CONSTRAINT "stock_balance_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_balance" ADD CONSTRAINT "stock_balance_batch_id_batch_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batch"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_batch_id_batch_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batch"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_recorded_by_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_quarantine" ADD CONSTRAINT "stock_quarantine_return_id_return_id_fk" FOREIGN KEY ("return_id") REFERENCES "public"."return"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_quarantine" ADD CONSTRAINT "stock_quarantine_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_quarantine" ADD CONSTRAINT "stock_quarantine_batch_id_batch_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."batch"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_quarantine" ADD CONSTRAINT "stock_quarantine_recorded_by_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_quarantine" ADD CONSTRAINT "stock_quarantine_claim_id_supplier_claim_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."supplier_claim"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "stock_balance_batch_location_unique" ON "stock_balance" USING btree ("batch_id","location");--> statement-breakpoint
CREATE INDEX "stock_balance_product_location_idx" ON "stock_balance" USING btree ("product_id","location");--> statement-breakpoint
CREATE INDEX "stock_movement_batch_created_idx" ON "stock_movement" USING btree ("batch_id","created_at");--> statement-breakpoint
CREATE INDEX "stock_movement_product_created_idx" ON "stock_movement" USING btree ("product_id","created_at");--> statement-breakpoint
CREATE INDEX "stock_quarantine_active_idx" ON "stock_quarantine" USING btree ("exited_at","received_at");
CREATE TYPE "public"."supplier_delivery_method" AS ENUM('doorstep', 'courier');--> statement-breakpoint
CREATE TABLE "supplier" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"contact_person" text,
	"phone" text,
	"email" text,
	"address" text,
	"delivery_method" "supplier_delivery_method" NOT NULL,
	"return_terms" text,
	"lead_time_days" integer DEFAULT 3 NOT NULL,
	"quality_rating" integer,
	"quality_notes" text,
	"rating_updated_at" timestamp with time zone,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supplier_code_unique" UNIQUE("code"),
	CONSTRAINT "supplier_code_format" CHECK ("supplier"."code" ~ '^[A-Z0-9-]+$'),
	CONSTRAINT "supplier_lead_time_non_negative" CHECK ("supplier"."lead_time_days" >= 0),
	CONSTRAINT "supplier_quality_rating_range" CHECK ("supplier"."quality_rating" is null or ("supplier"."quality_rating" >= 1 and "supplier"."quality_rating" <= 5))
);
--> statement-breakpoint
CREATE TABLE "batch" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"batch_code" text NOT NULL,
	"product_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"qty_received" integer NOT NULL,
	"purchase_price" numeric(12, 2) NOT NULL,
	"production_date" date NOT NULL,
	"expiry_date" date NOT NULL,
	"held" boolean DEFAULT false NOT NULL,
	"notes" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"recorded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "batch_batch_code_unique" UNIQUE("batch_code"),
	CONSTRAINT "batch_code_format" CHECK ("batch"."batch_code" ~ '^[A-Z0-9-]+$'),
	CONSTRAINT "batch_qty_received_positive" CHECK ("batch"."qty_received" > 0),
	CONSTRAINT "batch_purchase_price_non_negative" CHECK ("batch"."purchase_price" >= 0),
	CONSTRAINT "batch_expiry_after_production" CHECK ("batch"."expiry_date" > "batch"."production_date")
);
--> statement-breakpoint
ALTER TABLE "batch" ADD CONSTRAINT "batch_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batch" ADD CONSTRAINT "batch_supplier_id_supplier_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."supplier"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "batch" ADD CONSTRAINT "batch_recorded_by_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "supplier_name_idx" ON "supplier" USING btree ("name");--> statement-breakpoint
CREATE INDEX "supplier_delivery_method_idx" ON "supplier" USING btree ("delivery_method");--> statement-breakpoint
CREATE INDEX "supplier_active_idx" ON "supplier" USING btree ("is_active");--> statement-breakpoint
CREATE INDEX "batch_product_idx" ON "batch" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "batch_supplier_idx" ON "batch" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "batch_expiry_date_idx" ON "batch" USING btree ("expiry_date");--> statement-breakpoint
CREATE INDEX "batch_supplier_product_received_idx" ON "batch" USING btree ("supplier_id","product_id","received_at");
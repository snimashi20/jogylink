CREATE TABLE "product_supplier" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"product_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"agreed_price" numeric(12, 2) NOT NULL,
	"lead_time_days" integer NOT NULL,
	"moq" integer,
	"is_preferred" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_supplier_agreed_price_non_negative" CHECK ("product_supplier"."agreed_price" >= 0),
	CONSTRAINT "product_supplier_lead_time_non_negative" CHECK ("product_supplier"."lead_time_days" >= 0),
	CONSTRAINT "product_supplier_moq_positive" CHECK ("product_supplier"."moq" is null or "product_supplier"."moq" > 0)
);
--> statement-breakpoint
ALTER TABLE "product_supplier" ADD CONSTRAINT "product_supplier_product_id_product_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."product"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_supplier" ADD CONSTRAINT "product_supplier_supplier_id_supplier_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."supplier"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "product_supplier_product_supplier_unique" ON "product_supplier" USING btree ("product_id","supplier_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_supplier_preferred_unique" ON "product_supplier" USING btree ("product_id") WHERE "product_supplier"."is_preferred" = true;--> statement-breakpoint
CREATE INDEX "product_supplier_product_idx" ON "product_supplier" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "product_supplier_supplier_idx" ON "product_supplier" USING btree ("supplier_id");
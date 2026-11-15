CREATE TABLE "finance_accounts" (
	"owner_id" text PRIMARY KEY,
	"revision" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "finance_records" (
	"owner_id" text,
	"collection" text,
	"id" text,
	"data" jsonb NOT NULL,
	CONSTRAINT "finance_records_pkey" PRIMARY KEY("owner_id","collection","id")
);
--> statement-breakpoint
ALTER TABLE "finance_records" ADD CONSTRAINT "finance_records_owner_id_finance_accounts_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "finance_accounts"("owner_id");
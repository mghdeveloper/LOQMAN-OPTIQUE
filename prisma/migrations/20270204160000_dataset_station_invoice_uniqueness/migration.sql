CREATE INDEX "DatasetEntry_invoice_key_lookup_idx"
ON "DatasetEntry"("organizationId", "branchId", "station", "invoiceNumber");

CREATE OR REPLACE FUNCTION enforce_dataset_entry_invoice_key() RETURNS trigger AS $$
DECLARE
    duplicate_id UUID;
BEGIN
    IF TG_OP = 'UPDATE'
       AND NEW."organizationId" = OLD."organizationId"
       AND NEW."branchId" = OLD."branchId"
       AND NEW."station" = OLD."station"
       AND NEW."invoiceNumber" = OLD."invoiceNumber" THEN
        RETURN NEW;
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended(
        NEW."organizationId"::text || '|' || NEW."branchId"::text || '|' || NEW."station" || '|' || NEW."invoiceNumber", 0
    ));

    SELECT "id" INTO duplicate_id
    FROM "DatasetEntry"
    WHERE "organizationId" = NEW."organizationId"
      AND "branchId" = NEW."branchId"
      AND "station" = NEW."station"
      AND "invoiceNumber" = NEW."invoiceNumber"
      AND "id" <> NEW."id"
    LIMIT 1;

    IF duplicate_id IS NOT NULL THEN
        RAISE EXCEPTION 'Invoice number already exists in this dataset table for this branch.'
            USING ERRCODE = '23505', CONSTRAINT = 'DatasetEntry_invoice_key';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "DatasetEntry_invoice_key_trigger"
BEFORE INSERT OR UPDATE OF "organizationId", "branchId", "station", "invoiceNumber"
ON "DatasetEntry"
FOR EACH ROW EXECUTE FUNCTION enforce_dataset_entry_invoice_key();

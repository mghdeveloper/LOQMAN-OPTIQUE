ALTER TABLE "SalePayment"
ADD COLUMN "notes" TEXT,
ADD COLUMN "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN "idempotencyKey" UUID,
ADD COLUMN "recordedById" UUID;

CREATE UNIQUE INDEX "SalePayment_idempotencyKey_key" ON "SalePayment"("idempotencyKey");

ALTER TABLE "SalePayment"
ADD CONSTRAINT "SalePayment_recordedById_fkey"
FOREIGN KEY ("recordedById") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "Permission" ("id", "code", "description")
VALUES (gen_random_uuid(), 'collect_invoice_payments', 'Collect outstanding invoice payments within assigned branches')
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT role."id", permission."id"
FROM "Role" role
JOIN "Permission" permission ON permission."code" = 'collect_invoice_payments'
WHERE role."name" IN ('Cashier', 'Sales Employee', 'Sales Manager', 'Optical Specialist', 'Branch Manager', 'Company Administrator', 'Group Administrator')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

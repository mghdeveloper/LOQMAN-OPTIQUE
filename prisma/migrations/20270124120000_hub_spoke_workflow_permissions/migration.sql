-- Add main hub designation for multi-branch central laboratory & assembly operations
ALTER TABLE "Branch"
ADD COLUMN "isMainHub" BOOLEAN NOT NULL DEFAULT false;

-- Add hub order flag, warranty tracking, and laboratory queue timestamp to optical orders
ALTER TABLE "OpticalOrder"
ADD COLUMN "isHubOrder" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "warrantyIncluded" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "warrantyDetails" TEXT,
ADD COLUMN "warrantyExpiresAt" TIMESTAMP(3),
ADD COLUMN "labQueuedAt" TIMESTAMP(3);

CREATE INDEX "OpticalOrder_organizationId_labQueuedAt_priority_idx"
ON "OpticalOrder"("organizationId", "labQueuedAt", "priority");

-- Track manual price entry / override vs catalog pricing on optical order lines
ALTER TABLE "OpticalOrderItem"
ADD COLUMN "catalogUnitPrice" DECIMAL(14, 2),
ADD COLUMN "isManualPrice" BOOLEAN NOT NULL DEFAULT false;

-- Allow templates to select STANDARD or HUB_SPOKE workflow mode
ALTER TABLE "OpticalWorkflowTemplate"
ADD COLUMN "workflowMode" TEXT NOT NULL DEFAULT 'STANDARD';

-- Seed explicit per-step workflow permissions so any role or employee can be granted any individual step
INSERT INTO "Permission" ("id", "code", "description")
VALUES
  (gen_random_uuid(), 'workflow_step_intake', 'Create optical orders, attach forms/photos/warranty, and prepare for dispatch'),
  (gen_random_uuid(), 'workflow_step_outbound_delivery', 'Pick up and deliver orders from branches to the main branch hub'),
  (gen_random_uuid(), 'workflow_step_main_reception', 'Receive and inspect orders arriving at the main branch hub'),
  (gen_random_uuid(), 'workflow_step_forward_lens_specs', 'Forward lens prescription specifications to the supplier coordinator'),
  (gen_random_uuid(), 'workflow_step_supplier_lens_order', 'Coordinate lens orders with suppliers and confirm lens arrival'),
  (gen_random_uuid(), 'workflow_step_verify_lenses', 'Verify arrived lenses against the original order specifications'),
  (gen_random_uuid(), 'workflow_step_lab_cutting', 'Manage laboratory queue, cutting and fitting, and retrieval from lab'),
  (gen_random_uuid(), 'workflow_step_final_assembly', 'Mount lenses, clean eyewear, pack case and accessories'),
  (gen_random_uuid(), 'workflow_step_final_qc', 'Perform final quality inspection before dispatch or sales handover'),
  (gen_random_uuid(), 'workflow_step_return_delivery', 'Deliver finished eyewear from the main branch back to the origin branch'),
  (gen_random_uuid(), 'workflow_step_branch_reception', 'Confirm finished eyewear arrived in good condition at the origin branch'),
  (gen_random_uuid(), 'workflow_step_customer_delivery', 'Notify customer, collect remaining balance, prepare insurance docs, and hand over order'),
  (gen_random_uuid(), 'workflow_manual_price_override', 'Override catalog unit prices manually on optical orders with audit logging')
ON CONFLICT ("code") DO UPDATE SET "description" = EXCLUDED."description";

-- Assign defaults to existing organization roles (admins can freely reassign any step per role or employee)
WITH role_permissions("roleName", "permissionCode") AS (
  VALUES
    ('Super Administrator', 'workflow_step_intake'),
    ('Super Administrator', 'workflow_step_outbound_delivery'),
    ('Super Administrator', 'workflow_step_main_reception'),
    ('Super Administrator', 'workflow_step_forward_lens_specs'),
    ('Super Administrator', 'workflow_step_supplier_lens_order'),
    ('Super Administrator', 'workflow_step_verify_lenses'),
    ('Super Administrator', 'workflow_step_lab_cutting'),
    ('Super Administrator', 'workflow_step_final_assembly'),
    ('Super Administrator', 'workflow_step_final_qc'),
    ('Super Administrator', 'workflow_step_return_delivery'),
    ('Super Administrator', 'workflow_step_branch_reception'),
    ('Super Administrator', 'workflow_step_customer_delivery'),
    ('Super Administrator', 'workflow_manual_price_override'),
    ('Company Administrator', 'workflow_step_intake'),
    ('Company Administrator', 'workflow_step_outbound_delivery'),
    ('Company Administrator', 'workflow_step_main_reception'),
    ('Company Administrator', 'workflow_step_forward_lens_specs'),
    ('Company Administrator', 'workflow_step_supplier_lens_order'),
    ('Company Administrator', 'workflow_step_verify_lenses'),
    ('Company Administrator', 'workflow_step_lab_cutting'),
    ('Company Administrator', 'workflow_step_final_assembly'),
    ('Company Administrator', 'workflow_step_final_qc'),
    ('Company Administrator', 'workflow_step_return_delivery'),
    ('Company Administrator', 'workflow_step_branch_reception'),
    ('Company Administrator', 'workflow_step_customer_delivery'),
    ('Company Administrator', 'workflow_manual_price_override'),
    ('Branch Manager', 'workflow_step_intake'),
    ('Branch Manager', 'workflow_step_main_reception'),
    ('Branch Manager', 'workflow_step_forward_lens_specs'),
    ('Branch Manager', 'workflow_step_verify_lenses'),
    ('Branch Manager', 'workflow_step_lab_cutting'),
    ('Branch Manager', 'workflow_step_final_assembly'),
    ('Branch Manager', 'workflow_step_final_qc'),
    ('Branch Manager', 'workflow_step_branch_reception'),
    ('Branch Manager', 'workflow_step_customer_delivery'),
    ('Branch Manager', 'workflow_manual_price_override'),
    ('Sales Manager', 'workflow_step_intake'),
    ('Sales Manager', 'workflow_step_branch_reception'),
    ('Sales Manager', 'workflow_step_customer_delivery'),
    ('Sales Manager', 'workflow_manual_price_override'),
    ('Optical Specialist', 'workflow_step_intake'),
    ('Optical Specialist', 'workflow_step_main_reception'),
    ('Optical Specialist', 'workflow_step_forward_lens_specs'),
    ('Optical Specialist', 'workflow_step_verify_lenses'),
    ('Optical Specialist', 'workflow_step_lab_cutting'),
    ('Optical Specialist', 'workflow_step_final_assembly'),
    ('Optical Specialist', 'workflow_step_final_qc'),
    ('Optical Specialist', 'workflow_step_branch_reception'),
    ('Optical Specialist', 'workflow_step_customer_delivery'),
    ('Sales Employee', 'workflow_step_intake'),
    ('Sales Employee', 'workflow_step_branch_reception'),
    ('Sales Employee', 'workflow_step_customer_delivery'),
    ('Purchasing Manager', 'workflow_step_supplier_lens_order'),
    ('Cashier', 'workflow_step_customer_delivery')
)
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM role_permissions rp
JOIN "Role" r ON r."name" = rp."roleName"
JOIN "Permission" p ON p."code" = rp."permissionCode"
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

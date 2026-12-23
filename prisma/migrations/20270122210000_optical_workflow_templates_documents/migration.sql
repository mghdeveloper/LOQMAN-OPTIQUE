ALTER TABLE "OpticalOrder"
  ADD COLUMN "workflowTemplateId" UUID,
  ADD COLUMN "workflowTemplateVersion" INTEGER,
  ADD COLUMN "workflowTemplateSnapshot" JSONB;

ALTER TABLE "InsuranceClaimRequest"
  ALTER COLUMN "saleId" DROP NOT NULL,
  ADD COLUMN "opticalOrderId" UUID;

CREATE UNIQUE INDEX "InsuranceClaimRequest_opticalOrderId_key"
  ON "InsuranceClaimRequest"("opticalOrderId");

ALTER TABLE "InsuranceClaimRequest"
  ADD CONSTRAINT "InsuranceClaimRequest_opticalOrderId_fkey"
  FOREIGN KEY ("opticalOrderId") REFERENCES "OpticalOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "OpticalWorkflowTemplate" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "branchId" UUID,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  "isDefault" BOOLEAN NOT NULL DEFAULT FALSE,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "requiresFrame" BOOLEAN NOT NULL DEFAULT FALSE,
  "requiresInsurance" BOOLEAN NOT NULL DEFAULT FALSE,
  "requiresLens" BOOLEAN NOT NULL DEFAULT FALSE,
  "requiresAccessories" BOOLEAN NOT NULL DEFAULT FALSE,
  "defaultDueDays" INTEGER NOT NULL DEFAULT 3,
  "escalationAfterDays" INTEGER NOT NULL DEFAULT 2,
  "defaultDepartment" TEXT,
  "createdById" UUID NOT NULL,
  "updatedById" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OpticalWorkflowTemplate_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OpticalWorkflowTemplate_defaultDueDays_check" CHECK ("defaultDueDays" BETWEEN 0 AND 365),
  CONSTRAINT "OpticalWorkflowTemplate_escalationAfterDays_check" CHECK ("escalationAfterDays" BETWEEN 1 AND 365)
);

CREATE TABLE "OpticalWorkflowDocument" (
  "id" UUID NOT NULL,
  "organizationId" UUID NOT NULL,
  "branchId" UUID NOT NULL,
  "orderId" UUID NOT NULL,
  "stageId" UUID,
  "documentKey" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "category" TEXT NOT NULL,
  "originalName" TEXT NOT NULL,
  "storageKey" TEXT NOT NULL,
  "mediaType" TEXT NOT NULL,
  "byteSize" INTEGER NOT NULL,
  "sha256" TEXT NOT NULL,
  "uploadedById" UUID NOT NULL,
  "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OpticalWorkflowDocument_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OpticalWorkflowDocument_version_check" CHECK ("version" > 0),
  CONSTRAINT "OpticalWorkflowDocument_byteSize_check" CHECK ("byteSize" > 0)
);

CREATE INDEX "OpticalWorkflowTemplate_organizationId_branchId_isActive_isDefault_idx"
  ON "OpticalWorkflowTemplate"("organizationId", "branchId", "isActive", "isDefault");
CREATE UNIQUE INDEX "OpticalWorkflowTemplate_org_global_name_key"
  ON "OpticalWorkflowTemplate"("organizationId", "name") WHERE "branchId" IS NULL;
CREATE UNIQUE INDEX "OpticalWorkflowTemplate_org_branch_name_key"
  ON "OpticalWorkflowTemplate"("organizationId", "branchId", "name") WHERE "branchId" IS NOT NULL;
CREATE UNIQUE INDEX "OpticalWorkflowTemplate_one_default_per_scope_key"
  ON "OpticalWorkflowTemplate"("organizationId", COALESCE("branchId", '00000000-0000-0000-0000-000000000000'::UUID))
  WHERE "isActive" AND "isDefault";

CREATE UNIQUE INDEX "OpticalWorkflowDocument_storageKey_key" ON "OpticalWorkflowDocument"("storageKey");
CREATE UNIQUE INDEX "OpticalWorkflowDocument_orderId_documentKey_version_key"
  ON "OpticalWorkflowDocument"("orderId", "documentKey", "version");
CREATE INDEX "OpticalWorkflowDocument_organizationId_branchId_orderId_category_uploadedAt_idx"
  ON "OpticalWorkflowDocument"("organizationId", "branchId", "orderId", "category", "uploadedAt");
CREATE INDEX "OpticalWorkflowDocument_stageId_uploadedAt_idx"
  ON "OpticalWorkflowDocument"("stageId", "uploadedAt");

ALTER TABLE "OpticalWorkflowTemplate"
  ADD CONSTRAINT "OpticalWorkflowTemplate_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalWorkflowTemplate_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalWorkflowTemplate_createdById_fkey"
  FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalWorkflowTemplate_updatedById_fkey"
  FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "OpticalOrder"
  ADD CONSTRAINT "OpticalOrder_workflowTemplateId_fkey"
  FOREIGN KEY ("workflowTemplateId") REFERENCES "OpticalWorkflowTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "OpticalWorkflowDocument"
  ADD CONSTRAINT "OpticalWorkflowDocument_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalWorkflowDocument_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalWorkflowDocument_orderId_fkey"
  FOREIGN KEY ("orderId") REFERENCES "OpticalOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalWorkflowDocument_stageId_fkey"
  FOREIGN KEY ("stageId") REFERENCES "OpticalOrderWorkflowStage"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "OpticalWorkflowDocument_uploadedById_fkey"
  FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "OpticalWorkflowTemplate" (
  "id", "organizationId", "name", "description", "isActive", "isDefault", "revision",
  "createdById", "updatedById", "createdAt", "updatedAt"
)
SELECT gen_random_uuid(), organization."id", 'Standard optical order',
  'Default workflow template. Configure required components and stage service targets to match branch operations.',
  TRUE, TRUE, 1, users."id", users."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "Organization" organization
JOIN LATERAL (
  SELECT "id" FROM "User" WHERE "organizationId" = organization."id" ORDER BY "createdAt", "id" LIMIT 1
) users ON TRUE
WHERE NOT EXISTS (
  SELECT 1 FROM "OpticalWorkflowTemplate" template
  WHERE template."organizationId" = organization."id" AND template."branchId" IS NULL AND template."isDefault"
);

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT role."id", permission."id"
FROM "Role" role
JOIN "Permission" permission
  ON permission."code" = CASE
    WHEN role."name" IN ('Global Operations Manager', 'Regional Manager', 'Sales Employee', 'Read-only Executive')
      THEN 'view_optical_workflow'
    WHEN role."name" IN ('Group Administrator', 'Company Administrator', 'Branch Manager', 'Sales Manager', 'Optical Specialist')
      THEN 'manage_optical_workflow'
    ELSE NULL
  END
WHERE NOT EXISTS (
  SELECT 1 FROM "RolePermission" existing
  WHERE existing."roleId" = role."id" AND existing."permissionId" = permission."id"
);

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT role."id", permission."id"
FROM "Role" role
JOIN "Permission" permission ON permission."code" = 'view_optical_workflow'
WHERE role."name" IN ('Group Administrator', 'Company Administrator', 'Branch Manager', 'Sales Manager', 'Optical Specialist')
  AND NOT EXISTS (
    SELECT 1 FROM "RolePermission" existing
    WHERE existing."roleId" = role."id" AND existing."permissionId" = permission."id"
  );

UPDATE "OpticalOrder" order_record
SET "workflowTemplateId" = template."id",
    "workflowTemplateVersion" = template."revision",
    "workflowTemplateSnapshot" = jsonb_build_object(
      'name', template."name",
      'revision', template."revision",
      'requiresFrame', FALSE,
      'requiresInsurance', FALSE,
      'requiresLens', EXISTS (
        SELECT 1 FROM "LensProcurementRequirement" requirement
        WHERE requirement."opticalOrderId" = order_record."id"
      ),
      'requiresAccessories', FALSE,
      'defaultDueDays', template."defaultDueDays",
      'escalationAfterDays', template."escalationAfterDays",
      'defaultDepartment', template."defaultDepartment",
      'legacyBackfill', TRUE
    )
FROM "OpticalWorkflowTemplate" template
WHERE template."organizationId" = order_record."organizationId"
  AND template."branchId" IS NULL
  AND template."isDefault"
  AND order_record."workflowTemplateId" IS NULL;

WITH legacy_orders AS (
  SELECT order_record.*,
    EXISTS (
      SELECT 1 FROM "LensProcurementRequirement" requirement
      WHERE requirement."opticalOrderId" = order_record."id"
    ) AS "requiresLens",
    NOT EXISTS (
      SELECT 1 FROM "LensProcurementRequirement" requirement
      WHERE requirement."opticalOrderId" = order_record."id" AND requirement."status" <> 'RECEIVED'
    ) AS "allLensesReceived"
  FROM "OpticalOrder" order_record
  WHERE order_record."status" <> 'CANCELLED'
    AND NOT EXISTS (
    SELECT 1 FROM "OpticalOrderWorkflowStage" existing WHERE existing."orderId" = order_record."id"
  )
)
INSERT INTO "OpticalOrderWorkflowStage" (
  "id", "organizationId", "branchId", "orderId", "code", "label", "sequence", "status",
  "required", "dependsOnCodes", "assignedEmployeeId", "dueAt", "completedAt", "createdAt", "updatedAt"
)
SELECT gen_random_uuid(), legacy."organizationId", legacy."branchId", legacy."id", stages.code, stages.label,
  stages.sequence, stages.status, TRUE, stages.dependencies::JSONB, legacy."assignedEmployeeId",
  CASE WHEN stages.status IN ('READY', 'IN_PROGRESS')
    THEN CURRENT_TIMESTAMP + COALESCE(template."defaultDueDays", 3) * INTERVAL '1 day' ELSE NULL END,
  CASE WHEN stages.status = 'COMPLETED' THEN legacy."updatedAt" ELSE NULL END,
  legacy."createdAt", legacy."updatedAt"
FROM legacy_orders legacy
LEFT JOIN "OpticalWorkflowTemplate" template ON template."id" = legacy."workflowTemplateId"
CROSS JOIN LATERAL (
  SELECT * FROM (VALUES
    ('ORDER_REGISTRATION', 'Order registration', 10, 'COMPLETED', '[]'),
    ('DOCUMENT_PREPARATION', 'Document preparation', 20,
      CASE WHEN legacy."status" = 'NEW' THEN 'READY' ELSE 'COMPLETED' END, '["ORDER_REGISTRATION"]'),
    ('ASSEMBLY', 'Assembly and fitting', 70,
      CASE
        WHEN legacy."status" = 'IN_LABORATORY' THEN 'IN_PROGRESS'
        WHEN legacy."status" IN ('QUALITY_CONTROL', 'READY', 'CUSTOMER_NOTIFIED', 'DELIVERED') THEN 'COMPLETED'
        WHEN legacy."status" = 'NEW' OR (legacy."requiresLens" AND NOT legacy."allLensesReceived") THEN 'BLOCKED'
        ELSE 'READY'
      END,
      CASE WHEN legacy."requiresLens" THEN '["DOCUMENT_PREPARATION","LENS_PROCUREMENT"]' ELSE '["DOCUMENT_PREPARATION"]' END),
    ('FINAL_QUALITY_CONTROL', 'Final quality control', 80,
      CASE
        WHEN legacy."status" = 'QUALITY_CONTROL' THEN 'IN_PROGRESS'
        WHEN legacy."status" IN ('READY', 'CUSTOMER_NOTIFIED', 'DELIVERED') THEN 'COMPLETED'
        ELSE 'BLOCKED'
      END, '["ASSEMBLY"]'),
    ('READY_FOR_CUSTOMER', 'Ready for customer', 90,
      CASE WHEN legacy."status" IN ('READY', 'CUSTOMER_NOTIFIED', 'DELIVERED') THEN 'COMPLETED' ELSE 'BLOCKED' END,
      '["FINAL_QUALITY_CONTROL"]'),
    ('CUSTOMER_NOTIFICATION', 'Customer notification', 100,
      CASE WHEN legacy."status" IN ('CUSTOMER_NOTIFIED', 'DELIVERED') THEN 'COMPLETED'
           WHEN legacy."status" = 'READY' THEN 'READY' ELSE 'BLOCKED' END,
      '["READY_FOR_CUSTOMER"]'),
    ('DELIVERED', 'Delivered to customer', 110,
      CASE WHEN legacy."status" = 'DELIVERED' THEN 'COMPLETED' ELSE 'BLOCKED' END,
      '["CUSTOMER_NOTIFICATION"]')
  ) AS core(code, label, sequence, status, dependencies)

  UNION ALL

  SELECT 'LENS_PROCUREMENT', 'Lens procurement and inspection', 50,
    CASE WHEN legacy."allLensesReceived" THEN 'COMPLETED' ELSE 'READY' END,
    '["DOCUMENT_PREPARATION"]'
  WHERE legacy."requiresLens"
) AS stages(code, label, sequence, status, dependencies);

INSERT INTO "OpticalOrderWorkflowEvent" (
  "id", "organizationId", "branchId", "orderId", "stageId", "actorNameSnapshot",
  "action", "newStatus", "notes", "createdAt"
)
SELECT gen_random_uuid(), stage."organizationId", stage."branchId", stage."orderId", stage."id",
  'Legacy workflow migration', 'LEGACY_STATUS_IMPORTED', stage."status",
  'Status inferred from the existing optical order state during migration; this is not an individual stage confirmation.',
  CURRENT_TIMESTAMP
FROM "OpticalOrderWorkflowStage" stage
WHERE NOT EXISTS (
  SELECT 1 FROM "OpticalOrderWorkflowEvent" event
  WHERE event."stageId" = stage."id"
);

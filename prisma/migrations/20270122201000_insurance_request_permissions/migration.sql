INSERT INTO "Permission" ("id", "code", "description") VALUES
  (gen_random_uuid(), 'view_insurance_requests', 'View insurance paperwork requests within assigned branches'),
  (gen_random_uuid(), 'create_insurance_requests', 'Create customer insurance paperwork requests'),
  (gen_random_uuid(), 'manage_insurance_requests', 'Process and update insurance paperwork requests within assigned branches')
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT role."id", permission."id"
FROM "Role" role
JOIN "Permission" permission ON permission."code" IN ('view_insurance_requests', 'create_insurance_requests', 'manage_insurance_requests')
WHERE role."name" IN ('Company Administrator', 'Group Administrator', 'Branch Manager', 'Sales Manager')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT role."id", permission."id"
FROM "Role" role
JOIN "Permission" permission ON permission."code" = 'create_insurance_requests'
WHERE role."name" IN ('Cashier', 'Sales Employee', 'Optical Specialist')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

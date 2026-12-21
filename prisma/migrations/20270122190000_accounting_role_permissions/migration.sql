INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT role."id", permission."id"
FROM "Role" role
JOIN "Permission" permission ON permission."code" = 'manage_accounting'
WHERE role."name" IN ('Accountant', 'Finance Manager')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

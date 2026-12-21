INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT role."id", permission."id"
FROM "Role" role
JOIN "Permission" permission ON permission."code" = 'view_sales'
WHERE role."name" IN ('Accountant', 'Finance Manager', 'Auditor')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

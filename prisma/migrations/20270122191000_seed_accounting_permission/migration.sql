INSERT INTO "Permission" ("id", "code", "description")
VALUES (gen_random_uuid(), 'manage_accounting', 'Manage chart of accounts, fiscal periods and journals')
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT role."id", permission."id"
FROM "Role" role
JOIN "Permission" permission ON permission."code" = 'manage_accounting'
WHERE role."name" IN ('Accountant', 'Finance Manager', 'Company Administrator', 'Group Administrator')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

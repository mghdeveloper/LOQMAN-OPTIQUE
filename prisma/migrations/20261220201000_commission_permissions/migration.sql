INSERT INTO "Permission" ("id", "code", "description")
VALUES
  (gen_random_uuid(), 'approve_commissions', 'Approve employee commission payouts'),
  (gen_random_uuid(), 'pay_commissions', 'Record approved commission payouts in finance')
ON CONFLICT ("code") DO NOTHING;

WITH role_permissions("roleName", "permissionCode") AS (
  VALUES
    ('Company Administrator', 'approve_commissions'),
    ('Company Administrator', 'pay_commissions'),
    ('Group Administrator', 'approve_commissions'),
    ('Group Administrator', 'pay_commissions'),
    ('Finance Manager', 'approve_commissions'),
    ('Finance Manager', 'pay_commissions')
)
INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT role."id", permission."id"
FROM role_permissions assignment
JOIN "Role" role ON role."name" = assignment."roleName"
JOIN "Permission" permission ON permission."code" = assignment."permissionCode"
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

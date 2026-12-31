INSERT INTO "UserBranchAccess" ("userId", "branchId")
SELECT DISTINCT u."id", b."id"
FROM "User" u
JOIN "UserRole" ur ON ur."userId" = u."id"
JOIN "Role" r ON r."id" = ur."roleId" AND r."organizationId" = u."organizationId"
JOIN "Branch" b ON b."organizationId" = u."organizationId"
WHERE r."name" = 'Super Administrator'
ON CONFLICT ("userId", "branchId") DO NOTHING;

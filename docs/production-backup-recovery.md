# Production backup and recovery runbook

This is the required operator procedure before production migrations. It does not mean a production backup has been created or a restore has been verified.

## Before a migration

1. Confirm the target, application release, current migration status and maintenance window with the system owner.
2. Ensure the managed PostgreSQL service has point-in-time recovery enabled and a recent automated backup. Record the recovery point and the approved recovery point/time objectives.
3. Create a separate encrypted, access-controlled logical backup. Keep the database URL in the operator's secret environment; do not put credentials in command history, logs or this repository.

   ```powershell
   pg_dump --format=custom --no-owner --file="$env:BACKUP_DIR\loqman-optique-before-migration.dump" $env:DATABASE_URL
   ```

4. Verify the archive can be listed:

   ```powershell
   pg_restore --list "$env:BACKUP_DIR\loqman-optique-before-migration.dump"
   ```

5. Back up private workflow documents and other uploaded files separately, preserving access controls and object metadata. A database dump alone does not include those files.
6. Restore both backup sets into an isolated recovery environment and run read-only integrity checks plus the PostgreSQL test suite. Record the restore result, duration, and owner.
7. Only after approval, run `npx prisma migrate status` against the target, review the exact migrations, and deploy with `npm run db:deploy`. Never use `migrate dev` against production.

## Recovery

1. Stop writes or put the application into the approved maintenance mode.
2. Select the recovery point with the incident owner. Restore into a new isolated database first; do not overwrite the only production copy during diagnosis.
3. Restore private uploads from the matching backup point. Confirm the document storage path and permissions.
4. Run schema status, representative order/payment/workflow reads, audit-history checks, and the PostgreSQL integrity suite against the restored environment.
5. Switch application connections only after validation and owner approval. Preserve the failed database for investigation according to retention policy.

## Release rollback

Database migrations are not assumed to be reversible. If an application release fails after a schema migration, first assess whether the prior application can safely read the new schema. Otherwise restore the verified pre-migration backup into a replacement database and coordinate application cutover. Do not delete or overwrite the only backup.

Production owners must fill in the provider, backup location, encryption/retention policy, recovery objectives, contacts, and last successful restore date in their controlled operations record. None of those production values belongs in source control.

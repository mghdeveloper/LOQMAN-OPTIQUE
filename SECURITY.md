# Security

- Passwords use bcrypt hashes; the application does not ship a default production password.
- Session tokens are random, stored as SHA-256 hashes, revocable, time-limited and delivered with HTTP-only, SameSite cookies.
- Initial Super Administrator creation is a one-time local CLI bootstrap that fails if a user already exists.
- Employee account requests remain pending until an administrator approves them; approval cannot be performed by the requester.
- Account invitations are single-use, hashed at rest and expire after 48 hours.
- Authorization is checked on the server for module rendering, search and mutation actions; organization/branch IDs from clients are verified.
- Branch lifecycle state is checked by server actions before POS and other normal branch operations; branch activation is blocked until audited readiness approval.
- Group-wide scope is explicit through `view_all_branches`; branch-management capability does not automatically grant consolidated access.
- Cashier permissions are checked during readiness so an active cashier account cannot also hold procurement, inventory, finance, pricing, refund, or administrative capabilities.
- Dashboard metrics are queried from PostgreSQL and do not use production sample records.
- Prescription data is excluded from global search and has an access-log model.
- Monetary database fields use decimals. POS totals and inventory writes are computed/validated on the server.
- Important business mutations record audit events. The Stage 8 PostgreSQL migration also adds a trigger that rejects ordinary UPDATE/DELETE against `AuditLog`; database owners with DDL or trigger privileges can still alter this control, so database administrators and backups remain part of the trust boundary.
- Keep `.env` private; only `.env.example` is tracked. Configure production secrets in a secret manager.

This V1 does not yet include MFA, login throttling, configured external file storage, or email delivery. Browser notification alerts require Chrome permission and the ERP page to remain open; server push is not configured. Test-sale readiness currently requires an authorized administrator's audited confirmation after the manual POS test; the setup flow does not synthesize a financial sale. The local database migration status does not establish production status. Follow [the backup and recovery runbook](./docs/production-backup-recovery.md) before any production migration.

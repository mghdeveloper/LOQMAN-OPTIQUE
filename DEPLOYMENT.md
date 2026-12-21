# Deployment

1. Provision PostgreSQL and a restricted application database user.
2. Configure `DATABASE_URL` and `NEXT_PUBLIC_APP_URL` through the deployment platform's secret manager.
3. Run `npm ci`, `npm run db:deploy`, `npm run db:generate`, `npm run typecheck`, and `npm run build` in the release pipeline.
4. Bootstrap the first administrator once against the production database using a controlled operator session.
5. Run `npm start` behind HTTPS and a trusted reverse proxy.
6. Schedule encrypted database backups and test restore procedures.

Product images are stored outside the public directory under `data/product-images` by default. Set `PRODUCT_IMAGE_STORAGE_DIR` to a persistent path on the application host, and include that directory in backups. For multi-instance deployments, configure a shared persistent volume at the same path on every application instance.

Use secure cookies over HTTPS. Do not enable public demo data in production. Do not deploy until the migration status is clean and the first administrator can authenticate.

The current V1 does not yet include a background worker, external mail delivery, MFA, or production observability integration.

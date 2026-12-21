# Architecture

Next.js App Router, React, TypeScript, Tailwind CSS, Prisma 7 and PostgreSQL form the application stack.

Server Components are the default. Interactive UI uses Client Components. Prisma access is centralized in `lib/prisma.ts`; authentication/session and permission resolution is in `lib/auth.ts`; mutations and their server authorization are in `app/actions.ts`.

- `app/` — routes, layouts and server actions
- `components/` — interactive UI and shared shell
- `lib/` — PostgreSQL client and session authorization
- `prisma/` — schema, versioned migrations, seed and first-admin CLI

Inventory changes use optimistic version checks and write an inventory movement in the same transaction. POS checkout writes sale lines, stock movements, payments and an audit log inside a serializable transaction. Account activation tokens are stored hashed and have a fixed expiry.

The UI includes routed foundations for all requested ERP areas, but not every module workflow is implemented in this V1. Consult the README and API documentation for the implemented functional scope.

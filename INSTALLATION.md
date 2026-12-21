# Installation

## Requirements

- Node.js 20.9+
- npm
- PostgreSQL 15+

## Windows PowerShell

```powershell
cd "d:\Webs\stores\v1\v1 global\loqman-optique"
npm install
Copy-Item .env.example .env
```

Set `DATABASE_URL` in the local `.env` file to valid PostgreSQL credentials. Keep `.env` private and untracked.

```powershell
npm run db:deploy
npm run db:generate
npm run db:bootstrap-admin
npm run typecheck
npm run lint
npm run dev
```

The bootstrap command is interactive and creates the first active, verified administrator. Do not create a public administrator signup route.

# Transfer Set

Prepare, print and save property transfer documents.

- **Hosting:** Cloudflare Workers (TanStack Start)
- **Database:** Cloudflare D1 (free, never pauses)
- **Accounts:** Google sign-in (any Gmail), login session kept in D1
- **Records:** saved to each user's own Google Drive

## Set up and deploy
Follow **[DEPLOY-CLOUDFLARE.md](./DEPLOY-CLOUDFLARE.md)** (D1 database, Google sign-in, variables, deploy).
Google Drive details: [GOOGLE-DRIVE-SETUP.md](./GOOGLE-DRIVE-SETUP.md).

## Development
```sh
npm install
cp .dev.vars.example .dev.vars   # fill in
npm run db:migrate:local
npm run cf:dev                   # http://localhost:8787 (needs the D1 binding, so not `npm run dev`)
npm test
```

## Where things are
- `migrations/` - D1 schema (`0001_init.sql`)
- `src/lib/db.server.ts` - D1 access; `src/lib/session.server.ts` - Google login + sessions
- `src/lib/files.server.ts` - saved files, activity, profile (limits and history live here)
- `src/routes/api.auth.*` - Google sign-in / sign-out endpoints

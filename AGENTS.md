## Platform
Hosted on Cloudflare Workers with a Cloudflare D1 database (binding `DB`, schema in `migrations/`). The project is no
longer connected to Lovable or Supabase. Change the schema by adding a new numbered file in `migrations/` and running
`npm run db:migrate:remote`; never edit an applied migration.

## Project rules
- The original tool lives unchanged in `public/pdt/tool.html` and is embedded via same-origin iframe; the React app talks to it only through `window.PDT_BRIDGE` (appended script at the end of that file). Why: preserves every existing tool feature and template byte-for-byte.
- To update the tool from a new export, strip the host `toolStore`/fetch-proxy shim scripts at the top and re-append the bridge script. Why: the shim routes fetch to a parent window and breaks saving.
- User files, profiles and activity are read/written only through server functions (`src/lib/files.functions.ts`) that check the HttpOnly login cookie (`src/lib/session.server.ts`) and filter every query by the signed-in user's id; `activity_log` is written only by `src/lib/files.server.ts`. Why: permissions enforced on the backend, history cannot be faked.
- Visitors sign in with Google only (authorization-code flow + PKCE in `src/routes/api.auth.google.*`); sessions are random tokens whose SHA-256 hash is stored in D1 (`sessions`). Why: no email service is needed and a database leak does not expose live logins.
- Owner panel (`/admin`) uses `ADMIN_USERNAME`/`ADMIN_PASSWORD` secrets and an HMAC-signed HttpOnly cookie (`src/lib/admin-session.server.ts`); no owner accounts in the database. Why: no public admin registration.
- Shared templates are stored by `src/routes/pdt.api.config.ts` as the exact JSON text the tool sends (public GET, owner-only PUT). Why: the tool verifies saves by comparing JSON text byte-for-byte.
- Saved files store only the tool's fill state (`fillOnly`, no `doc` pages) and the per-account file cap is enforced by one atomic INSERT in `createFile` (`src/lib/files.server.ts`), with the limits in `src/lib/limits.ts`. The same code computes `filled_count` (non-empty form fields) shown in file lists; `page_count` is deprecated and forced to 0. Why: storage limits must hold on the backend, not just in the UI.
- D1 rows are limited to 2 MB, so shared templates are stored in 300 KB chunks (`src/lib/templates.server.ts`).
- Home page texts live in the `home_content` row (id 1) as JSON, read publicly via `getHomeContent` and saved only by the owner panel via `saveHomeContent` (`src/lib/home.functions.ts`); `normalizeHome` falls back to defaults per field. Why: the owner edits the welcome page without code changes and a bad save can never blank the page.
- Tool look (name, green theme, print window design) is changed only by the appended `#ts-theme` style block at the end of `public/pdt/tool.html`, never by editing the tool's controls or logic. Why: print and template settings must keep working exactly as before.

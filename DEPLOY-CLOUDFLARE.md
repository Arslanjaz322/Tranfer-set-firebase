# Transfer Set on Cloudflare (free D1 database + Google sign-in)

This version no longer uses Supabase or Lovable. Everything runs on Cloudflare's free plan:

| What | Where |
|---|---|
| Website + server code | Cloudflare Worker (`tranfer-set`) |
| Database (users, saved files, activity, templates, logo, home texts) | **Cloudflare D1** (free, never pauses) |
| Sign up / sign in | **Google** (any Gmail account) - your own login code, no extra service |
| Records (images, PDFs) | each user's **own Google Drive** (browser talks to Drive directly) |
| Owner panel | `/admin` (username + password you choose) |

Email-and-password sign-up was removed on purpose: it needs an email service for verification and
password reset. Google sign-in covers Gmail users without any of that.

---

## Part 1 - Create the D1 database (once, 5 minutes)

Run these on your computer inside the project folder (Node 20+ installed, `npm install` done):

```
npx wrangler login
npx wrangler d1 create transfer-set-db
```

Wrangler prints a `database_id` (a long code like `1a2b3c4d-....`).
Open `wrangler.jsonc` and replace `REPLACE_WITH_YOUR_D1_DATABASE_ID` with it. Commit that change.

Create the tables:

```
npm run db:migrate:remote
```

(That runs `migrations/0001_init.sql` on your real database. Answer `y` when asked.)

To check: Cloudflare dashboard -> Storage & databases -> D1 -> `transfer-set-db` -> Tables
(you should see users, sessions, documents, activity_log, site_config ...).

## Part 2 - Google sign-in (10 minutes)

1. https://console.cloud.google.com -> create/select a project.
2. **APIs & Services -> Library -> Google Drive API -> Enable** (needed for the Records page).
3. **APIs & Services -> OAuth consent screen**
   - User type **External**, fill app name + your email.
   - Scopes: `openid`, `email`, `profile` and `.../auth/drive.file`.
   - Press **Publish app** (so every Gmail user can sign in; until then only listed *Test users* can).
     These scopes are non-sensitive, so Google does not need to review the app.
4. **Credentials -> Create credentials -> OAuth client ID -> Web application**
   - **Authorized JavaScript origins** (used by Google Drive):
     - `https://tranfer-set.estat281.workers.dev` (and your custom domain, if any)
     - `http://localhost:8787`
   - **Authorized redirect URIs** (used by sign-in) - must match exactly:
     - `https://tranfer-set.estat281.workers.dev/api/auth/google/callback`
     - `http://localhost:8787/api/auth/google/callback`
   - Copy the **Client ID** and **Client secret**.

## Part 3 - Cloudflare variables

Cloudflare dashboard -> Workers & Pages -> `tranfer-set` -> **Settings**.

**Build -> Variables and secrets** (needed while building):
- `VITE_GOOGLE_CLIENT_ID` = your Client ID

**Variables and secrets** (runtime). Add the secrets as type **Secret**:

| Name | Value |
|---|---|
| `GOOGLE_CLIENT_ID` | your Client ID |
| `GOOGLE_CLIENT_SECRET` | your Client secret (Secret) |
| `ADMIN_USERNAME` | owner login name |
| `ADMIN_PASSWORD` | owner password, long (Secret) |
| `ADMIN_SESSION_SECRET` | any long random text (Secret) |

The `SUPABASE_*` variables are no longer used - delete them.

## Part 4 - Deploy

Push to GitHub. Cloudflare builds and deploys using `wrangler.jsonc`, which already contains the
D1 binding named `DB`. (Or deploy from your computer: `npm run deploy`.)

Then open the site:
1. **Sign in with Google** -> you land on the tool; your account now exists in D1.
2. Open `/admin`, sign in as owner -> the *Website overview* shows your user.
3. Admin -> **Logo**, **Home texts**, **Templates** work as before (they are stored in D1 now).

## Part 5 - Moving your old data (optional)

New accounts start empty. Shared **templates / home texts / logo** are set from `/admin`, so
re-upload them there once. Old Supabase user files cannot be moved automatically because the
sign-in system changed (users get new IDs). If you need them, export the `documents` table from
Supabase (Table editor -> Export CSV) before deleting that project.

---

## Run it on your computer

```
npm install
cp .dev.vars.example .dev.vars        # fill in the values
npm run db:migrate:local              # creates a local test database
npm run cf:dev                        # builds and starts http://localhost:8787
```

`npm run dev` (plain Vite) has no D1 database; use `npm run cf:dev` for anything that needs sign-in or saving.

## Free-plan limits (all comfortable for this app)

- D1: 5 GB storage, 5 million rows read/day, 100,000 rows written/day.
- A single saved file is capped at 2 MB (D1 row limit is 2 MB) - the app already enforces this.
- Shared templates are stored in 300 KB pieces, so they can be larger than one row.
- Workers: 100,000 requests/day.

## Troubleshooting

| Message / symptom | Fix |
|---|---|
| "The D1 database is not connected" | `wrangler.jsonc` still has the placeholder `database_id`, or the deploy did not use it. Fix and redeploy. |
| "no such table: users" | Run `npm run db:migrate:remote`. |
| Google says `redirect_uri_mismatch` | The redirect URI in Google Console must be exactly `https://<your-site>/api/auth/google/callback`. |
| "Google sign-in is not set up yet" | `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` missing in runtime variables. |
| Google says "Access blocked / app not verified" | Consent screen is still in *Testing*: add the Gmail under Test users, or Publish app. |
| Records page: "Connect Google Drive" fails | Add your site under **Authorized JavaScript origins** and set `VITE_GOOGLE_CLIENT_ID` as a **build** variable. |
| `/admin` says "Owner panel isn't set up yet" | One of `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET` is missing. |
| Build fails on `wrangler deploy` about `database_id` | Use the real ID printed by `wrangler d1 create`. |

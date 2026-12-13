# SUMNEXORA ADMIN PANEL
**CREATE. MANAGE. DEPLOY. CONTROL.**

A multi-provider hosting, deployment, AI project-editing and centralized administration platform built with Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, Framer Motion, Recharts, Lucide and PostgreSQL via Drizzle ORM.

---

## 1. Architecture

| Layer | Implementation |
|---|---|
| UI | `src/app/(panel)/*` — one route per sidebar section, client components calling server actions |
| Auth | `src/lib/auth.ts`, `src/app/actions/auth.ts` — scrypt hashing, DB sessions (HttpOnly cookie), TOTP 2FA, login history, rate limiting |
| Server actions | `src/app/actions/{projects,system,ai}.ts` — permission-checked (`requireUser(perm)`) |
| Provider adapters | `src/lib/providers.ts` — one adapter per provider (test / deploy / unpublish / remove / addDomain / list) |
| Capability matrix | `src/lib/catalog.ts` — what each provider really supports; unsupported actions are disabled in the UI |
| Deploy pipeline | `src/lib/deploy.ts` — immutable source versions, background deploy runner, logs, unpublish/delete, expiration |
| ZIP engine | `src/lib/zip.ts` — Zip-Slip / traversal protection, ZIP-bomb ratio & size limits, blocked binaries, root & framework detection |
| Connector API | `src/app/api/connect/v1/[...path]` — HMAC-signed server endpoints + public-key client endpoints, CORS, rate limited |
| Browser SDK | `/api/connect/sdk.js` |
| Background worker | `src/lib/worker.ts` (started from `src/instrumentation.ts`, or externally via `POST /api/cron`) |
| Storage | PostgreSQL `bytea` (uploads, source versions, backups) — never the local filesystem |

### Database models
users, admin_roles, sessions, login_history, provider_accounts (API Vault), projects, project_versions, project_files, uploads, deployments, expiration_jobs, project_connections (public key / hashed access token / encrypted private credential), connected_project_users, user_bans, project_notifications, project_commands, project_activity, domains, ai_commands, ai_execution_history, notifications, activity_logs, backups, system_settings, rate_limits. Schema: `src/db/schema.ts`.

---

## 2. Ownership & roles
- The **first account to verify its email becomes Owner**. Before any owner exists and no email provider is configured, the verification link is shown on screen (bootstrap only).
- Later registrations get role `user` (no panel access) until the Owner grants **Administrator** with granular permissions (Settings → Administrators).

---

## 3. Hosting providers (real APIs)

| Provider | Credential | Deploy method | Unpublish | Delete | Custom domain |
|---|---|---|---|---|---|
| Netlify | Personal access token | ZIP deploy API | removes site | ✓ | ✓ |
| Vercel | Access token (+ team ID) | File upload + `/v13/deployments` (remote framework builds) | deletes deployment | deletes project | ✓ |
| Cloudflare | API token (Workers Scripts: Edit) + Account ID | Static files bundled into a Worker on workers.dev | disables workers.dev route | ✓ | ✓ (zone in account) |
| GitHub Pages | PAT (repo, pages, delete_repo) | Git Data API commit + Pages | disables Pages | deletes repo | — |
| Render | API key | Commits to GitHub (needs GitHub account in Vault) → Static Site / Web Service | suspends service | ✓ | — |
| AWS S3 | Access key, secret, region | Public S3 website bucket | removes public policy | ✓ | — (attach CloudFront in AWS) |
| Firebase Hosting | Service-account JSON + project ID | Hosting REST API (versions/populateFiles/release) | SITE_DISABLE release | ✓ | — |
| Railway / Fly.io / DigitalOcean | API token | Connection test + listing only (container/git platforms) | — | — | — |
| Azure SWA | Deployment token | Stored only (requires SWA CLI/Actions) | — | — | — |

Framework projects (Next.js, Vite, CRA, Astro…) require a provider with **remote build** (Vercel, Render); static-only providers refuse them with a clear error. Failover accounts can be configured but are never used automatically.

---

## 4. Connect Project
1. **Generate Project Access Token** → Project ID (`prj_…`), Public Key (`pk_…`), Access Token (`sat_…`, stored hashed), Private Server Credential (`sk_…`, AES-256-GCM encrypted). Secrets are shown once.
2. **Generate Integration Source Code** → HTML, JavaScript, React, Next.js, Node.js, PHP snippets + downloadable package. Private credentials are never embedded; servers read `SUMNEXORA_PRIVATE_KEY`.
3. **Publishing-time connection** (Hosting Center): Generate New / Connect Existing / Publish Without. The public connector tag is injected into HTML files and verified on the live URL after deploy.
4. Status: Pending Verification → Connected (client tag or signed server request) → "Fully connected" once the backend calls `verify()`. Authentication Failed / Disconnected / Revoked are enforced by the API.
5. Bans, notifications, settings and management commands are queued and pulled by the project's backend (`/commands`, `/notifications/pending`, `/access`, `/bans`) — enforcement happens server-side in the connected project.

Signature: `HMAC_SHA256(privateKey, "<ts>.<METHOD>.<path+query>.<body>")` in `x-snx-signature`, with `x-snx-project` and `x-snx-timestamp` (5-minute window). Bearer `sat_…` tokens are also accepted.

---

## 5. AI Live Update
Configure OpenAI, Gemini, Anthropic (Claude) or xAI (Grok) in API Vault. Commands read the project's stored source (active version), the model returns full-file changes, the panel shows a per-file diff and validation (JSON parse, JS syntax via `vm.Script`, CSS/HTML structure). Approve → automatic backup → new immutable version → provider build & deploy. Undo/Redo/Restore activate any previous version and redeploy. Failed proposals never touch the active version.

---

## 6. Deployment guide (GitHub → Render)

> **Where this panel can run:** any host that runs a **Node.js 20+ server and PostgreSQL** (Render, Railway, Fly.io, a VPS, Vercel + external DB).
> **It cannot run on static page hosts** (BrewPage, GitHub Pages, Netlify Drop, plain file hosting) — those only serve HTML files and have no server or database.

Render does not deploy ZIP uploads directly; use the repository bridge:
1. Create an empty GitHub repository. Add `.github/workflows/extract-project.yml` from this project once (GitHub → *Add file → Create new file*, paste the contents), then upload this project's ZIP to the repository **root** (or `uploads/`).
   The workflow validates the ZIP (corruption, `../` traversal, symlinks, size/file limits), extracts it, removes wrapper folders (no nested `project/project/`), mirrors it into the repository, deletes the ZIP and commits. Workflow files and other ZIPs are never overwritten. Run it manually with *Actions → Extract project ZIP → Run workflow* if needed.
2. In Render → **New → Blueprint**, select the repo. `render.yaml` provisions PostgreSQL, the web service and a 1-minute cron worker.
3. Set `PUBLIC_PANEL_URL` (your Render URL or custom domain) and optionally `RESEND_API_KEY` / `EMAIL_FROM`.
4. Build runs `npm install --include=dev` (works with or without `package-lock.json`), then `npm run build`, which applies database migrations (`drizzle-kit push`) and runs `next build`; health check: `/api/health`.
5. Open the panel, register, verify → you are Owner. Add provider accounts in **API Vault** and test them.

### Troubleshooting: the site only shows "You are offline"
* **Cause that was found:** the project once contained `public/offline.html` — the *only* `.html` file in the ZIP. Static page hosts publish the ZIP as a website and served that file as the whole site, so it showed "offline" forever (with a broken logo, because the PWA icons are generated by the Next.js server, not stored as files).
* **Fixes in this version:**
  * The standalone `offline.html` is gone. The offline screen is now the app route `/offline`, which exists only when the real server runs.
  * That screen no longer says "offline" blindly: it probes `/api/health`, tells apart *no internet* / *server not answering (waking up)* / *server up but database not ready*, and returns to the panel by itself.
  * The service worker (`snx-v2`) shows the offline screen only when the network request itself fails (HTTP 4xx/5xx are passed through), can't be broken by a missing icon, is served with `no-cache`, and is registered only when `/api/health` answers like the panel's real server.
  * A root `index.html` explains clearly (English + Bengali) that the project needs a Node.js server if anyone uploads the files to a static host.
* **If a phone still shows the old screen:** open the panel URL once with `?nosw=1`, or clear site data / uninstall the installed app; the new worker replaces the old one on the next visit.
* Run `npm test` to execute the service-worker and offline-page tests.

Other hosts: any Node 20+ environment with PostgreSQL. Run `npx drizzle-kit push`, `npm run build`, `npm start`. The in-process worker runs automatically unless `DISABLE_INPROCESS_WORKER=1`.

**Vercel**: serverless functions freeze/recycle between requests, so the in-process worker (which relies on `setInterval` staying alive) cannot be trusted to run expirations, scheduled backups, temporary-ban lifting or stale-deployment cleanup. Set `DISABLE_INPROCESS_WORKER=1` and set a `CRON_SECRET` project environment variable — `vercel.json` registers a Cron Job that calls `/api/cron` every 5 minutes, and Vercel automatically attaches `Authorization: Bearer $CRON_SECRET` to it. (Cron Jobs run on every Vercel plan; the Hobby plan limits how often they can fire — upgrade to Pro for the 5-minute schedule shipped here, or widen the schedule in `vercel.json` to fit the Hobby limits.)

## 7. Environment variables
See `.env.example`. Required: `DATABASE_URL`, `APP_ENCRYPTION_KEY`. Recommended: `PUBLIC_PANEL_URL`, `CRON_SECRET`, `RESEND_API_KEY`.

## 8. Further fixes in this revision
- **Background worker never ran reliably on Vercel.** Expirations, scheduled backups, temporary-ban auto-lifting and stale-deployment cleanup were driven by an in-process `setInterval` (`src/lib/worker.ts`) — fine on a persistent-disk host like Render, but Vercel's serverless functions freeze/recycle between requests, so the timer effectively never fires there. Added `vercel.json` (Cron Jobs → `/api/cron` every 5 minutes) and made `/api/cron` accept `GET` as well as `POST`, since Vercel Cron sends `GET` and auto-attaches `Authorization: Bearer $CRON_SECRET`. Set `DISABLE_INPROCESS_WORKER=1` and a `CRON_SECRET` env var on Vercel.
- **Database schema never got created on Vercel.** Render's `render.yaml` runs `drizzle-kit push` as part of its build command; a plain `npm run build` (what Vercel runs) skipped that step entirely, so a fresh Vercel deploy had no tables. `npm run build` now runs `scripts/maybe-migrate.mjs` first, which pushes the schema automatically whenever `DATABASE_URL` is set and skips harmlessly when it isn't (local builds, CI, etc).

## 9. Fixes from the previous revision
- **Panel source download & self-host were empty/incomplete on serverless hosts (Vercel).** `collectPanelSource()` reads the panel's own source off disk at request time; serverless platforms only bundle the files a function's code imports, so the rest of `src/` was missing once deployed there (worked fine on Render, which has a persistent filesystem). `next.config.ts` now sets `outputFileTracingIncludes` so the full source tree ships with every function, on every provider.
- **GitHub push failing with "403 Resource not accessible by personal access token"** during self-host / Render deploys: this happens when the GitHub token in API Vault is a *fine-grained* PAT — the Git Data API used to commit files needs a *classic* token with the `repo` scope. The API Vault field hint now says so, and the error message itself now explains the fix instead of just surfacing GitHub's raw 403.
- **AI Live Update**: added xAI **Grok** as a fourth provider (OpenAI, Gemini, Anthropic/Claude, Grok all selectable in API Vault and in the Live Update AI picker). Gemini calls now retry once against a current model id if a saved/old model id 404s, instead of failing outright.
- Minor layout hardening on the Manage panel's tabs and modal content for narrow (mobile) screens.

## 10. Testing performed
- Production build, type generation and TypeScript checks pass.
- Smoke-tested: health, auth pages, protected-route redirect, SDK delivery, connector API auth rejection, upload/cron authorization.
- Provider integrations call the documented provider APIs; they require your own credentials to run end-to-end and were **not** executed against live provider accounts in this environment. Use **API Vault → Test** to validate each account before deploying.

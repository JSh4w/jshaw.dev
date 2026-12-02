# Backend

The authenticated half of jsh4w.dev. The public site at the repo root stays a
static Eleventy build; anything needing a login or a database lives here and is
served from a subdomain (`app.jsh4w.dev`).

### Tools
- **Cloudflare Workers** — runs the backend code at the edge. No server to manage.
- **GitHub OAuth** — does the logging in. Only the account whose id is
  `GITHUB_USER_ID` gets in; the Worker then issues a signed session cookie.
- **D1** — Cloudflare's managed SQLite database.
- **Wrangler** — Cloudflare's CLI. Runs the local dev server, applies migrations, deploys.

Workers is not Node. Native modules and long-running processes are unavailable;
code is written against web APIs (`fetch`, `crypto.subtle`).

### Structure
- `wrangler.toml` — config: the D1 binding, the allowed GitHub id, the custom domain.
- `migrations/0001_init.sql` — the schema. Just `oauth_tokens`.
- `src/index.js` — the router. Every route except the login ones needs a session.
- `src/auth.js` — the GitHub login flow and the signed session cookie.
- `src/pages.js` — the shared layout (sidebar plus content) and each page.
- `src/projects.js` — the project links shown on the Projects tab. Edit this
  file to add a project or fill in a missing hosting URL.
- `src/netlify.js` — calls the Netlify API for the Hosting tab.
- `src/render.js` — calls the Render API for the same tab.
- `src/vercel.js` — calls the Vercel API for the same tab.
- `src/cloudflare.js` — lists Cloudflare Workers and Pages projects for the same tab.
- `src/supabase.js` — calls the Supabase Management API for the same tab.
- `src/google.js` — the Google connection (Gmail read-only, Drive for files it
  creates), reading recent mail, and uploading PDFs. Setup steps are in the file.
- `src/paper.js` — the morning paper: fills each section with Claude Haiku,
  lays it out for the e-ink tablet, prints it to PDF and uploads it to Drive.
- `src/articles.js` — for the TLDR section: unwraps TLDR's tracking links and
  fetches an article's full text (plain fetch, then Browser Rendering).
- `migrations/0002_paper.sql`, `0003_paper_kinds.sql` — the paper's sections
  and issues, with a starter template. Run each once, in order.
- `src/azure.js` — lists App Service, Functions, Static Web Apps and Container
  Apps through Azure Resource Graph, for the same tab, and the spend per resource
  group from Cost Management for the Azure tab. Setup steps are in the file.

### Routes
| Path | Purpose |
| --- | --- |
| `/projects` | Links for each project: GitHub, deployments, docs, key tech. |
| `/hosting` | Netlify, Render, Vercel, Cloudflare, Supabase and Azure projects. The page shows at once; each section then loads on its own. |
| `/hosting/<provider>` | One provider's rows, read live from its API. Cached in the browser for a minute. |
| `/azure` | Azure spend this month and last, and each resource group with its resource count and cost. |
| `/azure/projects` | The rows for that page, read live from Azure. Cached in the browser for ten minutes. |
| `/paper` | The morning paper: edit sections, run now, past issues. |
| `/paper/issues/<date>` | One issue as HTML. |
| `/connect/google` | Connects Google; `/auth/google/callback` is where it returns. |
| `/todo` | Placeholder until the list is stored in D1. |
| `/calendar` | Placeholder until the calendar source is chosen. |
| `/login` | Sends you to GitHub to sign in. |
| `/auth/github/callback` | Where GitHub sends you back; sets the session. |
| `/logout` | Clears the session. |

### Setup
```
cd backend
npm install

# 1. Create the database, then paste the printed id into wrangler.toml
npx wrangler d1 create jshaw-dev

# 2. Apply the schema
npm run db:init:local     # local dev copy
npm run db:init           # the real one

# 3. Set the secrets
openssl rand -hex 32
npx wrangler secret put SESSION_SECRET       # paste the random string above
npx wrangler secret put GITHUB_CLIENT_ID
npx wrangler secret put GITHUB_CLIENT_SECRET

# 4. Run and deploy
npm run dev
npm run deploy
```

On GitHub, go to Settings → Developer settings → OAuth Apps → New OAuth App.
Set the callback URL to the Worker's address plus `/auth/github/callback`, e.g.
`https://jshaw-dev-backend.jshaw-dev-backend.workers.dev/auth/github/callback`.
An OAuth app allows one callback URL, so for local dev make a second app with
`http://localhost:8787/auth/github/callback` and put its values in `.dev.vars`:
```
GITHUB_CLIENT_ID=...
GITHUB_CLIENT_SECRET=...
SESSION_SECRET=...
```

Uncomment the `[[routes]]` block in `wrangler.toml` once `app.jsh4w.dev` exists
in Cloudflare DNS. Until then it deploys to a `workers.dev` subdomain.

### Morning paper
Built every day at 06:30 London time by the cron in `wrangler.toml`, then
uploaded as a PDF to the Drive folder `PAPER_DRIVE_FOLDER`. Point the Viwoods
tablet's Google Drive sync at that folder.

One-time setup:
```
npm run db:paper                             # tables and a starter template
npx wrangler secret put ANTHROPIC_API_KEY
npx wrangler secret put GOOGLE_CLIENT_ID     # see the top of src/google.js
npx wrangler secret put GOOGLE_CLIENT_SECRET
npm run deploy
```
Then open `/paper`, press "Connect Google", and "Run now" to test.

Section kinds: **web** (Haiku with web search), **email** (last day of Gmail),
**tldr** (picks stories from the last two days of TLDR newsletters in Gmail and
prints each article in full at the back). Each run is told the last week's
headlines per section, so stories are not repeated and the C++ course moves on.
The PDF links throughout: contents to sections and articles, headlines to the
original pages, and ↑ back to the contents. Browser
Rendering (the `[browser]` binding) must be available on the Cloudflare
account. Set `PAPER_WIDTH` and `PAPER_HEIGHT` to the screen's physical size.

### Notes
- The GitHub token is used once to read your account id, then discarded. The
  app asks for no scopes, so it can only see public profile information.
- It matches the numeric account id, not the username: renaming the account
  keeps you in, and nobody who later takes the old name can get in.
- The session lasts a week. The id is rechecked on every request, and changing
  `SESSION_SECRET` signs everyone out.

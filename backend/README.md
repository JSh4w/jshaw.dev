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
- `migrations/0001_init.sql` — the first schema: `oauth_tokens`.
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
- `src/google.js` — the Google connection (Gmail and Drive, both
  read-only, plus writing the files it creates), reading recent mail, finding
  and downloading Drive files, and uploading PDFs. Setup steps are in the file.
- `src/paper.js` — the morning paper: fills each section with Claude (Haiku
  for research and summaries, Sonnet for story picks, the editor and the C++
  deep dive), lays it out for the e-ink tablet, prints it to PDF and uploads it to Drive.
- `src/articles.js` — for the TLDR section: unwraps TLDR's tracking links and
  fetches an article's full text with Mozilla Readability (plain fetch, then
  Browser Rendering for script-built pages).
- `migrations/0002_paper.sql` to `0004_paper_cost.sql` — the paper's sections,
  issues and costs, with a starter template. Applied in order by `npm run db:migrate`.
- `src/azure.js` — lists App Service, Functions, Static Web Apps and Container
  Apps through Azure Resource Graph, for the same tab, and the spend per resource
  group from Cost Management for the Azure tab. Setup steps are in the file.
- `src/todoist.js` — lists, adds and completes Todoist tasks for the To-do tab.

### Routes
| Path | Purpose |
| --- | --- |
| `/projects` | Links for each project: GitHub, deployments, docs, key tech. |
| `/hosting` | Netlify, Render, Vercel, Cloudflare, Supabase and Azure projects. The page shows at once; each section then loads on its own. |
| `/hosting/<provider>` | One provider's rows, read live from its API. Cached in the browser for a minute. |
| `/azure` | Azure spend this month and last, and each resource group with its resource count and cost. |
| `/azure/projects` | The rows for that page, read live from Azure. Cached in the browser for ten minutes. |
| `/paper` | The morning paper: links to the latest issue, font size, edit sections, run now, past issues. |
| `/paper/issues/<date>` | One issue as HTML; add `.pdf` for the PDF. |
| `/paper/latest.pdf` | The newest issue as a PDF. Bookmark this on the tablet. |
| `/connect/google` | Connects Google; `/auth/google/callback` is where it returns. |
| `/todo` | Open Todoist tasks, soonest due first, with a box to add one. |
| `/todo/tasks` | The rows for that page, read live from Todoist. Never cached. |
| `/todo/add`, `/todo/<id>/complete` | Form posts that add or finish a task, then return to `/todo`. Refused unless sent from this site. |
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
npm run db:migrate:local  # local dev copy
npm run db:migrate        # the real one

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
Built every day at 07:00 London time by the cron in `wrangler.toml`. The PDF is
printed on request at `/paper/latest.pdf` (or `/paper/issues/<date>.pdf`),
sized for the Viwoods AiPaper Mini's 8.2" screen.

Getting it onto the tablet: open `/paper/latest.pdf` in the tablet's browser
(the login lasts a week), or upload it at my.viwoods.com for the tablet's
ViTransfer app to download (files there are kept for 24 hours).

One-time setup:
```
npx wrangler secret put ANTHROPIC_API_KEY
npx wrangler secret put GOOGLE_CLIENT_ID     # see the top of src/google.js
npx wrangler secret put GOOGLE_CLIENT_SECRET
npm run db:migrate                           # or via the Workers Builds deploy command
npm run deploy
```
Then open `/paper`, press "Connect Google", and "Run now" to test. Browser
Rendering (the `[browser]` binding) must be available on the Cloudflare account.

Section kinds: **web** (Haiku with web search), **course** (web, plus your
latest learning notes from Obsidian, sent by the plugin in `obsidian-plugin/`
and kept in D1 by `src/notes.js`), **email** (last day of Gmail),
**tldr** (picks stories from the last two days of TLDR newsletters in Gmail and
prints each article in full at the back), **newsletter** (emails matching the section's Gmail search, such as
SemiAnalysis, printed in full with a short summary), **companion** (reads today's
"The Daily Jonty YYYY-MM-DD.pdf", saved to Drive by the 6:30 Claude scheduled
task, and adds only what is useful and not already in this issue; it runs after
the other sections so it knows what they covered; stories get their original
links, found by web search when the PDF has none), **deepdive** (a long,
single-column C++ lesson on one topic from the `cpp_syllabus` table, chosen by
Sonnet from the next few by your notes and commits, printed at the very end).
Each run is told the last week's headlines per section, so stories are not
repeated and the courses move on.

Once every section is filled, Sonnet **edits** the issue: it picks up to three
stories for a front page (from any section), drops repeats and filler, and
orders the sections by importance, and writes "The day in 30 seconds", five
one-line points at the top of the front page. The build's next step stays first and the
deep dive last. Sections with nothing to report are left out.

The PDF links throughout: contents to sections, articles and the deep dive;
every story ends with "Read here →" (its full text printed at the back) and
"Online ↗" (the original page); each full article links back to its story and
online; ↑ goes back to the contents. Links to digests, archives and briefing
pages are never used. Web research prefers `PAPER_PREFERRED_SOURCES` (default
BBC News, FT, Reuters, Guardian, AP, Bloomberg, Economist) when they cover a
story; paywalled pages (the FT) get "Online ↗" only, since the scraper sees
just the paywall. In a browser, `/paper/latest` is always today's issue as a web page, where links to
websites work (the tablet's PDF viewer may not open them). It shows the
PDF's pages one at a time, fitted to the screen, turned with the Previous and Next buttons or the arrow keys. It has a Full screen
button, and "Add to Home screen" gives an icon that opens it full screen.
`/paper/linktest.pdf` prints a two-page test of both kinds
of link (and puts it in the Drive folder) to check them on the tablet.

**Cost.** Every Claude call is checked against `PAPER_DAILY_BUDGET_USD`
(set to $2.00 in `wrangler.toml`) before it is made, counting every run that day;
once reached, the remaining sections print "Daily budget reached" instead. A
normal issue should cost roughly $0.60–0.90: about $0.06 per web section, mostly its web
searches at $0.01 each, $0.05–0.10 for each Sonnet story pick, the editor and
the deep dive, and well under a cent for the email and companion sections.
Each issue's cost is shown on `/paper`. Prices are in `PRICES` in `src/paper.js`.

**Requests.** The Workers free plan stops a run after 50 outside requests. A
run stays at about 30–40: Gmail messages are fetched in one batch request, every linked story's full
text is fetched while requests last (its picture comes with it), and articles
are not retried in a browser. On Workers Paid, set `PAPER_MAX_REQUESTS` to 1000 in `wrangler.toml`
to bring back up to three picture tries per section and the browser retry.

### Deploying
Cloudflare Workers Builds deploys from this repo: `main` to production, other
branches to preview URLs. To apply new migrations (`migrations/`, tracked by
wrangler, so each runs once) on every deploy, set the deploy command under
Workers → jshaw-dev-backend → Settings → Build to:
```
npx wrangler d1 migrations apply jshaw --remote && npx wrangler deploy
```

### Notes
- The GitHub token is used once to read your account id, then discarded. The
  app asks for no scopes, so it can only see public profile information.
- It matches the numeric account id, not the username: renaming the account
  keeps you in, and nobody who later takes the old name can get in.
- The session lasts a week. The id is rechecked on every request, and changing
  `SESSION_SECRET` signs everyone out.

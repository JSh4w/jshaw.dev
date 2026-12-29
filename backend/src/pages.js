// Bare-bones server-rendered pages: a fixed sidebar and a content column.
// No client-side JavaScript, no framework, no build step.

import { projects } from "./projects.js";

const NAV = [
  { href: "/projects", label: "Projects" },
  { href: "/hosting", label: "Hosting" },
  { href: "/azure", label: "Azure" },
  { href: "/paper", label: "Paper" },
  { href: "/todo", label: "To-do" },
  { href: "/calendar", label: "Calendar" }
];

function layout(title, current, body) {
  const nav = NAV.map(({ href, label }) =>
    `<a href="${href}"${href === current ? ' aria-current="page"' : ""}>${label}</a>`
  ).join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title}</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #EDE6DA;
    --ink: #23211E;
    --muted: #5C5548;
    --rule: #C3B8A4;
    --teal: #0E4A48;
  }
  @media (prefers-color-scheme: dark) {
    :root { --bg: #191817; --ink: #E8E2D8; --muted: #9A9287; --rule: #35322D; --teal: #6FB3AC; }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--ink);
    font: 15px/1.55 system-ui, sans-serif;
    display: flex;
    min-height: 100vh;
  }
  nav {
    flex: 0 0 160px;
    border-right: 1px solid var(--rule);
    padding: 24px 0;
    display: flex;
    flex-direction: column;
  }
  nav a {
    padding: 8px 20px;
    color: var(--muted);
    text-decoration: none;
    font-size: 13px;
    letter-spacing: 0.04em;
  }
  nav a:hover { color: var(--ink); }
  nav a[aria-current] { color: var(--ink); font-weight: 600; }
  nav .foot { margin-top: auto; font-size: 11px; }
  main { flex: 1; padding: 24px 28px; max-width: 900px; }
  h1 { font-size: 1.25rem; margin: 0 0 20px; font-weight: 600; }
  h2 { font-size: 0.8rem; margin: 28px 0 4px; font-weight: 600; letter-spacing: 0.08em;
       text-transform: uppercase; color: var(--muted); }
  h2:first-of-type { margin-top: 0; }
  a { color: var(--teal); }
  .muted { color: var(--muted); font-size: 13px; }
  ul.rows { list-style: none; margin: 0; padding: 0; }
  ul.rows > li {
    padding: 6px 0;
    border-top: 1px solid var(--rule);
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 6px 14px;
  }
  .name { font-weight: 600; }
  .links { display: flex; flex-wrap: wrap; gap: 12px; font-size: 13px; }
  .tech {
    font-family: ui-monospace, Menlo, monospace;
    font-size: 11px;
    color: var(--muted);
    margin-left: auto;
    text-align: right;
  }
  input[type=search], input[type=text] {
    width: 100%;
    max-width: 280px;
    margin-bottom: 14px;
    padding: 6px 9px;
    font: inherit;
    font-size: 13px;
    color: inherit;
    background: transparent;
    border: 1px solid var(--rule);
    border-radius: 3px;
  }
  input:focus { outline: 1px solid var(--teal); border-color: var(--teal); }
  li[hidden] { display: none; }
  form.section { border-top: 1px solid var(--rule); padding: 10px 0; display: grid; gap: 6px;
                 grid-template-columns: 56px 1fr 80px 56px 64px; align-items: start; }
  form.section textarea { grid-column: 1 / -1; min-height: 3.6em; }
  form.section input[name=query], form.section input[name=days] { grid-column: 1 / -1; }
  form.section .actions { grid-column: 1 / -1; display: flex; gap: 8px; }
  form input, form select, form textarea, form button {
    font: inherit; font-size: 13px; color: inherit; background: transparent;
    border: 1px solid var(--rule); border-radius: 3px; padding: 5px 8px;
  }
  form button { cursor: pointer; }
  form button.primary { background: var(--teal); color: var(--bg); border-color: var(--teal); }
  form.inline { display: inline; }
  .note { border-top: 1px solid var(--rule); padding-top: 6px; }
  .note .anchor { display: none; }
  .note img { max-width: 100%; }
  .note pre { overflow-x: auto; }
  pre.mermaid { background: #fff; color: #000; padding: 8px; border-radius: 3px; overflow-x: auto; }
  textarea.code { display: block; width: 100%; min-height: 240px; margin: 8px 0; padding: 6px 9px;
             font: 12px/1.5 ui-monospace, Menlo, monospace; color: inherit; background: transparent;
             border: 1px solid var(--rule); border-radius: 3px; }
  summary { cursor: pointer; font-size: 13px; color: var(--muted); }
  @media (max-width: 600px) {
    body { display: block; }
    nav { flex-direction: row; border-right: 0; border-bottom: 1px solid var(--rule); padding: 8px; }
    nav .foot { margin-top: 0; margin-left: auto; }
  }
</style>
</head>
<body>
<nav>${nav}<a class="foot" href="/logout">Sign out</a></nav>
<main>${body}</main>
<script>
  // Filters rows in place, and fills each [data-src] block from its URL once
  // the page is showing. The only script on the page, bar Mermaid, which is
  // fetched only when a block brings in a diagram to draw.
  var box = document.querySelector("input[type=search]");
  function filter() {
    var term = box ? box.value.trim().toLowerCase() : "";
    document.querySelectorAll("ul.rows > li").forEach(function (row) {
      row.hidden = term !== "" && row.textContent.toLowerCase().indexOf(term) === -1;
    });
  }
  if (box) box.addEventListener("input", filter);
  document.querySelectorAll("[data-src]").forEach(function (block) {
    fetch(block.dataset.src)
      .then(function (response) { if (!response.ok) throw new Error(); return response.text(); })
      .then(function (html) { block.innerHTML = html; filter(); diagrams(); })
      .catch(function () { block.innerHTML = '<p class="muted">Could not load. Refresh to try again.</p>'; });
  });
  var mermaid;
  function diagrams() {
    if (!document.querySelector("pre.mermaid:not([data-processed])")) return;
    mermaid = mermaid || import("https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.esm.min.mjs")
      .then(function (module) { module.default.initialize({ startOnLoad: false }); return module.default; });
    mermaid.then(function (m) { return m.run({ querySelector: "pre.mermaid:not([data-processed])" }); })
      .catch(function () {});
  }
</script>
</body>
</html>`;
}

export function page(title, current, body, status = 200) {
  return new Response(layout(title, current, body), {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8" }
  });
}

export function deniedPage() {
  return new Response("Not authorised", { status: 403 });
}

export function projectsPage() {
  const rows = projects.map((project) => {
    const links = [
      project.site && ext(project.site, "Site"),
      project.github && ext(project.github, "GitHub"),
      project.frontend && ext(project.frontend, "Frontend host"),
      project.backend && ext(project.backend, "Backend host"),
      project.docs && ext(project.docs, "Docs")
    ].filter(Boolean).join("");

    return `<li>
      <span class="name">${escapeHtml(project.name)}</span>
      <span class="links">${links || '<span class="muted">no links</span>'}</span>
      ${project.tech.length ? `<span class="tech">${escapeHtml(project.tech.join(" · "))}</span>` : ""}
    </li>`;
  }).join("");

  return page("Projects", "/projects",
    `<h1>Projects</h1>${searchBox("Filter projects")}<ul class="rows">${rows}</ul>`);
}

// One entry per provider, keyed as in index.js and the /hosting/<key> route:
// the secrets it needs, where to create them, and the detail on each row.
const detail = (...parts) => parts.filter(Boolean).join(" \u00b7 ");
const PROVIDERS = {
  netlify: [["NETLIFY_TOKEN"], "https://app.netlify.com/user/applications",
    (site) => site.published ? "published " + formatDate(site.published) : "never published"],
  render: [["RENDER_TOKEN"], "https://dashboard.render.com/u/settings#api-keys",
    (row) => detail(row.runtime, row.region, row.updated && "updated " + formatDate(row.updated))],
  vercel: [["VERCEL_TOKEN"], "https://vercel.com/account/tokens",
    (row) => detail(row.runtime, row.updated && "deployed " + formatDate(row.updated)) || "no production deployment"],
  cloudflare: [["CLOUDFLARE_API_TOKEN"], "https://dash.cloudflare.com/profile/api-tokens",
    (row) => detail(row.runtime, row.updated && "updated " + formatDate(row.updated))],
  supabase: [["SUPABASE_TOKEN"], "https://supabase.com/dashboard/account/tokens",
    (row) => detail(row.runtime, row.updated && "created " + formatDate(row.updated))],
  azure: [["AZURE_TENANT_ID", "AZURE_CLIENT_ID", "AZURE_CLIENT_SECRET"], "https://portal.azure.com/",
    (row) => detail(row.runtime, row.updated && "updated " + formatDate(row.updated))]
};

// The page shows at once with a placeholder per provider; the script then
// loads each from /hosting/<key>, so a slow API only holds up its own section.
export function hostingPage() {
  const sections = Object.keys(PROVIDERS).map((key) =>
    `<h2>${key[0].toUpperCase() + key.slice(1)}</h2>
    <div data-src="/hosting/${key}"><p class="muted">Loading\u2026</p></div>`
  ).join("");

  return page("Hosting", "/hosting",
    `<h1>Hosting</h1>${searchBox("Filter deployments")}${sections}`);
}

// One provider's rows, or why there are none. Cached in the browser for a
// minute, so flicking back to the tab does not call every API again.
export async function hostingSection(key, list) {
  const [secrets, tokenUrl, meta] = PROVIDERS[key];
  let body;
  try {
    const rows = await list;
    body = rows === null
      ? `<p class="muted">Not connected. Create a token at
        <a href="${tokenUrl}">${escapeHtml(new URL(tokenUrl).hostname)}</a>, then run
        ${secrets.map((name) => `<code>npx wrangler secret put ${name}</code>`).join(", ")}.</p>`
      : `<ul class="rows">${rows.map((row) => `<li>
        <span class="name">${escapeHtml(row.name)}</span>
        <span class="links">
          ${row.url ? ext(row.url, "Live") : ""}
          ${row.admin ? ext(row.admin, "Dashboard") : ""}
          ${row.repo ? ext(row.repo, "Repo") : ""}
        </span>
        <span class="tech">${escapeHtml(meta(row))}</span>
      </li>`).join("")}</ul>`;
  } catch (error) {
    body = `<p class="muted">${escapeHtml(error.message)}</p>`;
  }

  return new Response(body, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, max-age=60" }
  });
}

// Azure spending, one row per resource group. Loaded like a hosting section,
// and cached for ten minutes because Cost Management rate-limits hard.
export function azurePage() {
  return page("Azure", "/azure", `<h1>Azure</h1>${searchBox("Filter resource groups")}
    <div data-src="/azure/projects"><p class="muted">Loading\u2026</p></div>`);
}

export async function azureSection(list) {
  let body;
  try {
    const rows = await list;
    if (rows === null) {
      body = `<p class="muted">Not connected. See the top of <code>src/azure.js</code> to create a
        service principal, then run ${PROVIDERS.azure[0].map((name) =>
          `<code>npx wrangler secret put ${name}</code>`).join(", ")}.</p>`;
    } else {
      const total = (field) => Object.entries(rows.reduce((sums, row) => {
        if (row[field]) sums[row[field].currency] = (sums[row[field].currency] || 0) + row[field].cost;
        return sums;
      }, {})).map(([currency, cost]) => money({ cost, currency })).join(" + ") || money(null);

      body = `<h2>Spending</h2>
        <p><span class="name">${total("month")}</span> this month so far
        <span class="muted">\u00b7 ${total("last")} last month \u00b7 can lag by up to a day</span></p>
        <h2>Resource groups</h2>
        <ul class="rows">${rows.map((row) => `<li>
          <span class="name">${escapeHtml(row.name)}</span>
          <span class="links">
            ${row.admin ? ext(row.admin, "Portal") : '<span class="muted">deleted</span>'}
            ${row.costs ? ext(row.costs, "Cost analysis") : ""}
          </span>
          <span class="tech">${escapeHtml(detail(
            money(row.month) + " this month",
            money(row.last) + " last month",
            row.resources + (row.resources === 1 ? " resource" : " resources"),
            row.subscription
          ))}</span>
        </li>`).join("")}</ul>`;
    }
  } catch (error) {
    body = `<p class="muted">${escapeHtml(error.message)}</p>`;
  }

  return new Response(body, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, max-age=600" }
  });
}

function money(amount) {
  if (!amount) return "\u2013";
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: amount.currency || "GBP" })
    .format(amount.cost);
}

function searchBox(placeholder) {
  return `<input type="search" placeholder="${placeholder}" autocomplete="off" spellcheck="false">`;
}

function formatDate(value) {
  return new Date(value).toLocaleDateString("en-GB",
    { day: "numeric", month: "short", year: "numeric" });
}

// The morning paper: connection status, the template's sections (each its own
// form), a "Run now" button, and past issues. Plain HTML forms, no script.
export function paperPage({ sections, issues, google, notes, message, budget, fontSize, drive }) {
  const kindSelect = (kind) => `<select name="kind">
    <option value="web"${kind === "web" ? " selected" : ""}>Web</option>
    <option value="email"${kind === "email" ? " selected" : ""}>Email</option>
    <option value="tldr"${kind === "tldr" ? " selected" : ""}>TLDR</option>
    <option value="newsletter"${kind === "newsletter" ? " selected" : ""}>Newsletter (Gmail, printed in full)</option>
    <option value="course"${kind === "course" ? " selected" : ""}>Course (web + Obsidian notes)</option>
    <option value="companion"${kind === "companion" ? " selected" : ""}>Daily Jonty PDF</option>
    <option value="project"${kind === "project" ? " selected" : ""}>Project (Obsidian notes + GitHub commits)</option>
    <option value="reading"${kind === "reading" ? " selected" : ""}>Paper of the week (reading list)</option>
    <option value="deepdive"${kind === "deepdive" ? " selected" : ""}>C++ deep dive (syllabus, printed last)</option>
  </select>`;

  const sectionForm = (section) => `
    <form class="section" method="post" action="/paper/sections/${section ? section.id : "new"}">
      <input name="position" type="number" value="${section ? section.position : sections.length + 1}" title="Order">
      <input name="title" value="${escapeHtml(section?.title || "")}" placeholder="Section title" required>
      ${kindSelect(section?.kind || "web")}
      <input name="items" type="number" min="1" max="10" value="${section?.items || 4}" title="Max items">
      <input name="words" type="number" min="20" max="4000" value="${section?.words || 150}" title="Max words">
      <input name="query" value="${escapeHtml(section?.query || "")}" placeholder="Gmail search (TLDR and newsletter sections), e.g. from:alphasignal newer_than:3d">
      <input name="days" value="${escapeHtml(section?.days || "")}" placeholder="Days it runs, e.g. Mon or Sat,Sun (empty = every day)">
      <textarea name="prompt" placeholder="What should this section cover?" required>${escapeHtml(section?.prompt || "")}</textarea>
      <div class="actions">
        <button>${section ? "Save" : "Add section"}</button>
        ${section ? `<button name="delete" value="1">Delete</button>` : ""}
      </div>
    </form>`;

  const issueRows = issues.map((issue) => `<li>
    <span class="name">${escapeHtml(issue.date)}</span>
    <span class="links">
      ${issue.has_html ? `<a href="/paper/issues/${escapeHtml(issue.date)}">Read</a>
        <a href="/paper/issues/${escapeHtml(issue.date)}.pdf">PDF</a>` : ""}
      ${issue.drive_id ? ext(`https://drive.google.com/file/d/${issue.drive_id}/view`, "PDF in Drive") : ""}
    </span>
    <span class="tech">${escapeHtml(detail(issue.status, "$" + (issue.cost_usd || 0).toFixed(3), issue.error))}</span>
  </li>`).join("");

  return page("Paper", "/paper", `
    <h1>The Daily Shaw</h1>
    ${message ? `<p><span class="name">${escapeHtml(message)}</span></p>` : ""}
    ${issues.length ? `<ul class="rows">
      <li><a class="name" href="/paper/latest">Read the latest issue</a></li>
      ${drive ? `<li>${ext(`https://drive.google.com/file/d/${drive.drive_id}/view`, `Latest PDF in Google Drive (${drive.date})`)}</li>` : ""}
      <li><a href="/paper/latest.pdf">Latest PDF, printed now</a></li>
    </ul>` : ""}
    <p class="muted">Built at 07:00 London time.
      Claude usage is capped at $${escapeHtml(budget)} a day.
      Web sections are researched by Claude Haiku with web search; email sections summarise the last day of Gmail;
      TLDR sections pick stories from link-digest newsletters matching their Gmail search (TLDR, AlphaSignal);
      newsletter sections print the emails matching their Gmail search (e.g. SemiAnalysis) in full;
      every linked story's full text goes at the back, as many as the run's requests allow;
      Course sections are web sections that also read your latest Obsidian learning notes
      (${notes?.count ? `${notes.count} stored, last sent ${escapeHtml(formatDate(notes.last * 1000))}` : "none sent yet; see obsidian-plugin/ in the repo"});
      Daily Jonty PDF sections read the 6:30 paper's PDF from Google Drive and add only what this one missed.
      Each row: order, title, kind, max items, max words, then the brief.</p>
    <p>${google
      ? `Google connected · <a href="/connect/google">Reconnect</a>`
      : `<a href="/connect/google">Connect Google</a> <span class="muted">(Gmail and Drive, read-only) to enable the email, TLDR and Daily Jonty sections.</span>`}</p>
    <form method="post" action="/paper/run" class="inline">
      <button class="primary">Run now</button>
      <span class="muted">Rebuilds today's issue and uploads it. Takes a minute or two.</span>
    </form>
    <div style="margin: 1rem 0 1.5rem"><form method="post" action="/paper/font" class="inline">
      <label>Font size <input name="size" type="number" min="4" max="14" step="0.1" value="${+fontSize.toFixed(2)}" required> pt</label>
      <button>Save</button>
      <span class="muted">Body text; headlines scale with it. Applies to every issue here at once, and to new PDFs in Drive.</span>
    </form></div>
    <h2>Sections</h2>
    ${sections.map(sectionForm).join("")}
    ${sectionForm(null)}
    <h2>Issues</h2>
    ${issues.length ? `<ul class="rows">${issueRows}</ul>` : `<p class="muted">None yet.</p>`}
  `);
}

// Todoist tasks. The list loads like a hosting section but is never cached,
// since adding or finishing a task sends you straight back here.
export function todoPage() {
  return page("To-do", "/todo", `<h1>To-do</h1>
    <form class="inline" method="post" action="/todo/add"><input type="text" name="content"
      placeholder="Add a task, e.g. pay rent friday p1" autocomplete="off" required>
      <button>Add</button></form>
    <div data-src="/todo/tasks"><p class="muted">Loading\u2026</p></div>
    <div data-src="/todo/gantt"><p class="muted">Loading\u2026</p></div>
    <div data-src="/todo/notes"><p class="muted">Loading\u2026</p></div>`);
}

export async function todoSection(list) {
  let body;
  try {
    const tasks = await list;
    body = tasks === null
      ? `<p class="muted">Not connected. Copy your API token from
        <a href="https://app.todoist.com/app/settings/integrations/developer">app.todoist.com</a>, then run
        <code>npx wrangler secret put TODOIST_TOKEN</code>.</p>`
      : tasks.length === 0
        ? `<p class="muted">Nothing to do.</p>`
        : `<ul class="rows">${tasks.map((task) => `<li>
          <form class="inline" method="post" action="/todo/${encodeURIComponent(task.id)}/complete"><button>Done</button></form>
          <span>${escapeHtml(task.content)}</span>
          <span class="links">${ext(task.url, "Open")}</span>
          <span class="tech">${escapeHtml(detail(
            task.project,
            task.due && "due " + formatDate(task.due.slice(0, 10)) + (task.due.length > 10 ? " " + task.due.slice(11, 16) : ""),
            task.priority > 1 && "p" + (5 - task.priority)
          ))}</span>
        </li>`).join("")}</ul>`;
  } catch (error) {
    body = `<p class="muted">${escapeHtml(error.message)}</p>`;
  }

  return new Response(body, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }
  });
}

// The Gantt chart, drawn by Mermaid in the browser, with its source to edit.
export async function ganttSection(source) {
  let body;
  try {
    const text = await source;
    body = `<h2>Gantt chart</h2><pre class="mermaid">${escapeHtml(text)}</pre>
      <details><summary>Edit chart</summary>
        <form method="post" action="/todo/gantt" style="display:block">
          <textarea class="code" name="source" spellcheck="false" required>${escapeHtml(text)}</textarea>
          <button>Save</button>
          <a class="muted" href="https://mermaid.js.org/syntax/gantt.html">Gantt syntax</a>
        </form></details>`;
  } catch (error) {
    body = `<h2>Gantt chart</h2><p class="muted">${escapeHtml(error.message)}. Create the table with
      <code>npx wrangler d1 execute jshaw --remote --file=./migrations/0006_charts.sql</code>.</p>`;
  }

  return new Response(body, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }
  });
}

// The Obsidian notes, already rendered and sanitised by GitHub.
export async function noteSection(notes) {
  let body;
  try {
    const list = await notes;
    body = list === null
      ? `<p class="muted">Not connected. See the top of <code>src/obsidian.js</code> to push the vault
        to GitHub, set <code>OBSIDIAN_REPO</code> and <code>OBSIDIAN_NOTES</code>, then run
        <code>npx wrangler secret put OBSIDIAN_TOKEN</code>.</p>`
      : list.map((note) => `<h2>${escapeHtml(note.name)}</h2><div class="note">${note.html}</div>`).join("");
  } catch (error) {
    body = `<p class="muted">${escapeHtml(error.message)}</p>`;
  }

  return new Response(body, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }
  });
}

export function calendarPage() {
  return page("Calendar", "/calendar", `
    <h1>Calendar</h1>
    <p class="muted">Not connected. The Apple calendar source still needs
    choosing: a published ICS feed, or CalDAV with an app-specific password.</p>
  `);
}

// An external link: new tab, and rel=noopener so the opened page cannot reach
// back into this one through window.opener.
function ext(url, label) {
  const href = attr(url);
  return href
    ? `<a href="${href}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`
    : "";
}

// Only http(s) URLs are emitted, so a javascript: or data: value coming back
// from a provider API cannot become a link.
function attr(value) {
  const url = String(value);
  return /^https?:\/\//i.test(url) ? escapeHtml(url) : "";
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

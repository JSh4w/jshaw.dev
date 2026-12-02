// The morning paper. Each section of the template is filled by Claude Haiku,
// the result laid out as a small newspaper page, printed to PDF by Browser
// Rendering when /paper/latest.pdf is opened (optionally also uploaded to
// Google Drive). Every Claude call is checked against a daily budget.
//
// Section kinds:
//   web    Haiku researches the brief with web search
//   email  Haiku summarises the last day of Gmail
//   tldr   Haiku picks stories from recent TLDR newsletters in Gmail, and each
//          story's full text is fetched and printed at the back
// Each run is told what the last week's issues covered, so nothing repeats
// and the C++ course carries on from where it was.
//
// Runs from the cron in wrangler.toml at 06:30 London time, or from the
// "Run now" button on /paper.
//
// Secrets: ANTHROPIC_API_KEY, plus the Google ones listed in google.js.

import Anthropic from "@anthropic-ai/sdk";
import puppeteer from "@cloudflare/puppeteer";
import { recentEmails, fullEmails, uploadPdf, googleConnected } from "./google.js";
import { newsletterText, unwrapLink, fetchArticle } from "./articles.js";

const MODEL = "claude-haiku-5-5";

// What every section comes back as, whatever its kind.
const ITEMS_SCHEMA = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          headline: { type: "string" },
          body: { type: "string" },
          source: { type: "string", description: "Publication or sender name, or empty" },
          url: { type: "string", description: "The source URL, or empty" }
        },
        required: ["headline", "body", "source", "url"],
        additionalProperties: false
      }
    }
  },
  required: ["items"],
  additionalProperties: false
};

const SYSTEM = "You write sections of a personal morning newspaper read on a small " +
  "black-and-white e-ink tablet. Be factual, specific and brief. Plain text only: no " +
  "markdown, no URLs in the prose, no emoji. British English.";

// --- Dates ---------------------------------------------------------------

const london = (date, options) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", ...options }).format(date);

// "2026-12-02", the issue's key.
export const londonDate = (date = new Date()) =>
  london(date, { year: "numeric", month: "2-digit", day: "2-digit" }).split("/").reverse().join("-");

export const londonHour = (date = new Date()) => Number(london(date, { hour: "2-digit", hourCycle: "h23" }));

// --- Filling sections ------------------------------------------------------

// --- Cost --------------------------------------------------------------------
//
// Claude Haiku 5.5 prices in US dollars: per million tokens, up to and over a
// 100K-token prompt, and per web search. Update these if the prices change.
const PRICE = {
  input: 0.10, output: 0.50,
  inputLong: 0.50, outputLong: 2.50,
  search: 0.01
};

export function costOf(usage) {
  const prompt = (usage.input_tokens || 0) + (usage.cache_read_input_tokens || 0) +
    (usage.cache_creation_input_tokens || 0);
  const long = prompt > 100000;
  return (prompt * (long ? PRICE.inputLong : PRICE.input) +
    (usage.output_tokens || 0) * (long ? PRICE.outputLong : PRICE.output)) / 1e6 +
    (usage.server_tool_use?.web_search_requests || 0) * PRICE.search;
}

// A day's spending limit, shared by every section running in parallel. Each
// call first reserves its worst case (all its searches plus a large reply), so
// sections running at once cannot overshoot together; the real cost replaces
// the reservation when the call returns.
class Budget {
  constructor(limit, spent) {
    this.limit = limit;
    this.spent = spent;
    this.reserved = 0;
  }

  async run(params, call) {
    const searches = (params.tools || []).reduce((n, tool) => n + (tool.max_uses || 0), 0);
    const worst = searches * PRICE.search + 0.03;
    if (this.spent + this.reserved + worst > this.limit) {
      throw new Error(`Daily budget of $${this.limit.toFixed(2)} reached ($${this.spent.toFixed(3)} spent).`);
    }
    this.reserved += worst;
    try {
      const message = await call();
      this.spent += costOf(message.usage);
      return message;
    } finally {
      this.reserved -= worst;
    }
  }
}

// The Anthropic client, wrapped so every messages.create goes through the budget.
const client = (env, budget) => {
  if (!env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set.");
  const anthropic = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
  return { messages: { create: (params) => budget.run(params, () => anthropic.messages.create(params)) } };
};

const textOf = (message) => message.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();

function checkStop(message) {
  if (message.stop_reason === "refusal") throw new Error("The model declined this section.");
  if (message.stop_reason === "max_tokens") throw new Error("The model ran out of room.");
}

async function structured(anthropic, schema, content) {
  const message = await anthropic.messages.create({
    model: MODEL,
    max_tokens: 16000,
    system: SYSTEM,
    output_config: { effort: "low", format: { type: "json_schema", schema } },
    messages: [{ role: "user", content }]
  });
  checkStop(message);
  return JSON.parse(textOf(message));
}

// What came up before in this section, so today's issue does not repeat it.
const historyNote = (history) => history.length
  ? `\n\nAlready covered in recent issues (do not repeat; continue on from them where it makes sense):\n` +
    history.map((h) => `- ${h.date}: ${h.headline}${h.url ? ` <${h.url}>` : ""}`).join("\n")
  : "";

// Shapes free-form notes into the section's items. A separate call without
// tools, so structured output never has to mix with web search results.
// A URL is kept only if it is in `allowed`, so no invented links get printed.
async function toItems(anthropic, section, notes, history, allowed) {
  const { items } = await structured(anthropic, ITEMS_SCHEMA,
    `Section: ${section.title}\nBrief: ${section.prompt}\n` +
    `Write at most ${section.items} items and ${section.words} words in total. ` +
    `Give each item the URL it is about, copied exactly from the material, or "" if there is none.` +
    historyNote(history) + `\n\nMaterial:\n${notes}`);
  return items.map((item) => ({ ...item, url: allowed.has(item.url) ? item.url : "" }));
}

// URLs the search actually returned, from result blocks and citations.
function searchedUrls(message) {
  const urls = new Set();
  for (const block of message.content) {
    if (block.type === "web_search_tool_result" && Array.isArray(block.content)) {
      for (const result of block.content) if (result.url) urls.add(result.url);
    }
    for (const citation of block.citations || []) if (citation.url) urls.add(citation.url);
  }
  return urls;
}

// Web sections: Haiku searches, writes notes, then they are shaped into items.
async function fillWeb(anthropic, section, today, history) {
  const messages = [{
    role: "user",
    content: `Today is ${today}. Research this for my morning paper and write up what you find ` +
      `as plain notes with the facts and the URL of each source:\n\n${section.prompt}` + historyNote(history)
  }];

  // The server runs the searches; pause_turn means it hit its own step limit
  // and wants the same conversation sent back to carry on.
  const urls = new Set();
  let message;
  for (let turn = 0; turn < 2; turn++) {
    message = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 16000,
      system: SYSTEM,
      tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 5,
        user_location: { type: "approximate", country: "GB", timezone: "Europe/London" } }],
      messages
    });
    searchedUrls(message).forEach((url) => urls.add(url));
    if (message.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: message.content });
  }
  checkStop(message);

  return toItems(anthropic, section, textOf(message), history, urls);
}

async function fillEmail(anthropic, section, env, history) {
  const emails = await recentEmails(env, 25);
  if (!emails.length) return [{ headline: "Nothing new", body: "No inbox mail in the last day.", source: "", url: "" }];

  const list = emails.map((e, i) =>
    `${i + 1}. ${e.unread ? "[unread] " : ""}From: ${e.from}\n   Subject: ${e.subject}\n   ${e.snippet}`
  ).join("\n");
  return toItems(anthropic, section, `My inbox from the last 24 hours:\n${list}`, history, new Set());
}

const PICKS_SCHEMA = {
  type: "object",
  properties: {
    picks: {
      type: "array",
      items: {
        type: "object",
        properties: {
          headline: { type: "string" },
          url: { type: "string", description: "The article's URL, copied exactly from the newsletter" },
          summary: { type: "string", description: "Two sentences from the newsletter's blurb" },
          why: { type: "string", description: "Half a sentence on why it matters to me" }
        },
        required: ["headline", "url", "summary", "why"],
        additionalProperties: false
      }
    }
  },
  required: ["picks"],
  additionalProperties: false
};

// TLDR: read the last two days of TLDR newsletters from Gmail, let Haiku pick
// the stories that fit the brief, then fetch each story's full text.
async function fillTldr(anthropic, section, env, history) {
  const emails = await fullEmails(env, "from:tldrnewsletter.com newer_than:2d", 6);
  if (!emails.length) {
    return [{ headline: "No TLDR", body: "No TLDR newsletter arrived in the last two days.", source: "", url: "" }];
  }

  const links = new Set();
  const texts = emails.map((email) => {
    const { text, links: found } = email.isHtml
      ? newsletterText(email.html)
      : { text: email.html, links: new Set(email.html.match(/https?:\/\/[^\s<>)"]+/g) || []) };
    found.forEach((url) => links.add(url));
    return `=== ${email.subject} ===\n${text}`;
  });

  const seen = new Set(history.map((h) => h.url).filter(Boolean));
  const { picks } = await structured(anthropic, PICKS_SCHEMA,
    `Pick the ${section.items} stories that best fit this brief:\n${section.prompt}\n\n` +
    `Only pick from the newsletters below, use each story's own link (not sponsor, ` +
    `job or TLDR links), and do not pick anything already covered.` + historyNote(history) +
    `\n\nNewsletters:\n${texts.join("\n\n").slice(0, 150000)}`);

  const chosen = picks
    .map((pick) => ({ ...pick, url: unwrapLink(pick.url) }))
    .filter((pick) => pick.url && links.has(pick.url) && !seen.has(pick.url))
    .slice(0, section.items);

  return Promise.all(chosen.map(async (pick) => ({
    headline: pick.headline,
    body: `${pick.summary} ${pick.why}`.trim(),
    source: new URL(pick.url).hostname.replace(/^www\./, ""),
    url: pick.url,
    article: await fetchArticle(env, pick.url)
  })));
}

function fillSection(env, anthropic, section, today, history) {
  if (section.kind === "email") return fillEmail(anthropic, section, env, history);
  if (section.kind === "tldr") return fillTldr(anthropic, section, env, history);
  return fillWeb(anthropic, section, today, history);
}

// Headlines and URLs from the last week's issues, per section id.
async function recentHistory(env, before) {
  const { results } = await env.DB.prepare(
    "SELECT date, content FROM paper_issues WHERE date < ? AND content IS NOT NULL ORDER BY date DESC LIMIT 7"
  ).bind(before).all();
  const bySection = new Map();
  for (const { date, content } of results) {
    for (const section of JSON.parse(content)) {
      const list = bySection.get(section.id) || [];
      for (const item of section.items) list.push({ date, ...item });
      bySection.set(section.id, list);
    }
  }
  return bySection;
}

// --- Layout --------------------------------------------------------------

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const safeUrl = (url) => /^https?:\/\//i.test(url || "") ? escapeHtml(url) : "";

// Sized to the tablet's screen (PAPER_WIDTH x PAPER_HEIGHT in wrangler.toml),
// black on white, large serif type, no images: what reads well on e-ink.
// Everything links: the contents jumps to each section and full article,
// headlines open the original, and each heading links back to the contents.
export function renderPaper(env, date, sections) {
  const width = env.PAPER_WIDTH || "125mm";
  const height = env.PAPER_HEIGHT || "167mm";
  const day = new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB",
    { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });

  // Full articles go at the back, numbered in order of appearance.
  const articles = [];
  sections.forEach(({ items = [] }) => items.forEach((item) => {
    if (item.article?.length) item.articleId = `a${articles.push(item)}`;
  }));

  const contents = sections.map(({ section, items = [] }) => `
    <li><a href="#s${section.id}">${escapeHtml(section.title)}</a>
      ${items.some((i) => i.articleId) ? `<ul>${items.filter((i) => i.articleId).map((i) =>
        `<li><a href="#${i.articleId}">${escapeHtml(i.headline)}</a></li>`).join("")}</ul>` : ""}
    </li>`).join("");

  const headline = (item) => safeUrl(item.url)
    ? `<a href="${safeUrl(item.url)}">${escapeHtml(item.headline)}</a>` : escapeHtml(item.headline);

  const body = sections.map(({ section, items, error }) => `
    <section id="s${section.id}">
      <h2>${escapeHtml(section.title)} <a class="up" href="#contents">↑</a></h2>
      ${error
        ? `<p class="error">Could not fill this section: ${escapeHtml(error)}</p>`
        : items.map((item) => `
          <div class="item">
            <h3>${headline(item)}</h3>
            <p>${escapeHtml(item.body)}${item.source ? ` <span class="src">${escapeHtml(item.source)}</span>` : ""}</p>
            ${item.articleId ? `<p class="more"><a href="#${item.articleId}">Full article →</a></p>`
              : item.url && item.article ? `<p class="more">Could not fetch the full text; tap the headline to read it online.</p>` : ""}
          </div>`).join("")}
    </section>`).join("");

  const back = articles.length ? `
    <section class="articles">
      <h2>Full articles <a class="up" href="#contents">↑</a></h2>
      ${articles.map((item) => `
        <div class="full" id="${item.articleId}">
          <h3>${headline(item)}</h3>
          <p class="src">${escapeHtml(item.source)}</p>
          ${item.article.map((p) => `<p>${escapeHtml(p)}</p>`).join("")}
          <p class="more"><a href="#contents">↑ Contents</a> · <a href="${safeUrl(item.url)}">Original</a></p>
        </div>`).join("")}
    </section>` : "";

  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<title>The Morning · ${escapeHtml(day)}</title>
<style>
  @page { size: ${width} ${height}; margin: 7mm 7mm 8mm; }
  * { box-sizing: border-box; }
  html { background: #fff; color: #000; }
  body { margin: 0 auto; max-width: ${width}; font: 11.5pt/1.38 Georgia, "Times New Roman", serif; }
  @media screen { body { padding: 7mm; } }
  a { color: #000; text-decoration: none; }
  h3 a { border-bottom: 0.5px solid #000; }
  header { text-align: center; border-bottom: 3px double #000; padding-bottom: 2mm; margin-bottom: 3mm; }
  header h1 { font-size: 26pt; line-height: 1; margin: 0; letter-spacing: 0.02em; }
  header p { margin: 1.5mm 0 0; text-align: center; font-size: 9pt; text-transform: uppercase; letter-spacing: 0.12em; }
  nav { font: 10pt/1.45 Helvetica, Arial, sans-serif; margin-bottom: 4mm; }
  nav ul { margin: 0; padding-left: 4mm; }
  nav > ul { padding-left: 0; list-style: none; columns: 1; }
  nav > ul > li { margin: 0.6mm 0; }
  nav > ul > li > a { font-weight: 700; }
  nav ul ul { font-size: 9pt; list-style: "– "; }
  section { margin-bottom: 4mm; }
  h2 { font: 700 8.5pt/1.2 Helvetica, Arial, sans-serif; text-transform: uppercase; letter-spacing: 0.14em;
       border-top: 1.5px solid #000; border-bottom: 0.5px solid #000; padding: 1mm 0; margin: 0 0 2mm;
       display: flex; justify-content: space-between; break-after: avoid; }
  .up { font-size: 10pt; padding: 0 1mm; }
  .item { break-inside: avoid; margin-bottom: 2.5mm; }
  h3 { font-size: 12.5pt; line-height: 1.2; margin: 0 0 0.8mm; break-after: avoid; }
  p { margin: 0; text-align: justify; hyphens: auto; }
  .src { font-style: italic; font-size: 9pt; }
  .more { font: 9pt Helvetica, Arial, sans-serif; margin-top: 0.8mm; text-align: left; }
  .error { font-style: italic; }
  .articles { break-before: page; }
  .full { margin-bottom: 6mm; }
  .full + .full { break-before: page; }
  .full p + p { text-indent: 4mm; }
  .full p.src, .full p.more { text-indent: 0; margin-bottom: 1.5mm; }
</style>
</head>
<body>
<header><h1>The Morning</h1>
<p>${escapeHtml(day)} · ${escapeHtml(london(new Date(), { hour: "2-digit", minute: "2-digit" }))}</p></header>
<nav id="contents"><ul>${contents}${articles.length ? `<li><a href="#${articles[0].articleId}">Full articles</a></li>` : ""}</ul></nav>
${body}
${back}
</body>
</html>`;
}

export async function printPdf(env, html) {
  if (!env.BROWSER) throw new Error("The BROWSER binding is missing from wrangler.toml.");
  const browser = await puppeteer.launch(env.BROWSER);
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "load" });
    return await page.pdf({ preferCSSPageSize: true, printBackground: true });
  } finally {
    await browser.close();
  }
}

// --- One run -------------------------------------------------------------

const now = () => Math.floor(Date.now() / 1000);

// Builds today's issue. Unless `force` is set, does nothing if today's is
// already done or in progress, so a retried cron never sends two.
// A section that fails prints its error in place; the rest still go out.
export async function runPaper(env, { force = false } = {}) {
  const date = londonDate();
  const existing = await env.DB.prepare("SELECT status, updated_at, cost_usd FROM paper_issues WHERE date = ?").bind(date).first();
  const stale = existing?.status === "running" && existing.updated_at < now() - 20 * 60;
  if (!force && existing && existing.status !== "failed" && !stale) return { date, skipped: true };

  await env.DB.prepare(
    `INSERT INTO paper_issues (date, status, created_at, updated_at) VALUES (?1, 'running', ?2, ?2)
     ON CONFLICT(date) DO UPDATE SET status = 'running', error = NULL, updated_at = ?2`
  ).bind(date, now()).run();

  // The day's limit covers every run that day, "Run now" presses included.
  const budget = new Budget(Number(env.PAPER_DAILY_BUDGET_USD) || 1, existing?.cost_usd || 0);

  try {
    const { results } = await env.DB.prepare("SELECT * FROM paper_sections ORDER BY position, id").all();
    const anthropic = client(env, budget);
    const today = new Date(`${date}T12:00:00Z`).toDateString();
    const history = await recentHistory(env, date);

    const sections = await Promise.all(results.map(async (section) => {
      try {
        return { section, items: await fillSection(env, anthropic, section, today, history.get(section.id) || []) };
      } catch (error) {
        return { section, error: error.message };
      }
    }));

    const html = renderPaper(env, date, sections);
    const content = JSON.stringify(sections.filter((s) => s.items).map(({ section, items }) => ({
      id: section.id, title: section.title, items: items.map(({ headline, url }) => ({ headline, url }))
    })));
    // Optional: also upload to Google Drive, if PAPER_DRIVE_FOLDER is set.
    // Otherwise the PDF is made when /paper/latest.pdf is opened.
    let driveId = null;
    if (env.PAPER_DRIVE_FOLDER && await googleConnected(env)) {
      driveId = await uploadPdf(env, env.PAPER_DRIVE_FOLDER, `The Morning ${date}.pdf`, await printPdf(env, html));
    }

    await env.DB.prepare(
      `UPDATE paper_issues SET status = 'done', html = ?2, drive_id = ?3, error = NULL, updated_at = ?4,
       content = ?5, cost_usd = ?6 WHERE date = ?1`
    ).bind(date, html, driveId, now(), content, budget.spent).run();
    return { date, driveId, cost: budget.spent };
  } catch (error) {
    await env.DB.prepare("UPDATE paper_issues SET status = 'failed', error = ?2, updated_at = ?3, cost_usd = ?4 WHERE date = ?1")
      .bind(date, error.message, now(), budget.spent).run();
    throw error;
  }
}

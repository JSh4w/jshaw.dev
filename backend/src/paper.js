// The morning paper. Each section of the template is filled by Claude Haiku,
// the result laid out as a small newspaper page, printed to PDF by Browser
// Rendering, and uploaded to a Google Drive folder the Viwoods tablet syncs.
//
// Runs from the cron in wrangler.toml at 06:30 London time, or from the
// "Run now" button on /paper.
//
// Secrets: ANTHROPIC_API_KEY, plus the Google ones listed in google.js.

import Anthropic from "@anthropic-ai/sdk";
import puppeteer from "@cloudflare/puppeteer";
import { recentEmails, uploadPdf, googleConnected } from "./google.js";

const MODEL = "claude-haiku-5-5";

// What every section comes back as, whatever its kind.
const SECTION_SCHEMA = {
  type: "json_schema",
  schema: {
    type: "object",
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          properties: {
            headline: { type: "string" },
            body: { type: "string" },
            source: { type: "string", description: "Publication or sender name, or empty" }
          },
          required: ["headline", "body", "source"],
          additionalProperties: false
        }
      }
    },
    required: ["items"],
    additionalProperties: false
  }
};

const SYSTEM = "You write sections of a personal morning newspaper read on a small " +
  "black-and-white e-ink tablet. Be factual, specific and brief. Plain text only: no " +
  "markdown, no links, no emoji. British English.";

// --- Dates ---------------------------------------------------------------

const london = (date, options) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", ...options }).format(date);

// "2026-12-02", the issue's key.
export const londonDate = (date = new Date()) =>
  london(date, { year: "numeric", month: "2-digit", day: "2-digit" }).split("/").reverse().join("-");

export const londonHour = (date = new Date()) => Number(london(date, { hour: "2-digit", hourCycle: "h23" }));

// --- Filling sections ------------------------------------------------------

const client = (env) => {
  if (!env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set.");
  return new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
};

const textOf = (message) => message.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();

// Shapes free-form notes into the section's items. A separate call without
// tools, so structured output never has to mix with web search results.
async function toItems(anthropic, section, notes) {
  const message = await anthropic.messages.create({
    model: MODEL,
    max_tokens: 16000,
    system: SYSTEM,
    output_config: { effort: "low", format: SECTION_SCHEMA },
    messages: [{
      role: "user",
      content: `Section: ${section.title}\nBrief: ${section.prompt}\n` +
        `Write it in at most ${section.words} words in total, as a few items.\n\n` +
        `Material:\n${notes}`
    }]
  });
  if (message.stop_reason === "refusal") throw new Error("The model declined this section.");
  return JSON.parse(textOf(message)).items;
}

// Web sections: Haiku searches, writes notes, then they are shaped into items.
async function fillWeb(anthropic, section, today) {
  const messages = [{
    role: "user",
    content: `Today is ${today}. Research this for my morning paper and write up what you find ` +
      `as plain notes with the facts and their sources:\n\n${section.prompt}`
  }];

  // The server runs the searches; pause_turn means it hit its own step limit
  // and wants the same conversation sent back to carry on.
  let message;
  for (let turn = 0; turn < 3; turn++) {
    message = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 16000,
      system: SYSTEM,
      tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 5,
        user_location: { type: "approximate", country: "GB", timezone: "Europe/London" } }],
      messages
    });
    if (message.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: message.content });
  }
  if (message.stop_reason === "refusal") throw new Error("The model declined this section.");

  return toItems(anthropic, section, textOf(message));
}

async function fillEmail(anthropic, section, env) {
  const emails = await recentEmails(env);
  if (!emails.length) return [{ headline: "Nothing new", body: "No inbox mail in the last day.", source: "" }];

  const list = emails.map((e, i) =>
    `${i + 1}. ${e.unread ? "[unread] " : ""}From: ${e.from}\n   Subject: ${e.subject}\n   ${e.snippet}`
  ).join("\n");
  return toItems(anthropic, section, `My inbox from the last 24 hours:\n${list}`);
}

async function fillSection(env, anthropic, section, today) {
  if (section.kind === "email") return fillEmail(anthropic, section, env);
  return fillWeb(anthropic, section, today);
}

// --- Layout --------------------------------------------------------------

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Sized to the tablet's screen (PAPER_WIDTH x PAPER_HEIGHT in wrangler.toml),
// black on white, large serif type, no images: what reads well on e-ink.
export function renderPaper(env, date, sections) {
  const width = env.PAPER_WIDTH || "125mm";
  const height = env.PAPER_HEIGHT || "167mm";
  const day = new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB",
    { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });

  const body = sections.map(({ section, items, error }) => `
    <section>
      <h2>${escapeHtml(section.title)}</h2>
      ${error
        ? `<p class="error">Could not fill this section: ${escapeHtml(error)}</p>`
        : items.map((item) => `
          <article>
            <h3>${escapeHtml(item.headline)}</h3>
            <p>${escapeHtml(item.body)}${item.source ? ` <span class="src">${escapeHtml(item.source)}</span>` : ""}</p>
          </article>`).join("")}
    </section>`).join("");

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
  header { text-align: center; border-bottom: 3px double #000; padding-bottom: 2mm; margin-bottom: 3mm; }
  header h1 { font-size: 26pt; line-height: 1; margin: 0; letter-spacing: 0.02em; }
  header p { margin: 1.5mm 0 0; text-align: center; font-size: 9pt; text-transform: uppercase; letter-spacing: 0.12em; }
  section { margin-bottom: 4mm; }
  h2 { font: 700 8.5pt/1.2 Helvetica, Arial, sans-serif; text-transform: uppercase; letter-spacing: 0.14em;
       border-top: 1.5px solid #000; border-bottom: 0.5px solid #000; padding: 1mm 0; margin: 0 0 2mm;
       break-after: avoid; }
  article { break-inside: avoid; margin-bottom: 2.5mm; }
  h3 { font-size: 12.5pt; line-height: 1.2; margin: 0 0 0.8mm; }
  p { margin: 0; text-align: justify; hyphens: auto; }
  .src { font-style: italic; font-size: 9pt; }
  .error { font-style: italic; }
</style>
</head>
<body>
<header><h1>The Morning</h1>
<p>${escapeHtml(day)} · ${escapeHtml(london(new Date(), { hour: "2-digit", minute: "2-digit" }))}</p></header>
${body}
</body>
</html>`;
}

async function printPdf(env, html) {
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
  const existing = await env.DB.prepare("SELECT status, updated_at FROM paper_issues WHERE date = ?").bind(date).first();
  const stale = existing?.status === "running" && existing.updated_at < now() - 20 * 60;
  if (!force && existing && existing.status !== "failed" && !stale) return { date, skipped: true };

  await env.DB.prepare(
    `INSERT INTO paper_issues (date, status, created_at, updated_at) VALUES (?1, 'running', ?2, ?2)
     ON CONFLICT(date) DO UPDATE SET status = 'running', error = NULL, updated_at = ?2`
  ).bind(date, now()).run();

  try {
    const { results } = await env.DB.prepare("SELECT * FROM paper_sections ORDER BY position, id").all();
    const anthropic = client(env);
    const today = new Date(`${date}T12:00:00Z`).toDateString();

    const sections = await Promise.all(results.map(async (section) => {
      try {
        return { section, items: await fillSection(env, anthropic, section, today) };
      } catch (error) {
        return { section, error: error.message };
      }
    }));

    const html = renderPaper(env, date, sections);
    let driveId = null;
    let note = null;
    if (await googleConnected(env)) {
      const pdf = await printPdf(env, html);
      driveId = await uploadPdf(env, env.PAPER_DRIVE_FOLDER || "Morning Paper", `The Morning ${date}.pdf`, pdf);
    } else {
      note = "Google is not connected, so no PDF was sent.";
    }

    await env.DB.prepare(
      "UPDATE paper_issues SET status = 'done', html = ?2, drive_id = ?3, error = ?4, updated_at = ?5 WHERE date = ?1"
    ).bind(date, html, driveId, note, now()).run();
    return { date, driveId, note };
  } catch (error) {
    await env.DB.prepare("UPDATE paper_issues SET status = 'failed', error = ?2, updated_at = ?3 WHERE date = ?1")
      .bind(date, error.message, now()).run();
    throw error;
  }
}

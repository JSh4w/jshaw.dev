import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";

// Helpers for the paper: turning a newsletter into a list of links, and
// fetching an article's full text (and picture) so it can be printed.

// Query parameters that only track the click (AlphaSignal adds signin=google).
const TRACKING_PARAMS = new Set(["signin", "mc_cid", "mc_eid", "ref_src", "_hsenc", "_hsmi", "mkt_tok"]);

// TLDR wraps every link in a click tracker:
//   https://tracking.tldrnewsletter.com/CL0/https:%2F%2Fexample.com%2Fstory/1/0100.../abc=
// This recovers the real URL, and strips utm_* parameters.
export function unwrapLink(href) {
  let url = href;
  const tracked = url.match(/\/CL0\/([^/]+)\//);
  if (tracked) {
    try { url = decodeURIComponent(tracked[1]); } catch { /* leave as is */ }
  }
  try {
    const parsed = new URL(substackTarget(url) || url);
    for (const key of [...parsed.searchParams.keys()]) {
      if (key.startsWith("utm_") || TRACKING_PARAMS.has(key)) parsed.searchParams.delete(key);
    }
    return parsed.href;
  } catch {
    return null;
  }
}

// Substack's emails wrap links as substack.com/redirect/2/<base64 JSON>.<sig>,
// with the real URL in the JSON's "e". Returns it, or null.
function substackTarget(url) {
  const encoded = url.match(/substack\.com\/redirect\/\d+\/([A-Za-z0-9_-]+)/)?.[1];
  if (!encoded) return null;
  try {
    const target = JSON.parse(atob(encoded.replace(/-/g, "+").replace(/_/g, "/"))).e;
    return typeof target === "string" && /^https?:\/\//.test(target) ? target : null;
  } catch {
    return null;
  }
}

const decodeEntities = (text) => text
  .replace(/&nbsp;/g, " ").replace(/&#39;|&rsquo;|&lsquo;/g, "'").replace(/&quot;|&ldquo;|&rdquo;/g, '"')
  .replace(/&mdash;/g, "—").replace(/&ndash;/g, "–").replace(/&hellip;/g, "…")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&amp;/g, "&");

// Newsletter HTML -> plain text where every link reads "text [url]", plus the
// set of links found, so the model can only pick URLs that were really there.
export function newsletterText(html) {
  const links = new Set();
  const text = decodeEntities(html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "")
    .replace(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, inner) => {
      const url = unwrapLink(decodeEntities(href));
      const label = inner.replace(/<[^>]+>/g, "").trim();
      if (!url || !/^https?:/.test(url) || !label) return label;
      links.add(url);
      return `${label} [${url}]`;
    })
    .replace(/<(br|\/p|\/div|\/tr|\/h\d|\/li)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, ""))
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
  return { text, links };
}

const BROWSER_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/131.0 Safari/537.36";

// Fetches a web page, following redirects one hop at a time. Cloudflare counts
// every hop as a request, so each is counted here, and none is made once the
// run is down to the requests it keeps back (env.requests.floor) for the steps
// that must still happen. Returns { response, url } or null.
async function getPage(env, url, timeout) {
  let current = url;
  for (let hop = 0; hop < 5; hop++) {
    if (env.requests && env.requests.left <= env.requests.floor) return null;
    env.requests?.take();
    const response = await fetch(current, {
      headers: { "User-Agent": BROWSER_UA, Accept: "text/html", "Accept-Language": "en-GB,en;q=0.9" },
      redirect: "manual",
      signal: AbortSignal.timeout(timeout)
    });
    const location = response.headers.get("Location");
    if (response.status >= 300 && response.status < 400 && location) {
      current = new URL(location, current).href;
      continue;
    }
    return { response, url: current };
  }
  return null;
}

// Click trackers and link shorteners that hide the real URL behind a redirect
// (unlike TLDR's /CL0/ links and Substack's, which carry it inside).
const TRACKER = /(^|\.)(app\.alphasignal\.ai|links\.tldrnewsletter\.com|link\.mail\.beehiiv\.com|list-manage\.com|sendgrid\.net|t\.co|bit\.ly|lnkd\.in)$/i;

export const isTracker = (url) => { try { return TRACKER.test(new URL(url).hostname); } catch { return false; } };

// Follows a tracker's redirects until they leave the tracker, without fetching
// the page they land on, and returns that URL without tracking tags. Some
// trackers (AlphaSignal's) answer 200 with a page that moves on by script or
// <meta http-equiv="refresh">, so such a page is read for where it goes.
// Returns the URL unchanged if it is not a tracker, or null if the trail
// cannot be followed.
export async function resolveLink(env, url) {
  let current = url;
  for (let hop = 0; hop < 5 && isTracker(current); hop++) {
    if (env.requests && env.requests.left <= env.requests.floor) return null;
    env.requests?.take();
    try {
      const response = await fetch(current, {
        headers: { "User-Agent": BROWSER_UA, Accept: "text/html" },
        redirect: "manual",
        signal: AbortSignal.timeout(8000)
      });
      const location = response.headers.get("Location");
      if (response.status >= 300 && response.status < 400 && location) {
        current = new URL(location, current).href;
        continue;
      }
      const next = response.ok ? pageRedirect((await response.text()).slice(0, 20000)) : null;
      if (!next) return null;
      current = new URL(next, current).href;
    } catch {
      return null;
    }
  }
  return isTracker(current) ? null : unwrapLink(current);
}

// Where a redirect page sends the browser: its meta refresh, else a
// location.replace / location.href assignment in a script. Exported for testing.
export function pageRedirect(html) {
  const meta = html.match(/<meta[^>]+http-equiv=["']?refresh["']?[^>]*content=["'][^"']*?url=([^"'>]+)["']/i)
    || html.match(/<meta[^>]+content=["'][^"']*?url=([^"'>]+)["'][^>]*http-equiv=["']?refresh/i);
  if (meta) return decodeEntities(meta[1].trim());
  const script = html.match(/location(?:\.href)?\s*(?:=|\.replace\(|\.assign\()\s*["']([^"']+)["']/);
  if (script) {
    return script[1].replace(/\\u([0-9a-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\\//g, "/");
  }
  return null;
}

// The article's text, found with Mozilla Readability (the engine behind
// Firefox's Reader View) running on linkedom, a DOM that works in Workers.
// Tries a plain fetch first (cheap). If that yields little (a script-built
// page) and the run has requests to spare, renders it in Browser Rendering
// and runs Readability on the result.
// Returns { blocks, image }: blocks is [] when nothing readable comes back
// (a paywall, or a digest page that is only links); image is the page's
// preview picture, or null. See extractArticle for the blocks.
export async function fetchArticle(env, url, maxWords = 2500) {
  let blocks = [];
  let image = null;
  try {
    ({ blocks, image } = await fetchBlocks(env, url));
  } catch { /* fall through to the browser */ }

  // A browser session costs several requests, so it is only tried when the
  // run's limit is high (Workers Paid), never on the free plan's 50.
  if (wordCount(blocks) < 150 && env.BROWSER && (env.requests?.limit ?? Infinity) > 50) {
    env.requests?.take(5);
    try {
      const rendered = await renderBlocks(env, url);
      if (wordCount(rendered.blocks) > wordCount(blocks)) blocks = rendered.blocks;
      image ||= rendered.image;
    } catch { /* give up quietly; the caller prints the summary instead */ }
  }
  return { blocks: trimWords(blocks, maxWords), image };
}

export const wordCount = (blocks) => blocks.reduce((n, b) => n + b.x.split(/\s+/).filter(Boolean).length, 0);

function trimWords(blocks, maxWords) {
  const out = [];
  let words = 0;
  for (const block of blocks) {
    if (words >= maxWords) {
      out.push({ t: "more", x: "Continues at the original." });
      break;
    }
    out.push(block);
    words += block.x.split(/\s+/).length;
  }
  return out;
}

// Characters that never print but break justification and hyphenation.
const INVISIBLE = /[​-‍⁠﻿­]/g;
// Also drops footnote marks ("[1]", "[citation needed]") and "↑" back-links.
const tidy = (text) => text.replace(INVISIBLE, "").replace(/\[(\d+|[a-z]|citation needed|edit)\]/gi, "")
  .replace(/^↑\s*/, "").replace(/\s+/g, " ").trim();

// Lines that are page furniture, not the article.
const JUNK = [
  /^(advertisement|sponsored( content)?|subscribe|sign up|share (this|on|article)|related( articles| stories| reading)?:?|read (more|next|story|the full|also)|cookie|all rights reserved|follow us|click (here|for)|tap (here|for)|skip (to|advert))\b/i,
  /^(published|updated|posted|last (updated|modified)|first published)\b.{0,90}$/i,
  /^(image|photo|picture|illustration|video|graphic)?\s*(credit|source|courtesy)s?\s*[:|]/i,
  /^(hello|hi|hey|good morning|morning)\b[^.]{0,40}[,!]$/i,
  /you are about to be charged/i,
  /^disclaimer:/i,
  /^(this (article|story|post) (was|is) (first |originally )?published|originally published)/i,
  /^(listen to (this|the) (article|story)|\d+ min(ute)?s? (read|listen))\.?$/i,
  /^(by|words by)\s*[A-Z][\w.'-]+(\s+[A-Z][\w.'-]+){0,3}$/,
  /^(getty images|reuters|ap photo|afp)\b.{0,40}$/i,
  /^©|all rights reserved\.?$/i,
  /^from [\w.-]+\.(com|org|net|io|co\.uk)$/i
];
const isJunk = (text) => JUNK.some((re) => re.test(text));

// A paywall's pitch, printed in place of the article (the FT's, for one).
const PAYWALL = /\b(try unlimited access|subscribe to (read|continue)|to continue reading|already a subscriber|start your free trial|complete digital access|become a member to read|this article is for subscribers)\b/i;

// Where the article ends and the site's own links begin.
const TAIL = /^(related|follow related|more (from|on|stories|like this|news)|read (next|more)|recommended|popular|you (may|might) also like|most (read|popular)|trending|latest (news|stories)|about the author|comments?|external links|references|see also|further reading|footnotes|journal|article title|article publication date|method of research|subject of research|keywords|tags|topics)\b/i;

// Digest pages repeat "Read story" (or similar) under every blurb.
const READ_LINK = /^(read (the )?(story|more|full|article)|full story|continue reading)\b/i;

const words = (text) => new Set(text.toLowerCase().match(/[a-z0-9]+/g) || []);
function similar(a, b) {
  const wa = words(a), wb = words(b);
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared++;
  return shared / Math.max(1, Math.min(wa.size, wb.size));
}

// HTML -> { blocks, image }. Blocks are the article's text in order, each
// { t, x } with t one of: p (paragraph), h (subheading), li (bullet), ol
// (numbered item), q (quotation), code (preformatted, newlines kept). Page
// furniture, captions, bylines and repeats are left out, and a page that is
// mostly links to other stories (a digest) gives no blocks.
// image is the page's preview picture or null. Exported for testing.
export function extractArticle(html, url) {
  const { document } = parseHTML(html);
  const image = previewImage(document, url);
  // Readability resolves relative links against the page's own address.
  if (!document.querySelector("base")) {
    const base = document.createElement("base");
    base.setAttribute("href", url);
    document.head?.appendChild(base);
  }
  const article = new Readability(document, { charThreshold: 300 }).parse();
  if (!article?.content) return { blocks: [], image };

  const { document: content } = parseHTML(`<!doctype html><html><body>${article.content}</body></html>`);
  const BLOCK = "p, h1, h2, h3, h4, h5, h6, blockquote, li, pre";
  const raw = [];
  for (const el of content.querySelectorAll(BLOCK)) {
    const tag = el.tagName.toLowerCase();
    if (el.closest("figure, figcaption, table, nav, aside, footer")) continue;
    if (tag !== "pre" && el.parentElement?.closest("pre")) continue;
    if (tag !== "pre" && el.querySelector(BLOCK)) continue;  // innermost blocks only
    if (tag === "pre") {
      const code = el.textContent.replace(INVISIBLE, "").replace(/\t/g, "  ").replace(/\s+$/, "")
        .split("\n").slice(0, 80).join("\n");
      if (code.trim()) raw.push({ t: "code", x: code });
      continue;
    }
    const x = tidy(el.textContent);
    if (!x) continue;
    if (/^h\d$/.test(tag)) raw.push({ t: "h", x });
    else if (el.closest("li")) raw.push({ t: el.closest("ol") ? "ol" : "li", x });
    else if (el.closest("blockquote")) raw.push({ t: "q", x });
    else raw.push({ t: "p", x });
  }

  // A digest: "Read story" under every blurb, or a page that is mostly a list of headlines.
  const readLinks = raw.filter((b) => READ_LINK.test(b.x)).length;
  const listItems = raw.filter((b) => b.t === "li" || b.t === "ol").length;
  if ((readLinks >= 4 && readLinks / raw.length > 0.12) || (listItems >= 25 && listItems / raw.length > 0.5)) {
    return { blocks: [], image, digest: true };
  }

  const title = tidy(article.title || "");
  const seen = new Set();
  const blocks = [];
  for (const block of raw) {
    if ((block.t === "h" || block.x.length < 40) && TAIL.test(block.x) && blocks.length > 3) break;
    if (block.t !== "code") {
      if (isJunk(block.x) || READ_LINK.test(block.x)) continue;
      if (block.t === "h" && (block.x.length > 160 || (title && similar(block.x, title) > 0.9))) continue;
      if ((block.t === "p" || block.t === "q") && (block.x.length < 12 || !block.x.includes(" "))) continue;
    }
    const key = block.x.toLowerCase().replace(/[^a-z0-9]+/g, "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    blocks.push(block);
  }

  // A paywall: its pitch and a teaser are all there is. Better no copy than that.
  if (blocks.some((b) => PAYWALL.test(b.x)) && wordCount(blocks) < 500) return { blocks: [], image, paywall: true };

  // Datelines and place names at the top ("West of England"): short, no full stop.
  while (blocks.length > 3 && blocks[0].t === "p" && blocks[0].x.length < 40 && !/[.!?"”]$/.test(blocks[0].x)) blocks.shift();

  // A standfirst that the first paragraph then repeats in other words.
  if (blocks.length > 2 && blocks[0].t === "p" && blocks[1].t === "p" && similar(blocks[0].x, blocks[1].x) > 0.6) {
    blocks.shift();
  }
  // Subheadings with nothing under them.
  const cleaned = blocks.filter((b, i) => b.t !== "h" || (blocks[i + 1] && blocks[i + 1].t !== "h"));
  return { blocks: cleaned, image };
}

// Preview pictures that are a site's logo or stock placeholder, not the story's.
const LOGO = /logo|favicon|placeholder|default[-_]?(og|share|social|image|thumb)|site[-_]?image|\/brand(ing)?\//i;
const storyImage = (url) => url && !LOGO.test(url) ? url : null;

// The picture a page offers for link previews (og:image, else twitter:image),
// as an absolute https URL, or null.
function previewImage(document, url) {
  const meta = (key) => document.querySelector(`meta[property="${key}"], meta[name="${key}"]`)?.getAttribute("content");
  const raw = meta("og:image:secure_url") || meta("og:image") || meta("twitter:image") || meta("twitter:image:src");
  if (!raw) return null;
  try {
    const image = URL.canParse(raw) ? new URL(raw) : new URL(raw, url);
    if (image.protocol === "http:") image.protocol = "https:";
    return image.protocol === "https:" ? storyImage(image.href) : null;
  } catch {
    return null;
  }
}

async function fetchBlocks(env, url) {
  const page = await getPage(env, url, 15000);
  const response = page?.response;
  if (!response?.ok || !(response.headers.get("Content-Type") || "").includes("html")) return { blocks: [], image: null };
  return extractArticle(await response.text(), page.url);
}

async function renderBlocks(env, url) {
  const { default: puppeteer } = await import("@cloudflare/puppeteer");
  const browser = await puppeteer.launch(env.BROWSER);
  try {
    const page = await browser.newPage();
    await page.setUserAgent(BROWSER_UA);
    await page.goto(url, { waitUntil: "networkidle2", timeout: 20000 });
    return extractArticle(await page.content(), page.url());
  } finally {
    await browser.close();
  }
}

// The picture a page offers for link previews (og:image, else twitter:image),
// as an absolute https URL, or null. Only the <head> is read, so it is quick.
export async function fetchImage(env, url) {
  try {
    const page = await getPage(env, url, 8000);
    const response = page?.response;
    if (!response?.ok || !(response.headers.get("Content-Type") || "").includes("html")) return null;

    const found = {};
    const meta = {
      element(el) {
        const key = (el.getAttribute("property") || el.getAttribute("name") || "").toLowerCase();
        const value = el.getAttribute("content");
        if (value && ["og:image", "og:image:secure_url", "twitter:image", "twitter:image:src"].includes(key)) {
          found[key] ??= value;
        }
      }
    };
    await new HTMLRewriter().on("head meta", meta).transform(response).arrayBuffer();

    const raw = found["og:image:secure_url"] || found["og:image"] || found["twitter:image"] || found["twitter:image:src"];
    if (!raw) return null;
    const image = new URL(decodeEntities(raw), page.url);
    if (image.protocol === "http:") image.protocol = "https:";
    return image.protocol === "https:" ? storyImage(image.href) : null;
  } catch {
    return null;
  }
}

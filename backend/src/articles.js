import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";

// Helpers for the paper: turning a newsletter into a list of links, and
// fetching an article's full text (and picture) so it can be printed.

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
      if (key.startsWith("utm_")) parsed.searchParams.delete(key);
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
// the page they land on, and returns that URL without utm_* tags. Returns the
// URL unchanged if it is not a tracker, or null if the trail cannot be followed.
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
      if (!(response.status >= 300 && response.status < 400 && location)) return null;
      current = new URL(location, current).href;
    } catch {
      return null;
    }
  }
  return isTracker(current) ? null : unwrapLink(current);
}

// The article's paragraphs, found with Mozilla Readability (the engine behind
// Firefox's Reader View, and the JavaScript counterpart of newspaper4k's and
// news-please's extractors) running on linkedom, a DOM that works in Workers.
// Tries a plain fetch first (cheap). If that yields little (a script-built
// page) and the run has requests to spare, renders it in Browser Rendering
// and runs Readability on the result.
// Returns { paragraphs, image }: paragraphs is [] when nothing readable comes
// back (e.g. a paywall); image is the page's preview picture, or null.
export async function fetchArticle(env, url, maxWords = 2500) {
  let paragraphs = [];
  let image = null;
  try {
    ({ paragraphs, image } = await fetchParagraphs(env, url));
  } catch { /* fall through to the browser */ }

  // A browser session costs several requests, so it is only tried when the
  // run's limit is high (Workers Paid), never on the free plan's 50.
  if (wordCount(paragraphs) < 150 && env.BROWSER && (env.requests?.limit ?? Infinity) > 50) {
    env.requests?.take(5);
    try {
      const rendered = await renderParagraphs(env, url);
      paragraphs = rendered.paragraphs;
      image ||= rendered.image;
    } catch { /* give up quietly; the caller prints the summary instead */ }
  }
  return { paragraphs: trimWords(paragraphs, maxWords), image };
}

const wordCount = (paragraphs) => paragraphs.join(" ").split(/\s+/).filter(Boolean).length;

function trimWords(paragraphs, maxWords) {
  const out = [];
  let words = 0;
  for (const p of paragraphs) {
    if (words >= maxWords) {
      out.push("[Continues at the original.]");
      break;
    }
    out.push(p);
    words += p.split(/\s+/).length;
  }
  return out;
}

// Boilerplate Readability sometimes keeps at the edges of an article.
const JUNK = /^(advertisement|subscribe|sign up|share this|related:|read more|cookie|©|all rights reserved)/i;
const keep = (text) => text.length >= 25 && !JUNK.test(text);

// HTML -> { paragraphs: the article's text blocks (paragraphs, subheadings,
// quotes, list items) in order, image: its preview picture or null }.
// Exported for testing.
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
  if (!article?.content) return { paragraphs: [], image };

  const { document: content } = parseHTML(`<!doctype html><html><body>${article.content}</body></html>`);
  const paragraphs = [...content.querySelectorAll("p, h2, h3, h4, blockquote, li")]
    .filter((el) => !el.querySelector("p, li"))  // innermost blocks only, no repeats
    .map((el) => el.textContent.replace(/\s+/g, " ").trim())
    .filter(keep);
  return { paragraphs, image };
}

// The picture a page offers for link previews (og:image, else twitter:image),
// as an absolute https URL, or null.
function previewImage(document, url) {
  const meta = (key) => document.querySelector(`meta[property="${key}"], meta[name="${key}"]`)?.getAttribute("content");
  const raw = meta("og:image:secure_url") || meta("og:image") || meta("twitter:image") || meta("twitter:image:src");
  if (!raw) return null;
  try {
    const image = URL.canParse(raw) ? new URL(raw) : new URL(raw, url);
    if (image.protocol === "http:") image.protocol = "https:";
    return image.protocol === "https:" ? image.href : null;
  } catch {
    return null;
  }
}

async function fetchParagraphs(env, url) {
  const page = await getPage(env, url, 15000);
  const response = page?.response;
  if (!response?.ok || !(response.headers.get("Content-Type") || "").includes("html")) return { paragraphs: [], image: null };
  return extractArticle(await response.text(), page.url);
}

async function renderParagraphs(env, url) {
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
    return image.protocol === "https:" ? image.href : null;
  } catch {
    return null;
  }
}

// arXiv papers: the HTML version (arxiv.org/html/<id>, experimental, made
// for most papers since late 2023) reads far better on the tablet than the
// PDF or the abstract page. Given an arXiv abstract, PDF or HTML link, returns
// { html, abs } for the paper, or null for any other link.
export function arxivLinks(url) {
  const id = String(url || "").match(
    /^https?:\/\/(?:www\.|export\.)?arxiv\.org\/(?:abs|pdf|html)\/((?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?)(?:\.pdf)?\/?(?:[?#].*)?$/i)?.[1];
  return id ? { html: `https://arxiv.org/html/${id}`, abs: `https://arxiv.org/abs/${id}` } : null;
}

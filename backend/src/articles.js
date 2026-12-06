// Helpers for the TLDR section: turning a newsletter into a list of links, and
// fetching an article's full text so it can be printed in the paper.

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
    const parsed = new URL(url);
    for (const key of [...parsed.searchParams.keys()]) {
      if (key.startsWith("utm_")) parsed.searchParams.delete(key);
    }
    return parsed.href;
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

// The article's paragraphs. Tries a plain fetch first (cheap), reading <p>
// elements, preferring those inside <article> or <main>. If that yields little
// (a script-built page), renders it in Browser Rendering instead. Returns []
// when nothing readable comes back, e.g. a paywall.
export async function fetchArticle(env, url, maxWords = 2500) {
  let paragraphs = [];
  try {
    paragraphs = await fetchParagraphs(url);
  } catch { /* fall through to the browser */ }

  if (wordCount(paragraphs) < 150 && env.BROWSER) {
    try {
      paragraphs = await renderParagraphs(env, url);
    } catch { /* give up quietly; the caller prints the summary instead */ }
  }
  return trimWords(paragraphs, maxWords);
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

// Boilerplate that tends to sit in <p> tags around an article.
const JUNK = /^(advertisement|subscribe|sign up|share this|related:|read more|cookie|©|all rights reserved)/i;
const keep = (text) => text.length >= 40 && !JUNK.test(text);

async function fetchParagraphs(url) {
  const response = await fetch(url, {
    headers: { "User-Agent": BROWSER_UA, Accept: "text/html", "Accept-Language": "en-GB,en;q=0.9" },
    redirect: "follow",
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok || !(response.headers.get("Content-Type") || "").includes("html")) return [];

  // Each matched <p> starts a new entry; its text chunks are appended to it.
  const inArticle = [];
  const everywhere = [];
  const collect = (bucket) => ({
    element() { bucket.push({ text: "" }); },
    text(chunk) { if (bucket.length) bucket[bucket.length - 1].text += chunk.text; }
  });

  await new HTMLRewriter()
    .on("article p, main p", collect(inArticle))
    .on("p", collect(everywhere))
    .transform(response)
    .arrayBuffer();

  const clean = (list) => list.map((p) => decodeEntities(p.text).replace(/\s+/g, " ").trim()).filter(keep);
  const article = clean(inArticle);
  return wordCount(article) >= 150 ? article : clean(everywhere);
}

async function renderParagraphs(env, url) {
  const { default: puppeteer } = await import("@cloudflare/puppeteer");
  const browser = await puppeteer.launch(env.BROWSER);
  try {
    const page = await browser.newPage();
    await page.setUserAgent(BROWSER_UA);
    await page.goto(url, { waitUntil: "networkidle2", timeout: 20000 });
    const paragraphs = await page.evaluate(() => {
      const root = document.querySelector("article") || document.querySelector("main") || document.body;
      return [...root.querySelectorAll("p")].map((p) => p.innerText.replace(/\s+/g, " ").trim());
    });
    return paragraphs.filter(keep);
  } finally {
    await browser.close();
  }
}

// The picture a page offers for link previews (og:image, else twitter:image),
// as an absolute https URL, or null. Only the <head> is read, so it is quick.
export async function fetchImage(url) {
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": BROWSER_UA, Accept: "text/html", "Accept-Language": "en-GB,en;q=0.9" },
      redirect: "follow",
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok || !(response.headers.get("Content-Type") || "").includes("html")) return null;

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
    const image = new URL(decodeEntities(raw), response.url);
    if (image.protocol === "http:") image.protocol = "https:";
    return image.protocol === "https:" ? image.href : null;
  } catch {
    return null;
  }
}

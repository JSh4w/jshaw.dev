// Obsidian notes, read from the vault's GitHub backup. Obsidian Sync has no
// API, so the vault is also pushed to a private repo by the Obsidian Git
// plugin, and GitHub renders each note's Markdown to (sanitised) HTML.
//
// Set OBSIDIAN_REPO and OBSIDIAN_NOTES in wrangler.toml, create a fine-grained
// token with read-only Contents access to just that repo at
// https://github.com/settings/personal-access-tokens, then:
//   npx wrangler secret put OBSIDIAN_TOKEN

import { escapeHtml } from "./pages.js";

const MERMAID = /^```mermaid[^\n]*\n([\s\S]*?)^```[ \t]*$/gm;

async function github(env, path, init = {}) {
  const response = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${env.OBSIDIAN_TOKEN}`,
      "User-Agent": "jshaw-dev-backend",
      "X-GitHub-Api-Version": "2022-11-28",
      ...init.headers
    }
  });
  if (!response.ok) {
    throw new Error(`Obsidian request failed: ${response.status} ${await response.text()}`);
  }
  return response.text();
}

// One note as HTML. GitHub's renderer leaves Mermaid diagrams (Obsidian's
// charts, Gantt included) for its own site to draw, so they are taken out
// first and put back as <pre class="mermaid"> for the page to draw instead.
async function readNote(env, note) {
  // Note paths often hold spaces, so each segment is encoded, not the slashes.
  const path = note.split("/").map(encodeURIComponent).join("/");
  const markdown = await github(env, `/repos/${env.OBSIDIAN_REPO}/contents/${path}`, {
    headers: { Accept: "application/vnd.github.raw" }
  });

  const diagrams = [];
  const text = markdown.replace(MERMAID, (_, source) => `\n\nOBSIDIANMERMAID${diagrams.push(source) - 1}\n\n`);
  const html = await github(env, "/markdown", {
    method: "POST",
    body: JSON.stringify({ text, mode: "gfm", context: env.OBSIDIAN_REPO })
  });
  return html.replace(/<p>OBSIDIANMERMAID(\d+)<\/p>/g,
    (_, index) => `<pre class="mermaid">${escapeHtml(diagrams[index])}</pre>`);
}

// Each note in OBSIDIAN_NOTES as { name, html }, or null when not configured.
export async function readNotes(env) {
  const notes = (env.OBSIDIAN_NOTES || "").split(",").map((note) => note.trim()).filter(Boolean);
  if (!env.OBSIDIAN_TOKEN || !env.OBSIDIAN_REPO || notes.length === 0) return null;

  return Promise.all(notes.map(async (note) => ({
    name: note.split("/").pop().replace(/\.md$/, ""),
    html: await readNote(env, note)
  })));
}

// Notes from the Obsidian vault, sent here by the "jshaw.dev paper" plugin
// (obsidian-plugin/ at the top of this repo), which uses Obsidian's Vault API
// to send the notes in your learning folder whenever they change. They are
// kept in D1, so reading them in the morning costs the paper no requests.
//
// The plugin signs in with a shared token. Make a long random one, then:
//   npx wrangler secret put OBSIDIAN_PUSH_TOKEN
// and paste the same value into the plugin's settings in Obsidian.

const MAX_NOTES = 500;
const MAX_NOTE_CHARS = 200000;

const json = (body, status = 200) => Response.json(body, { status });

// Compares two strings in time that does not depend on where they differ.
async function sameSecret(a, b) {
  const key = crypto.getRandomValues(new Uint8Array(32));
  const hmac = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.sign("HMAC", hmac, new TextEncoder().encode(s))));
  const [u, v] = [new Uint8Array(x), new Uint8Array(y)];
  return u.every((byte, i) => byte === v[i]);
}

// POST /api/obsidian/notes with "Authorization: Bearer <OBSIDIAN_PUSH_TOKEN>"
// and JSON { notes: [{ path, content, mtime }], deleted: [path], replace, keep }.
// With replace, every stored note not in `keep` (or, without it, not in
// `notes`) is removed: a full resend, whose later batches just add notes.
export async function receiveNotes(request, env) {
  if (request.method !== "POST") return json({ error: "Use POST." }, 405);
  const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!env.OBSIDIAN_PUSH_TOKEN || !token || !(await sameSecret(token, env.OBSIDIAN_PUSH_TOKEN))) {
    return json({ error: "Not allowed." }, 401);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Send JSON." }, 400);
  }
  const notes = Array.isArray(body.notes) ? body.notes : [];
  const deleted = Array.isArray(body.deleted) ? body.deleted.filter((p) => typeof p === "string") : [];
  if (notes.length > MAX_NOTES || deleted.length > MAX_NOTES) return json({ error: `At most ${MAX_NOTES} notes at once.` }, 413);
  for (const note of notes) {
    if (typeof note?.path !== "string" || !note.path.endsWith(".md") || note.path.length > 500 ||
        typeof note.content !== "string" || note.content.length > MAX_NOTE_CHARS) {
      return json({ error: "Each note needs a .md path and its text (up to 200,000 characters)." }, 400);
    }
  }

  const now = Math.floor(Date.now() / 1000);
  const statements = notes.map((note) => env.DB.prepare(
    `INSERT INTO obsidian_notes (path, content, mtime, updated_at) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT(path) DO UPDATE SET content = ?2, mtime = ?3, updated_at = ?4`
  ).bind(note.path, note.content, Math.floor(Number(note.mtime)) || Date.now(), now));
  for (const path of deleted) statements.push(env.DB.prepare("DELETE FROM obsidian_notes WHERE path = ?").bind(path));
  if (body.replace) {
    // Done in JS, not SQL, so a long list never runs into D1's limit on bound values.
    const { results } = await env.DB.prepare("SELECT path FROM obsidian_notes").all();
    const keep = new Set(Array.isArray(body.keep) ? body.keep : notes.map((note) => note.path));
    for (const { path } of results) {
      if (!keep.has(path)) statements.push(env.DB.prepare("DELETE FROM obsidian_notes WHERE path = ?").bind(path));
    }
  }
  if (statements.length) await env.DB.batch(statements);

  const { count } = await env.DB.prepare("SELECT COUNT(*) AS count FROM obsidian_notes").first();
  return json({ ok: true, stored: count });
}

// The most recently changed notes, newest first, cut to about `maxChars` in
// total: what the course section reads to follow what you are studying.
// `prefix` limits them to one folder, e.g. "MATMUL/".
export async function recentNotes(env, maxChars = 16000, prefix = "") {
  const { results } = await env.DB.prepare(
    "SELECT path, content, mtime FROM obsidian_notes WHERE path LIKE ?1 ESCAPE '\\' ORDER BY mtime DESC LIMIT 40"
  ).bind(prefix.replace(/[\\%_]/g, (c) => "\\" + c) + "%").all();
  const out = [];
  let used = 0;
  for (const note of results) {
    if (used >= maxChars) break;
    const text = note.content.slice(0, Math.max(1500, maxChars - used));
    out.push({ ...note, content: text });
    used += text.length;
  }
  return out;
}

// For the /paper page: how many notes are stored and when the last arrived.
export async function notesStatus(env) {
  return env.DB.prepare("SELECT COUNT(*) AS count, MAX(updated_at) AS last FROM obsidian_notes").first();
}

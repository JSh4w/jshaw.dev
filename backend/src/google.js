// Google: one connection, used for reading Gmail and uploading to Drive.
//
// Visit /connect/google once while signed in. Google returns a refresh token,
// kept in the oauth_tokens table under 'google'; access tokens are minted from
// it when needed. Scopes:
//   gmail.readonly  read mail (never sends, deletes or changes anything)
//   drive.file      only the files and folders this app creates itself
//   drive.readonly  read other files, e.g. the 6:30 paper's PDF (never changes them)
//
// Setup, at https://console.cloud.google.com/:
//   1. Create a project, enable the Gmail API and the Google Drive API.
//   2. OAuth consent screen: External, add yourself as a user, then press
//      "Publish app". While it says "Testing", refresh tokens expire after 7
//      days. Publishing without verification is fine for your own account;
//      Google just shows an "unverified app" warning when you connect.
//   3. Credentials -> OAuth client ID -> Web application. Authorised redirect
//      URI: the Worker's address plus /auth/google/callback.
//   4. npx wrangler secret put GOOGLE_CLIENT_ID
//      npx wrangler secret put GOOGLE_CLIENT_SECRET

const SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/drive.readonly"
].join(" ");

const TOKEN_URL = "https://oauth2.googleapis.com/token";

const redirectUri = (request) => new URL("/auth/google/callback", request.url).href;

const stateCookie = (value, maxAge) =>
  `google_state=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;

// Sends you to Google's consent screen. `prompt=consent` makes Google return a
// refresh token every time, so reconnecting always replaces a dead one.
export function connectGoogle(request, env) {
  if (!env.GOOGLE_CLIENT_ID) return new Response("GOOGLE_CLIENT_ID is not set.", { status: 500 });

  const state = [...crypto.getRandomValues(new Uint8Array(16))]
    .map((b) => b.toString(16).padStart(2, "0")).join("");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri(request),
    response_type: "code",
    scope: SCOPES,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state
  });
  return new Response(null, {
    status: 302,
    headers: { Location: url.href, "Set-Cookie": stateCookie(state, 600) }
  });
}

// Google returns here. Only reachable with a valid session (see index.js).
export async function googleCallback(request, env) {
  const params = new URL(request.url).searchParams;
  const cookieState = (request.headers.get("Cookie") || "").match(/(?:^|;\s*)google_state=([^;]*)/)?.[1];
  if (!cookieState || params.get("state") !== cookieState) {
    return new Response("Connection expired. Go back and try again.", { status: 400 });
  }
  if (params.get("error")) {
    return new Response(`Google said: ${params.get("error")}`, { status: 400 });
  }

  const tokens = await tokenRequest(env, {
    grant_type: "authorization_code",
    code: params.get("code") || "",
    redirect_uri: redirectUri(request)
  });
  if (!tokens.refresh_token) {
    return new Response("Google returned no refresh token. Try connecting again.", { status: 400 });
  }

  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare(
    `INSERT INTO oauth_tokens (provider, access_token, refresh_token, scope, expires_at, updated_at)
     VALUES ('google', ?1, ?2, ?3, ?4, ?5)
     ON CONFLICT(provider) DO UPDATE SET access_token = ?1, refresh_token = ?2, scope = ?3,
       expires_at = ?4, updated_at = ?5`
  ).bind(tokens.access_token, tokens.refresh_token, tokens.scope, now + tokens.expires_in, now).run();

  return new Response(null, {
    status: 302,
    headers: { Location: "/paper", "Set-Cookie": stateCookie("", 0) }
  });
}

async function tokenRequest(env, fields) {
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      ...fields
    })
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(`Google token request failed: ${body.error_description || body.error || response.status}`);
  }
  return body;
}

export async function googleConnected(env) {
  return Boolean(await env.DB.prepare("SELECT 1 FROM oauth_tokens WHERE provider = 'google'").first());
}

// A valid access token, refreshed if it expires within the next minute.
async function accessToken(env) {
  const row = await env.DB.prepare("SELECT * FROM oauth_tokens WHERE provider = 'google'").first();
  if (!row) throw new Error("Google is not connected. Open /connect/google.");

  const now = Math.floor(Date.now() / 1000);
  if (row.access_token && row.expires_at > now + 60) return row.access_token;

  const tokens = await tokenRequest(env, { grant_type: "refresh_token", refresh_token: row.refresh_token });
  await env.DB.prepare(
    "UPDATE oauth_tokens SET access_token = ?1, expires_at = ?2, updated_at = ?3 WHERE provider = 'google'"
  ).bind(tokens.access_token, now + tokens.expires_in, now).run();
  return tokens.access_token;
}

async function google(env, url, init = {}) {
  const response = await fetch(url, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${await accessToken(env)}` }
  });
  if (!response.ok) {
    throw new Error(`Google request failed: ${response.status} ${await response.text()}`);
  }
  return response.json();
}

// Inbox mail from the last day: sender, subject and Gmail's snippet (about the
// first 200 characters). Promotions and social tabs are skipped.
export async function recentEmails(env, limit = 40) {
  const list = await google(env, "https://gmail.googleapis.com/gmail/v1/users/me/messages?" +
    new URLSearchParams({ q: "in:inbox newer_than:1d -category:promotions -category:social", maxResults: String(limit) }));

  return Promise.all((list.messages || []).map(async ({ id }) => {
    const message = await google(env, `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?` +
      "format=metadata&metadataHeaders=From&metadataHeaders=Subject");
    const header = (name) => message.payload?.headers?.find((h) => h.name === name)?.value || "";
    return {
      from: header("From"),
      subject: header("Subject"),
      snippet: decodeEntities(message.snippet || ""),
      unread: (message.labelIds || []).includes("UNREAD")
    };
  }));
}

// Whole messages matching a Gmail search, e.g. newsletters. Returns each one's
// subject and its HTML body (or plain text when there is no HTML part).
export async function fullEmails(env, query, limit = 5) {
  const list = await google(env, "https://gmail.googleapis.com/gmail/v1/users/me/messages?" +
    new URLSearchParams({ q: query, maxResults: String(limit) }));

  return Promise.all((list.messages || []).map(async ({ id }) => {
    const message = await google(env, `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`);
    const parts = flattenParts(message.payload);
    const pick = (type) => parts.find((p) => p.mimeType === type && p.body?.data);
    const part = pick("text/html") || pick("text/plain");
    return {
      subject: message.payload?.headers?.find((h) => h.name === "Subject")?.value || "",
      html: part ? decodeBase64Url(part.body.data) : "",
      isHtml: part?.mimeType === "text/html"
    };
  }));
}

const flattenParts = (part) => part ? [part, ...(part.parts || []).flatMap(flattenParts)] : [];

function decodeBase64Url(data) {
  const binary = atob(data.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

const decodeEntities = (text) => text
  .replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

// The newest Drive file with exactly this name, or null. Needs drive.readonly
// for files made by other apps; read-only, so nothing in Drive is changed.
export async function findDriveFile(env, name) {
  const q = `name = '${name.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}' and trashed = false`;
  const found = await google(env, "https://www.googleapis.com/drive/v3/files?" + new URLSearchParams({
    q, fields: "files(id,size,webViewLink,mimeType)", orderBy: "modifiedTime desc", pageSize: "1", spaces: "drive"
  }));
  return found.files?.[0] || null;
}

// A Drive file's bytes.
export async function downloadDriveFile(env, id) {
  const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`, {
    headers: { Authorization: `Bearer ${await accessToken(env)}` }
  });
  if (!response.ok) throw new Error(`Google request failed: ${response.status} ${await response.text()}`);
  return new Uint8Array(await response.arrayBuffer());
}

// Uploads a PDF into the named Drive folder, creating the folder the first
// time. With the drive.file scope the app can only see folders it made, so
// this finds its own folder and never touches anything else in your Drive.
export async function uploadPdf(env, folderName, fileName, pdf) {
  const folderId = await findOrCreateFolder(env, folderName);

  const boundary = "paper" + crypto.randomUUID();
  const metadata = JSON.stringify({ name: fileName, parents: [folderId], mimeType: "application/pdf" });
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
    `--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`,
    pdf,
    `\r\n--${boundary}--`
  ]);

  const file = await google(env, "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id", {
    method: "POST",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body
  });
  return file.id;
}

async function findOrCreateFolder(env, name) {
  const q = `name = '${name.replace(/'/g, "\\'")}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
  const found = await google(env, "https://www.googleapis.com/drive/v3/files?" +
    new URLSearchParams({ q, fields: "files(id)", spaces: "drive" }));
  if (found.files?.length) return found.files[0].id;

  const folder = await google(env, "https://www.googleapis.com/drive/v3/files?fields=id", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, mimeType: "application/vnd.google-apps.folder" })
  });
  return folder.id;
}

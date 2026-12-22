import { getUser, login, callback, logout } from "./auth.js";
import { page, deniedPage, escapeHtml, projectsPage, hostingPage, hostingSection, azurePage, azureSection, paperPage, todoPage, todoSection, ganttSection, noteSection, calendarPage } from "./pages.js";
import { listSites } from "./netlify.js";
import { listServices } from "./render.js";
import { listProjects } from "./vercel.js";
import { listCloudflare } from "./cloudflare.js";
import { listSupabase } from "./supabase.js";
import { listAzure, listAzureProjects } from "./azure.js";
import { receiveNotes, notesStatus } from "./notes.js";
import { connectGoogle, googleCallback, googleConnected, uploadPdf } from "./google.js";
import { runPaper, londonHour, printPdf, linkTestHtml, PAPER_NAME } from "./paper.js";
import { listTasks, addTask, completeTask } from "./todoist.js";
import { readNotes } from "./obsidian.js";
import { getGantt, saveGantt, MAX_LENGTH } from "./gantt.js";

// Hosting providers, keyed as in pages.js. Each loads from /hosting/<key>.
const HOSTING = {
  netlify: listSites,
  render: listServices,
  vercel: listProjects,
  cloudflare: listCloudflare,
  supabase: listSupabase,
  azure: listAzure
};

const html = (body) => new Response(body, { headers: { "Content-Type": "text/html; charset=utf-8" } });

// "Add to Home screen" on the tablet makes an icon that opens today's paper
// full screen, with no browser bars.
const PAPER_MANIFEST = {
  name: "The Daily Shaw",
  short_name: "Daily Shaw",
  start_url: "/paper/latest",
  scope: "/paper/",
  display: "fullscreen",
  background_color: "#ffffff",
  theme_color: "#000000",
  icons: [{ src: "/paper/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }]
};
const PAPER_ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#000"/>` +
  `<text x="256" y="350" font-family="Georgia, 'Times New Roman', serif" font-size="300" font-weight="700" fill="#fff" text-anchor="middle">DS</text></svg>`;

// What an issue page gets when read on screen rather than printed: the
// home-screen manifest, a full-screen button (hidden in print, once full
// screen, and when opened from the home-screen icon, which is full screen
// already), and scaling: the page is laid out at the PDF's page width
// (PAPER_WIDTH, with the PDF's margins) and zoomed to the screen's width, so
// on the tablet it looks like the PDF filling the screen, not a phone column.
// Links to websites open in a new tab.
// Added as the page is served, so older issues get it too and the stored
// page, which is also what the PDF is printed from, stays as it is.
function forScreen(page, env) {
  const width = env.PAPER_WIDTH || "125mm";
  const head = `<link rel="manifest" href="/paper/manifest.webmanifest" crossorigin="use-credentials">
<meta name="theme-color" content="#000000">
<style>
  #fullscreen { position: fixed; top: 8px; right: 8px; z-index: 10; font: 600 15px/1 Georgia, serif;
                padding: 9px 12px; background: #fff; color: #000; border: 2px solid #000; border-radius: 4px; }
  @media print { #fullscreen { display: none; } }
  @media (display-mode: fullscreen) { #fullscreen { display: none; } }
  @media screen {
    html, body { margin: 0; padding: 0; max-width: none; overflow-x: hidden; }
    #page { width: ${width}; padding: 6mm 6mm 7mm; }
  }
</style>`;
  const button = `<button id="fullscreen" type="button" hidden>Full screen</button>
<script>
  (() => {
    const button = document.getElementById("fullscreen");
    const root = document.documentElement;
    if (!root.requestFullscreen) return;
    const update = () => { button.hidden = !!document.fullscreenElement; };
    button.addEventListener("click", () => root.requestFullscreen({ navigationUI: "hide" }).catch(() => {}));
    document.addEventListener("fullscreenchange", update);
    update();
  })();
  // Zoom the page so its width is the screen's width, now and whenever the
  // screen changes (rotation, entering or leaving full screen).
  (() => {
    const page = document.getElementById("page");
    const fit = () => {
      page.style.zoom = 1;
      page.style.zoom = document.documentElement.clientWidth / page.offsetWidth;
    };
    addEventListener("resize", fit);
    document.addEventListener("fullscreenchange", () => setTimeout(fit, 50));
    document.fonts?.ready.then(fit);
    fit();
  })();
</script>`;
  // Links to websites open in a new tab, so the paper stays where you were;
  // links within the issue (contents, "Read here", back to the story) do not.
  return page.replace(/<a href="(https?:\/\/[^"]+)"/g, `<a href="$1" target="_blank" rel="noopener"`)
    .replace("</head>", `${head}\n</head>`)
    .replace(/<body([^>]*)>/, `<body$1><div id="page">`)
    .replace("</body>", `</div>\n${button}\n</body>`);
}
const seeOther = (location) => new Response(null, { status: 303, headers: { Location: location } });

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname.replace(/\/+$/, "") || "/";

    // The login routes are the only ones open to anyone.
    if (path === "/login") return login(request, env);
    if (path === "/auth/github/callback") return callback(request, env);
    if (path === "/logout") return logout(env);
    // The Obsidian plugin signs in with its own token (see notes.js).
    if (path === "/api/obsidian/notes") return receiveNotes(request, env);

    // Everything else needs the owner's GitHub account to be signed in.
    if (!(await getUser(request, env))) {
      return Response.redirect(new URL("/login", request.url).href, 302);
    }

    if (request.method === "POST" && path.startsWith("/todo/")) return todoPost(request, env, path);

    const provider = path.match(/^\/hosting\/([a-z]+)$/)?.[1];
    if (provider && Object.hasOwn(HOSTING, provider)) {
      return hostingSection(provider, HOSTING[provider](env));
    }

    if (path.startsWith("/paper")) return paperRoutes(request, env, path);

    switch (path) {
      case "/":
      case "/projects":
        return projectsPage();

      case "/hosting":
        return hostingPage();

      case "/azure":
        return azurePage();

      case "/azure/projects":
        return azureSection(listAzureProjects(env));

      case "/connect/google":
        return connectGoogle(request, env);

      case "/auth/google/callback":
        return googleCallback(request, env);

      case "/todo":
        return todoPage();

      case "/todo/tasks":
        return todoSection(listTasks(env));

      case "/todo/gantt":
        return ganttSection(getGantt(env));

      case "/todo/notes":
        return noteSection(readNotes(env));

      case "/calendar":
        return calendarPage();

      default:
        return page("Not found", null, "<h1>Not found</h1>", 404);
    }
  },

  // Cron runs at 06:00 and 07:00 UTC (see wrangler.toml); only the one that
  // lands on 07:xx in London does anything, so it is 07:00 in GMT and BST.
  async scheduled(controller, env, ctx) {
    if (londonHour(new Date(controller.scheduledTime)) !== 7) return;
    ctx.waitUntil(runPaper(env));
  }
};

// Forms post here. The session cookie is SameSite=Lax, so another site cannot
// submit these forms as you.
async function paperRoutes(request, env, path) {
  const post = request.method === "POST";

  if (path === "/paper" && !post) {
    const [{ results: sections }, { results: issues }, google, notes] = await Promise.all([
      env.DB.prepare("SELECT * FROM paper_sections ORDER BY position, id").all(),
      env.DB.prepare(`SELECT date, status, drive_id, error, cost_usd, html IS NOT NULL AS has_html
        FROM paper_issues ORDER BY date DESC LIMIT 30`).all(),
      googleConnected(env),
      notesStatus(env).catch(() => null)
    ]);
    const message = new URL(request.url).searchParams.get("message");
    return paperPage({ sections, issues, google, notes, message, budget: env.PAPER_DAILY_BUDGET_USD || "1" });
  }

  if (path === "/paper/run" && post) {
    try {
      const result = await runPaper(env, { force: true });
      return seeOther("/paper?message=" + encodeURIComponent(
        `Today's issue is built ($${result.cost.toFixed(3)} today)${result.driveId ? " and in Drive" : ""}.`));
    } catch (error) {
      return seeOther("/paper?message=" + encodeURIComponent("Run failed: " + error.message));
    }
  }

  const sectionId = path.match(/^\/paper\/sections\/(\d+|new)$/)?.[1];
  if (sectionId && post) {
    const form = await request.formData();
    if (form.get("delete")) {
      await env.DB.prepare("DELETE FROM paper_sections WHERE id = ?").bind(sectionId).run();
      return seeOther("/paper");
    }

    const kind = ["email", "tldr", "companion", "course", "newsletter", "project", "reading", "deepdive"].includes(form.get("kind")) ? form.get("kind") : "web";
    const fields = [
      Number(form.get("position")) || 0,
      kind,
      String(form.get("title") || "").trim().slice(0, 80) || "Untitled",
      String(form.get("prompt") || "").trim().slice(0, 2000),
      Math.min(Math.max(Number(form.get("words")) || 150, 20), 4000),
      Math.min(Math.max(Number(form.get("items")) || 4, 1), 10),
      String(form.get("query") || "").trim().slice(0, 300),
      String(form.get("days") || "").trim().slice(0, 40)
    ];
    if (sectionId === "new") {
      await env.DB.prepare("INSERT INTO paper_sections (position, kind, title, prompt, words, items, query, days) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(...fields).run();
    } else {
      await env.DB.prepare("UPDATE paper_sections SET position = ?, kind = ?, title = ?, prompt = ?, words = ?, items = ?, query = ?, days = ? WHERE id = ?")
        .bind(...fields, sectionId).run();
    }
    return seeOther("/paper");
  }

  // The issue as a web page, for reading in the tablet's browser, where links
  // to websites work. /paper/latest is always the newest issue, so one
  // bookmark (or home-screen icon) always opens today's paper.
  const date = path === "/paper/latest" ? "latest" : path.match(/^\/paper\/issues\/(\d{4}-\d{2}-\d{2})$/)?.[1];
  if (date) {
    const issue = date === "latest"
      ? await env.DB.prepare("SELECT html FROM paper_issues WHERE html IS NOT NULL ORDER BY date DESC LIMIT 1").first()
      : await env.DB.prepare("SELECT html FROM paper_issues WHERE date = ?").bind(date).first();
    if (issue?.html) return html(forScreen(issue.html, env));
  }
  if (path === "/paper/manifest.webmanifest") {
    return new Response(JSON.stringify(PAPER_MANIFEST), { headers: { "Content-Type": "application/manifest+json" } });
  }
  if (path === "/paper/icon.svg") {
    return new Response(PAPER_ICON, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400" } });
  }

  // A two-page PDF with one link inside the document and one to a website, to
  // check on the tablet that both kinds work (in the Learning section too:
  // it is also put in the paper's Drive folder, as "<paper> link test.pdf").
  if (path === "/paper/linktest.pdf") {
    const pdf = await printPdf(env, linkTestHtml(env));
    let note = "";
    if (env.PAPER_DRIVE_FOLDER && await googleConnected(env)) {
      try {
        await uploadPdf(env, env.PAPER_DRIVE_FOLDER, `${PAPER_NAME} link test.pdf`, pdf);
      } catch (error) {
        note = error.message;
      }
    }
    return new Response(pdf, { headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${PAPER_NAME} link test.pdf"`,
      ...(note ? { "X-Drive-Upload-Error": note.slice(0, 200) } : {})
    } });
  }

  // The PDF, printed when asked for. /paper/latest.pdf is the newest issue, so
  // one bookmark in the tablet's browser always opens today's paper.
  const pdfDate = path === "/paper/latest.pdf" ? "latest" : path.match(/^\/paper\/issues\/(\d{4}-\d{2}-\d{2})\.pdf$/)?.[1];
  if (pdfDate) {
    const issue = pdfDate === "latest"
      ? await env.DB.prepare("SELECT date, html FROM paper_issues WHERE html IS NOT NULL ORDER BY date DESC LIMIT 1").first()
      : await env.DB.prepare("SELECT date, html FROM paper_issues WHERE date = ?").bind(pdfDate).first();
    if (issue?.html) {
      return new Response(await printPdf(env, issue.html), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="${PAPER_NAME} ${issue.date}.pdf"`,
          "Cache-Control": "private, max-age=300"
        }
      });
    }
  }

  return page("Not found", null, "<h1>Not found</h1>", 404);
}

// The To-do forms. The session cookie is SameSite=Lax, which already keeps it
// off cross-site POSTs; checking Origin as well means a forged form is refused
// even if that ever changes.
async function todoPost(request, env, path) {
  if (request.headers.get("Origin") !== new URL(request.url).origin) return deniedPage();

  const id = path.match(/^\/todo\/([^/]+)\/complete$/)?.[1];
  try {
    if (path === "/todo/add") {
      const text = String((await request.formData()).get("content") || "").trim();
      if (text) await addTask(env, text);
    } else if (path === "/todo/gantt") {
      const source = String((await request.formData()).get("source") || "").trim();
      if (source.length > MAX_LENGTH) return page("Bad request", "/todo", "<h1>Chart too long</h1>", 400);
      if (source) await saveGantt(env, source);
    } else if (id) {
      // Ids go into the Todoist URL path, so only plain ids are let through.
      if (!/^[0-9A-Za-z]{1,40}$/.test(id)) return page("Bad request", "/todo", "<h1>Bad task id</h1>", 400);
      await completeTask(env, id);
    } else {
      return page("Not found", null, "<h1>Not found</h1>", 404);
    }
  } catch (error) {
    return page("To-do", "/todo", `<h1>To-do</h1><p class="muted">${escapeHtml(error.message)}</p>
      <p><a href="/todo">Back</a></p>`, 502);
  }
  return Response.redirect(new URL("/todo", request.url).href, 303);
}

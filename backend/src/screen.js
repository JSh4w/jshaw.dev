// An issue as read in a browser. The stored page is what the PDF is printed
// from; this adds to it as it is served, so older issues get it too:
//
// - Pages. The issue is cut into the PDF's pages (PAPER_WIDTH x PAPER_HEIGHT,
//   with its margins), shown one at a time, whole, as large as the screen
//   allows. Each page is a CSS column, so Chrome breaks it by the same rules
//   it uses to print. It is scaled with a transform, which does not lay the
//   text out again, so the page breaks are the same on every screen.
// - A bar under the page: Previous, Next, and Full screen (left out once full
//   screen, as when opened from the home-screen icon). The arrow keys, Page
//   Up/Down, Space, Home and End turn pages too. No animation, for e-ink.
// - The home-screen manifest, and links to websites opening in a new tab.
export function forScreen(page, env) {
  const width = env.PAPER_WIDTH || "125mm";
  const height = env.PAPER_HEIGHT || "167mm";
  const head = `<link rel="manifest" href="/paper/manifest.webmanifest" crossorigin="use-credentials">
<meta name="theme-color" content="#000000">
<style>
  @media print { #bar { display: none; } }
  @media screen {
    html, body { height: 100%; margin: 0; padding: 0; max-width: none; overflow: hidden; }
    html { background: #ddd; }
    #sheet { position: absolute; left: 0; top: 0; width: ${width}; height: ${height};
             background: #fff; transform-origin: 0 0; }
    /* The margins are those of @page in paper.js; the gap between columns is
       the two side margins, so columns are exactly one page width apart.
       The extra 1px is Chrome's: printing rounds the paper size up. */
    #page { position: absolute; left: 6mm; top: 6mm; overflow: hidden;
            width: calc(${width} - 12mm); height: calc(${height} - 13mm + 1px);
            columns: auto 1; column-gap: 12mm; column-fill: auto; }
    .articles, .deepdive { break-before: column; }
    #bar { position: fixed; left: 0; right: 0; bottom: 0; height: 44px; box-sizing: border-box;
           display: flex; justify-content: center; align-items: stretch;
           background: #fff; border-top: 1px solid #000; font: 600 15px/1 Georgia, serif; }
    #bar button { font: inherit; padding: 0 18px; background: #fff; color: #000; border: 0; cursor: pointer; }
    #bar button:disabled { color: #999; cursor: default; }
    #bar button:focus-visible { outline: 2px solid #000; outline-offset: -4px; }
    #bar [hidden] { display: none; }
    #count { min-width: 72px; align-self: center; text-align: center; font-variant-numeric: lining-nums tabular-nums; }
  }
  @media (display-mode: fullscreen) { #bar #fullscreen { display: none; } }
</style>`;
  const bar = `<div id="bar">
<button id="previous" type="button">← Previous</button>
<span id="count" aria-live="polite"></span>
<button id="next" type="button">Next →</button>
<button id="fullscreen" type="button" hidden>Full screen</button>
</div>
<script>
  (() => {
    const get = (id) => document.getElementById(id);
    const root = document.documentElement;
    const sheet = get("sheet"), page = get("page"), bar = get("bar");
    let current = 0;
    let target = null; // the story last jumped to, followed while pictures load

    // One page width, and the number of pages, before scaling. Not from
    // clientWidth or offsetWidth: they are whole pixels, and the error grows
    // with every page.
    const inner = () => parseFloat(getComputedStyle(page).width);
    const pitch = () => inner() + parseFloat(getComputedStyle(page).columnGap);
    const total = () => Math.max(1, Math.round((page.scrollWidth - page.clientWidth) / pitch()) + 1);
    const pageOf = (element) => {
      const frame = page.getBoundingClientRect();
      const scale = frame.width / inner();
      const left = (element.getClientRects()[0] || element.getBoundingClientRect()).left;
      return Math.floor(((left - frame.left) / scale + page.scrollLeft + 1) / pitch());
    };

    const show = (n) => {
      const last = total() - 1;
      current = Math.min(Math.max(n, 0), last);
      page.scrollLeft = current * pitch();
      page.scrollTop = 0;
      get("count").textContent = (current + 1) + " / " + (last + 1);
      get("previous").disabled = current === 0;
      get("next").disabled = current === last;
      history.replaceState({ page: current }, "");
    };
    const turn = (n) => { target = null; show(n); };
    const jump = (element) => { target = element; show(pageOf(element)); };
    const refresh = () => target ? jump(target) : show(current);

    const fit = () => {
      const w = root.clientWidth, h = root.clientHeight - bar.offsetHeight;
      const scale = Math.min(w / sheet.offsetWidth, h / sheet.offsetHeight);
      sheet.style.transform = "translate(" + (w - sheet.offsetWidth * scale) / 2 + "px," +
        (h - sheet.offsetHeight * scale) / 2 + "px) scale(" + scale + ")";
    };

    get("previous").addEventListener("click", () => turn(current - 1));
    get("next").addEventListener("click", () => turn(current + 1));
    addEventListener("keydown", (event) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      const key = event.key;
      if (key === " " && event.target.closest("button, a")) return;
      if (key === "ArrowRight" || key === "PageDown" || (key === " " && !event.shiftKey)) turn(current + 1);
      else if (key === "ArrowLeft" || key === "PageUp" || key === " ") turn(current - 1);
      else if (key === "Home") turn(0);
      else if (key === "End") turn(total() - 1);
      else return;
      event.preventDefault();
    });

    // Links within the issue turn to the right page; Back returns.
    page.addEventListener("click", (event) => {
      const link = event.target.closest('a[href^="#"]');
      const to = link && get(link.getAttribute("href").slice(1));
      if (!to || event.ctrlKey || event.metaKey || event.shiftKey) return;
      event.preventDefault();
      history.pushState(null, "", link.getAttribute("href"));
      jump(to);
    });
    const open = () => {
      const to = get(location.hash.slice(1));
      if (history.state) turn(history.state.page);
      else if (to) jump(to);
      else turn(0);
    };
    addEventListener("popstate", open);

    // Tabbing to a link, or finding text, on another page turns to that page.
    page.addEventListener("focusin", (event) => {
      if (event.target.matches(":focus-visible") && pageOf(event.target) !== current) turn(pageOf(event.target));
    });
    page.addEventListener("scroll", () => {
      const n = Math.round(page.scrollLeft / pitch());
      if (n !== current) turn(n);
      else if (Math.abs(page.scrollLeft - n * pitch()) > 1 || page.scrollTop) show(n);
    });

    // Pictures and fonts change where the pages break as they arrive.
    for (const type of ["load", "error"]) {
      page.addEventListener(type, () => requestAnimationFrame(refresh), true);
    }
    document.fonts?.ready.then(refresh);
    addEventListener("resize", fit);

    if (root.requestFullscreen) {
      const button = get("fullscreen");
      const update = () => { button.hidden = !!document.fullscreenElement; };
      button.addEventListener("click", () => root.requestFullscreen({ navigationUI: "hide" }).catch(() => {}));
      document.addEventListener("fullscreenchange", update);
      update();
    }
    fit();
    open();
  })();
</script>`;
  // Links to websites open in a new tab, so the paper stays where you were;
  // links within the issue (contents, "Read here", back to the story) do not.
  return page.replace(/<a href="(https?:\/\/[^"]+)"/g, `<a href="$1" target="_blank" rel="noopener"`)
    .replace("</head>", () => `${head}\n</head>`)
    .replace(/<body([^>]*)>/, `<body$1><div id="sheet"><div id="page">`)
    .replace("</body>", () => `</div></div>\n${bar}\n</body>`);
}

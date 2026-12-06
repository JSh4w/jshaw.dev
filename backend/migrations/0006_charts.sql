-- Charts edited on the site, one row per chart (e.g. 'gantt'), each held as
-- Mermaid source and drawn in the browser.
CREATE TABLE IF NOT EXISTS charts (
  name        TEXT PRIMARY KEY,
  source      TEXT NOT NULL,
  updated_at  INTEGER NOT NULL
);

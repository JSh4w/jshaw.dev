-- Notes sent from the Obsidian vault by the "jshaw.dev paper" plugin
-- (obsidian-plugin/ at the top of this repo), and the 'course' section kind
-- that reads them. The GPU course becomes a course section.

CREATE TABLE IF NOT EXISTS obsidian_notes (
  path       TEXT PRIMARY KEY,           -- path inside the vault, e.g. Learning/GPU/SIMT.md
  content    TEXT    NOT NULL,           -- the note's Markdown
  mtime      INTEGER NOT NULL,           -- when it was last changed in Obsidian (ms since 1970)
  updated_at INTEGER NOT NULL            -- when it arrived here (seconds since 1970)
);

-- SQLite cannot change a CHECK constraint in place, so the sections table is
-- rebuilt and its rows copied across (as in 0003 and 0007).
CREATE TABLE paper_sections_new (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  position  INTEGER NOT NULL DEFAULT 0,
  kind      TEXT    NOT NULL CHECK (kind IN ('web', 'email', 'tldr', 'companion', 'course')),
  title     TEXT    NOT NULL,
  prompt    TEXT    NOT NULL,
  words     INTEGER NOT NULL DEFAULT 200,
  items     INTEGER NOT NULL DEFAULT 4
);
INSERT INTO paper_sections_new (id, position, kind, title, prompt, words, items)
  SELECT id, position, kind, title, prompt, words, items FROM paper_sections;
DROP TABLE paper_sections;
ALTER TABLE paper_sections_new RENAME TO paper_sections;

UPDATE paper_sections SET kind = 'course' WHERE title = 'GPU modelling and verification';

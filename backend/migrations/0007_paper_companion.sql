-- Adds the 'companion' section kind: reads today's PDF of the 6:30 "Daily
-- Jonty" from Google Drive and prints only what this paper missed.
--
-- SQLite cannot change a CHECK constraint in place, so the sections table is
-- rebuilt and its rows copied across (as in 0003).

CREATE TABLE paper_sections_new (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  position  INTEGER NOT NULL DEFAULT 0,
  kind      TEXT    NOT NULL CHECK (kind IN ('web', 'email', 'tldr', 'companion')),
  title     TEXT    NOT NULL,
  prompt    TEXT    NOT NULL,
  words     INTEGER NOT NULL DEFAULT 200,
  items     INTEGER NOT NULL DEFAULT 4
);
INSERT INTO paper_sections_new (id, position, kind, title, prompt, words, items)
  SELECT id, position, kind, title, prompt, words, items FROM paper_sections;
DROP TABLE paper_sections;
ALTER TABLE paper_sections_new RENAME TO paper_sections;

-- The section itself, after everything else.
INSERT INTO paper_sections (position, kind, title, prompt, words, items)
SELECT (SELECT COALESCE(MAX(position), 0) + 1 FROM paper_sections), 'companion', 'Also in The Daily Jonty',
  'Anything very useful in it that my paper missed: an inbox item that needs me, a deadline, ' ||
  'or a major story, above all on hardware, chips and AI infrastructure. Skip minor news.',
  150, 3
WHERE NOT EXISTS (SELECT 1 FROM paper_sections WHERE kind = 'companion');

-- Adds the 'newsletter' section kind (emails that are the articles themselves,
-- printed in full) and a per-section Gmail search, which TLDR-style digest
-- sections use too. Then adds SemiAnalysis (a newsletter section) and
-- AlphaSignal (a digest, like TLDR) after the TLDR section.
--
-- SQLite cannot change a CHECK constraint in place, so the sections table is
-- rebuilt and its rows copied across (as in 0003, 0007 and 0009).

CREATE TABLE paper_sections_new (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  position  INTEGER NOT NULL DEFAULT 0,
  kind      TEXT    NOT NULL CHECK (kind IN ('web', 'email', 'tldr', 'companion', 'course', 'newsletter')),
  title     TEXT    NOT NULL,
  prompt    TEXT    NOT NULL,
  words     INTEGER NOT NULL DEFAULT 200,
  items     INTEGER NOT NULL DEFAULT 4,
  query     TEXT    NOT NULL DEFAULT ''   -- Gmail search, for newsletter sections
);
INSERT INTO paper_sections_new (id, position, kind, title, prompt, words, items)
  SELECT id, position, kind, title, prompt, words, items FROM paper_sections;
DROP TABLE paper_sections;
ALTER TABLE paper_sections_new RENAME TO paper_sections;

INSERT INTO paper_sections (position, kind, title, prompt, words, items, query)
SELECT (SELECT COALESCE(MIN(position), 0) FROM paper_sections WHERE kind = 'tldr'), 'newsletter', 'SemiAnalysis',
  'For each post: the main argument and the key numbers, and what it means for GPUs, chips and AI infrastructure.',
  150, 2, 'from:semianalysis newer_than:3d'
WHERE NOT EXISTS (SELECT 1 FROM paper_sections WHERE kind = 'newsletter');

UPDATE paper_sections SET query = 'from:tldrnewsletter.com newer_than:3d' WHERE kind = 'tldr' AND query = '';

INSERT INTO paper_sections (position, kind, title, prompt, words, items, query)
SELECT (SELECT COALESCE(MIN(position), 0) FROM paper_sections WHERE kind = 'tldr'), 'tldr', 'From AlphaSignal',
  'Pick what matters most to me: AI hardware and infrastructure (GPUs, accelerators, inference serving, ' ||
  'kernels, compilers), then the most significant model releases and research. Skip sponsors, job ads and tool listicles.',
  120, 3, 'from:alphasignal newer_than:3d'
WHERE NOT EXISTS (SELECT 1 FROM paper_sections WHERE query LIKE '%alphasignal%');

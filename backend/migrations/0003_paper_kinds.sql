-- Adds the 'tldr' section kind and a per-section item count, and keeps each
-- issue's content so later issues can avoid repeating it.
--
-- SQLite cannot change a CHECK constraint in place, so the sections table is
-- rebuilt and its rows copied across.

CREATE TABLE paper_sections_new (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  position  INTEGER NOT NULL DEFAULT 0,
  kind      TEXT    NOT NULL CHECK (kind IN ('web', 'email', 'tldr')),
  title     TEXT    NOT NULL,
  prompt    TEXT    NOT NULL,
  words     INTEGER NOT NULL DEFAULT 200,
  items     INTEGER NOT NULL DEFAULT 4
);
INSERT INTO paper_sections_new (id, position, kind, title, prompt, words)
  SELECT id, position, kind, title, prompt, words FROM paper_sections;
DROP TABLE paper_sections;
ALTER TABLE paper_sections_new RENAME TO paper_sections;

-- The filled sections as JSON: [{ id, title, items: [{ headline, url }] }].
ALTER TABLE paper_issues ADD COLUMN content TEXT;

-- The new sections, added once (skipped if a 'tldr' section already exists).
INSERT INTO paper_sections (position, kind, title, prompt, words, items)
SELECT * FROM (
  SELECT 2, 'tldr', 'From TLDR',
    'Pick what matters most to me: hardware, above all UK hardware and semiconductors / chips ' ||
    '(fabs, design, EDA, Arm, RISC-V, GPUs and accelerators, supply chain, policy). After that, ' ||
    'major general tech news. Skip sponsors, job ads, funding-round fluff and listicles.',
    120, 4
  UNION ALL SELECT 5, 'web', 'Companies I follow',
    'News from the last two days about these companies: Arm, Graphcore, Imagination Technologies, ' ||
    'Nvidia, AMD, Intel, TSMC. (Edit this list.) One item per company that has real news; skip the rest. ' ||
    'Then, as a final item headed "Worth following", recommend one or two websites, blogs or newsletters ' ||
    'about chips and hardware that I would like and do not already follow, with their URL.',
    250, 6
  UNION ALL SELECT 6, 'web', 'C++ and performance modelling',
    'A daily course in C++ towards performance modelling: memory hierarchy and caches, roofline ' ||
    'models, vectorisation, branch prediction, benchmarking and profiling, analytical and ' ||
    'simulation-based models of CPUs and accelerators. Continue from the earlier lessons below, one ' ||
    'step further each day. First item: today''s lesson, a short explanation with a small code idea ' ||
    'described in words. Second item: one piece of reading for this morning (a real article, paper, ' ||
    'chapter or talk found by search) that fits the lesson, with its URL.',
    300, 2
)
WHERE NOT EXISTS (SELECT 1 FROM paper_sections WHERE kind = 'tldr');

-- The morning paper: its sections (the template) and each day's issue.

-- One row per section, printed in `position` order.
--   kind:   'web'   Haiku searches the web using `prompt`
--           'email' Haiku summarises the last day of Gmail using `prompt`
--   words:  rough length cap for the section
CREATE TABLE IF NOT EXISTS paper_sections (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  position  INTEGER NOT NULL DEFAULT 0,
  kind      TEXT    NOT NULL CHECK (kind IN ('web', 'email')),
  title     TEXT    NOT NULL,
  prompt    TEXT    NOT NULL,
  words     INTEGER NOT NULL DEFAULT 200
);

-- One row per day (London date). `html` is the rendered page, kept so past
-- issues can be read in the app; the PDF itself lives in Google Drive.
CREATE TABLE IF NOT EXISTS paper_issues (
  date        TEXT PRIMARY KEY,
  status      TEXT NOT NULL,          -- 'running', 'done' or 'failed'
  html        TEXT,
  drive_id    TEXT,
  error       TEXT,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

-- A starting template, only added when there are no sections yet.
INSERT INTO paper_sections (position, kind, title, prompt, words)
SELECT * FROM (
  SELECT 1, 'web', 'Headlines',
    'The most important UK and world news stories from the last 24 hours. One short paragraph each.', 250
  UNION ALL SELECT 2, 'email', 'Inbox',
    'Emails that need a reply or action from me today, then anything else worth knowing. Skip newsletters, receipts and marketing.', 200
  UNION ALL SELECT 3, 'web', 'Weather',
    'Today''s weather forecast for London: temperature range, rain chance, and anything notable.', 60
  UNION ALL SELECT 4, 'web', 'Tech',
    'Notable software engineering, AI and developer-tools news from the last 24 hours.', 200
)
WHERE NOT EXISTS (SELECT 1 FROM paper_sections);

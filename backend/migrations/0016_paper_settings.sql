-- Settings of the paper changed on its page, one row each: 'font_size', the
-- body text size in pt. Without a row, wrangler.toml's value is used.
CREATE TABLE IF NOT EXISTS paper_settings (
  name   TEXT PRIMARY KEY,
  value  TEXT NOT NULL
);

-- What each day's issue cost in Claude API usage (tokens and web searches),
-- in US dollars, summed over every run that day. Checked against
-- PAPER_DAILY_BUDGET_USD before each call.
ALTER TABLE paper_issues ADD COLUMN cost_usd REAL NOT NULL DEFAULT 0;

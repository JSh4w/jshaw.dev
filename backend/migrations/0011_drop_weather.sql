-- Drops the Weather section: forecasts from web search came back muddled and
-- were not worth the space. Add it back on /paper if it is ever wanted.
DELETE FROM paper_sections WHERE kind = 'web' AND title = 'Weather';

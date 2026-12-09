-- Companies I follow: only what is new since the last issue. The 14-day window
-- let a story already printed (Baseten's Series G) come back in a new framing.
UPDATE paper_sections
SET items = 5,
    prompt =
  'News from the last 3 days only (so a Monday issue covers the weekend), from the official blogs and news ' ||
  'pages of these companies, then news coverage:' || char(10) ||
  '- Tendrils Compute (Cambridge, UK chip startup building a massively parallel CPU on interaction nets; makes the Vine language)' || char(10) ||
  '- Baseten (AI model inference platform, baseten.co)' || char(10) ||
  '- Modal (serverless GPU cloud, modal.com)' || char(10) ||
  '- Fractile (London AI inference chip startup, fractile.ai)' || char(10) ||
  'One item per company with something genuinely new (a launch, funding, a hire, a paper, an engineering ' ||
  'write-up): the post''s title, its date and what it says. Never repeat or reframe a story from a recent issue, ' ||
  'even from a new angle, and leave out any company with nothing new; returning only the final item is fine. ' ||
  'When a new item is funding, a new office or roles in modelling, verification, architecture or inference ' ||
  'infrastructure, start its headline with "Opportunity:" and give the careers page. ' ||
  'Then, as a final item headed "Worth following", recommend one website, blog or newsletter about chips, ' ||
  'hardware or AI infrastructure that I would like and have not been recommended before, with its URL.'
WHERE title = 'Companies I follow';

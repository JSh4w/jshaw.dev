-- Sets the companies followed by the "Companies I follow" section. Edit the
-- list later on /paper; this only replaces the placeholder list from 0003.
UPDATE paper_sections
SET items = 4,
    prompt =
  'News from the last two days about these companies:' || char(10) ||
  '- Tendrils Compute (Cambridge, UK chip startup building a massively parallel CPU on interaction nets; makes the Vine language)' || char(10) ||
  '- Baseten (AI model inference platform)' || char(10) ||
  '- Modal (serverless GPU cloud, modal.com)' || char(10) ||
  'One item per company that has real news (launches, funding, hires, papers, blog posts); skip any with none. ' ||
  'Then, as a final item headed "Worth following", recommend one website, blog or newsletter about chips, ' ||
  'hardware or AI infrastructure that I would like and have not been recommended before, with its URL.'
WHERE kind = 'web' AND title = 'Companies I follow';

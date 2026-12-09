-- Inbox: routine security notices take a slot only when they look unexpected.
-- (One-time codes, sign-up notices and mail from senders with their own
-- section are filtered out in code before the model sees them.)
UPDATE paper_sections
SET prompt = prompt || ' Skip routine notices about sign-ins, apps or accounts I connected myself; ' ||
  'mention a security alert only if it looks unexpected.'
WHERE kind = 'email' AND prompt NOT LIKE '%looks unexpected%';

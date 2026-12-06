// The To-do tab's Gantt chart, kept as Mermaid source in D1 and edited on the
// page. Create the table once with:
//   npx wrangler d1 execute jshaw --remote --file=./migrations/0006_charts.sql

// Shown until the first save, as a starting point to edit.
const EXAMPLE = `gantt
  title Thesis
  dateFormat YYYY-MM-DD
  axisFormat %d %b

  section Research
  Literature review   :done,   lit,   2026-10-01, 21d
  Methodology         :active, meth,  after lit, 14d

  section Writing
  Draft chapters      :        draft, after meth, 45d
  Revisions           :        rev,   after draft, 14d

  section Submission
  Final submission    :milestone, sub, after rev, 0d`;

export const MAX_LENGTH = 20000;

export async function getGantt(env) {
  const row = await env.DB.prepare("SELECT source FROM charts WHERE name = 'gantt'").first();
  return row ? row.source : EXAMPLE;
}

export async function saveGantt(env, source) {
  await env.DB.prepare(`INSERT INTO charts (name, source, updated_at) VALUES ('gantt', ?1, ?2)
    ON CONFLICT (name) DO UPDATE SET source = ?1, updated_at = ?2`).bind(source, Date.now()).run();
}

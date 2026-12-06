// Todoist's API v1, called with a personal API token held as a Worker secret.
// The token can read and change every task, so it never reaches the browser.
//
// Copy it from https://app.todoist.com/app/settings/integrations/developer, then:
//   npx wrangler secret put TODOIST_TOKEN

const API = "https://api.todoist.com/api/v1";

async function call(env, path, body) {
  if (!env.TODOIST_TOKEN) throw new Error("Todoist is not connected.");

  const response = await fetch(API + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: `Bearer ${env.TODOIST_TOKEN}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body)
  });
  if (!response.ok) {
    throw new Error(`Todoist request failed: ${response.status} ${await response.text()}`);
  }
  // Closing a task may answer with an empty body, whatever the status.
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

// List endpoints return a page at a time; follow next_cursor to the end.
async function all(env, path) {
  const items = [];
  let cursor = null;
  do {
    const page = await call(env, `${path}?limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    items.push(...page.results);
    cursor = page.next_cursor;
  } while (cursor);
  return items;
}

// Returns the open tasks, soonest due first (undated last), then by priority,
// or null when no token is set. Todoist's priority 4 is what its apps call p1.
export async function listTasks(env) {
  if (!env.TODOIST_TOKEN) return null;

  const [tasks, projects] = await Promise.all([all(env, "/tasks"), all(env, "/projects")]);
  const names = new Map(projects.map((project) => [project.id, project.name]));
  return tasks
    .map((task) => ({
      id: task.id,
      content: task.content,
      project: names.get(task.project_id) || null,
      due: task.due?.date || null,
      priority: task.priority,
      // v1 dropped the url field; this is the format its changelog gives instead.
      url: `https://app.todoist.com/app/task/${encodeURIComponent(task.id)}`
    }))
    .sort((a, b) => (a.due && b.due ? a.due.localeCompare(b.due) : a.due ? -1 : b.due ? 1 : 0)
      || b.priority - a.priority);
}

// Quick Add parses the text the way Todoist's own apps do, so "call mum
// tomorrow 5pm #Home p1" gets a due date, project and priority.
export const addTask = (env, text) => call(env, "/tasks/quick", { text });

export const completeTask = (env, id) => call(env, `/tasks/${encodeURIComponent(id)}/close`, {});

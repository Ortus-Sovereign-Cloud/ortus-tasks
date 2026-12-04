// People of a test's own, invited by the owner (the owner's own projects
// and tasks are counted by other tests), and a board seeded through the
// API for them.
import { expect, type Browser, type Page } from "@playwright/test";

export const headers = { "X-Requested-With": "ortus" };

/** A colleague invited by the owner, signed in on a page of their own. */
export async function newcomer(
  owner: Page,
  browser: Browser,
  name = "Marek Nowak",
  options: { viewport?: { width: number; height: number }; locale?: string } = {},
): Promise<{ page: Page; email: string }> {
  const email = `e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}@ministry.example`;
  const invited = await owner.request.post("/api/v1/admin/users", {
    headers,
    data: { email, name },
  });
  expect(invited.status(), await invited.text()).toBe(200);
  const link = new URL(((await invited.json()) as { link: string }).link);
  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    ...(options.viewport ? { viewport: options.viewport } : {}),
  });
  const page = await context.newPage();
  if (options.locale) {
    await page.addInitScript((c) => localStorage.setItem("ortus.locale", c), options.locale);
  }
  await page.goto(link.pathname + link.hash);
  await expect(page).toHaveURL(/\/welcome$/);
  return { page, email };
}

export interface Made {
  id: string;
  doneAt?: number | null;
}

/** POSTs to the API as the page's person; the answer's JSON. */
export async function post<T = Made>(page: Page, path: string, data: unknown): Promise<T> {
  const r = await page.request.post(`/api/v1${path}`, { headers, data });
  expect(r.status(), await r.text()).toBe(200);
  return (await r.json()) as T;
}

/**
 * A small board: labels, an overdue task, comments, a task in Review and
 * five done (more than Done shows folded).
 */
export async function seedBoard(
  page: Page,
  name: string,
  base = Date.now(),
  who: string[] = [],
): Promise<{ project: string; done: Made[]; ids: Record<string, string> }> {
  const day = 86_400_000;
  const project = (await post(page, "/tasks/projects", { name, members: [] })).id;
  const ids: Record<string, string> = {};
  let n = 0;
  const task = async (data: Record<string, unknown>) => {
    const assignee = data.state !== "done" && who.length ? who[n++ % who.length] : undefined;
    const made = await post(page, "/tasks/tasks", { project, assignee, ...data });
    ids[data.title as string] = made.id;
    return made;
  };
  const reading = await task({
    title: "Revise reading room layout, option E",
    dueAt: base + 2 * day,
    labels: [{ name: "Client", colour: "teal" }],
    checklist: ["Seats", "Shelves"],
  });
  await task({
    title: "Order print sets for the review",
    dueAt: base - 3 * day,
    labels: [{ name: "Drawings", colour: "orange" }],
  });
  await task({
    title: "Façade renders, rev E",
    state: "doing",
    dueAt: base,
    labels: ["Client", "Drawings"],
  });
  await task({
    title: "Lintel detail at grid C4",
    state: "waiting",
    dueAt: base + day,
    labels: [{ name: "Structure", colour: "blue" }],
  });
  await task({ title: "Area schedule check", state: "waiting", dueAt: base + 4 * day });
  await post(page, `/tasks/tasks/${reading.id}/comments`, { text: "Option E keeps the stacks by the windows." });
  await post(page, `/tasks/tasks/${reading.id}/comments`, { text: "The client wants it by Friday." });
  const done: Made[] = [];
  for (const title of ["Site survey upload", "Fire strategy meeting notes", "Structural survey", "Planning pre-application", "Kick-off minutes"]) {
    done.push(await task({ title, state: "done" }));
  }
  return { project, done, ids };
}

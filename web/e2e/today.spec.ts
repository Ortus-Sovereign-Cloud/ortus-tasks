// The start page's cards from this repository: the tasks card (one's open
// tasks, a late one marked) and the approvals card.
import { expect, test } from "@playwright/test";
import en from "../src/locales/en.js";
import { headers, newcomer } from "./people.js";

async function card(page: import("@playwright/test").Page, app: string): Promise<void> {
  await page.evaluate(async (app) => {
    const file = `/assets/apps/${app}/today.js`;
    await import(/* @vite-ignore */ file);
    document.body.append(document.createElement(`ortus-${app}-today`));
  }, app);
}

test("the tasks card lists one's open tasks and marks a late one", async ({ page: owner, browser }) => {
  const { page } = await newcomer(owner, browser);
  const me = (await (await page.request.get("/api/v1/me")).json()) as { email: string };
  const project = (await (await page.request.post("/api/v1/tasks/projects", { headers, data: { name: `Flood ${Date.now()}`, members: [] } })).json()) as { id: string };
  const title = `Check the pumps ${Date.now()}`;
  const made = await page.request.post("/api/v1/tasks/tasks", { headers, data: { project: project.id, title, notes: "", assignee: me.email, dueAt: Date.now() - 3_600_000, state: "todo" } });
  expect(made.status(), await made.text()).toBe(200);
  const task = (await made.json()) as { id: string };
  await page.goto("/tasks");
  await card(page, "tasks");
  const section = page.locator("ortus-tasks-today").getByRole("region", { name: en.tasks });
  const row = section.getByRole("link").filter({ hasText: title });
  await expect(row).toHaveAttribute("href", `/tasks?project=${project.id}&task=${task.id}`);
  await expect(row.locator(".late")).toBeVisible();
  await expect(section.getByRole("link", { name: en.todayOpenTasks })).toHaveAttribute("href", "/tasks?view=mine");
});

test("the approvals card says what waits, or that nothing does", async ({ page }) => {
  await page.goto("/approvals");
  await card(page, "approvals");
  const section = page.locator("ortus-approvals-today").getByRole("region", { name: en.waitingForYou });
  await expect(section.getByRole("link", { name: en.todayOpenApprovals })).toHaveAttribute("href", "/approvals");
  // Without the docs app here, nothing waits.
  const answer = (await (await page.request.get("/api/v1/docs/reviews/mine")).json().catch(() => ({}))) as { waiting?: unknown[] };
  const waiting = answer.waiting ?? [];
  if (!waiting.length) await expect(section).toContainText(en.nothingWaiting);
});

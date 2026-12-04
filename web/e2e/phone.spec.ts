// The board on a phone (390 x 844): nothing wider than the screen; the
// columns side by side in their own scroll, one at a time; the filters
// over them; cards, filters and Show all are 44 pixels tall; the task
// dialog, with its labels and comments, fits; the list and the timeline
// scroll in their own box. An invited person's board of their own.
import { expect, test, type Page } from "@playwright/test";
import en from "../src/locales/en.js";
import { newcomer, seedBoard } from "./people.js";

const PHONE = { width: 390, height: 844 };

async function fits(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(PHONE.width);
}

async function tall(...parts: import("@playwright/test").Locator[]): Promise<void> {
  for (const part of parts) {
    const box = await part.boundingBox();
    expect(box && box.height >= 44, `${part}: ${JSON.stringify(box)}`).toBe(true);
  }
}

test("the board on a phone: columns side by side in their own scroll, the task dialog fits", async ({ page: owner, browser }) => {
  const { page } = await newcomer(owner, browser, "Aiko Tanaka", { viewport: PHONE });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const { project } = await seedBoard(page, "Harbour Library");
  await page.goto(`/tasks?project=${project}`);
  const board = page.locator("ortus-tasks-board");
  const column = (name: string) => board.getByRole("region", { name });
  await expect(column(en.todo)).toBeVisible();
  await expect(board.getByRole("heading", { level: 1, name: "Harbour Library" })).toBeVisible();
  await fits(page);
  // The filters fit, three across, each easy to tap.
  const filters = board.getByRole("group", { name: en.filters });
  await tall(filters.getByLabel(en.assigneeFilter), filters.getByLabel(en.labelFilter), filters.getByLabel(en.due));
  const box = (await filters.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
  // The columns scroll inside the board, one at a time.
  const columns = board.locator(".columns");
  expect(await columns.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
  await tall(board.locator(".card").first(), board.getByRole("button", { name: en.newTask }));
  await page.screenshot({ path: "test-results/phone-board.png" });
  await column(en.done).scrollIntoViewIfNeeded();
  await expect(column(en.done)).toBeInViewport();
  await tall(column(en.done).getByRole("button", { name: /Show all 5/ }));
  await column(en.doing).scrollIntoViewIfNeeded();
  await expect(column(en.doing)).toBeInViewport();
  await page.screenshot({ path: "test-results/phone-board-doing.png" });
  await fits(page);
  // A task: its dialog fits the screen, labels and comments too.
  await column(en.todo).scrollIntoViewIfNeeded();
  await column(en.todo).getByRole("button", { name: /Revise reading room layout/ }).click();
  const task = board.getByRole("dialog", { name: "Revise reading room layout, option E" });
  await expect(task).toBeVisible();
  await expect(task.getByRole("group", { name: en.comments }).getByRole("listitem")).toHaveCount(2);
  const dialog = (await task.boundingBox())!;
  expect(dialog.x).toBeGreaterThanOrEqual(0);
  expect(dialog.x + dialog.width).toBeLessThanOrEqual(PHONE.width);
  const labels = task.getByRole("group", { name: en.labels });
  await tall(labels.locator(".label-pick label").first(), labels.getByRole("button", { name: en.addLabel }), task.getByRole("button", { name: en.postComment }));
  for (const part of [labels, task.getByRole("group", { name: en.comments })]) {
    const b = (await part.boundingBox())!;
    expect(b.x + b.width).toBeLessThanOrEqual(dialog.x + dialog.width);
  }
  await fits(page);
  await page.screenshot({ path: "test-results/phone-task.png" });
  await task.getByRole("button", { name: en.cancel }).click();
  await expect(task).toBeHidden();
  // The list and the timeline scroll in their own box.
  await board.getByRole("tab", { name: en.list }).click();
  await expect(board.getByRole("table")).toContainText("Order print sets for the review");
  await fits(page);
  await page.screenshot({ path: "test-results/phone-list.png" });
  await board.getByRole("tab", { name: en.timeline }).click();
  await expect(board.getByRole("table", { name: en.timeline })).toContainText("Lintel detail at grid C4");
  await fits(page);
  await page.screenshot({ path: "test-results/phone-timeline.png" });
  expect(errors).toEqual([]);
});

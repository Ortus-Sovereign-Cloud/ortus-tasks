// The board (WebTasks): a project, tasks with who and when, a card moved
// to another column, a checklist ticked, the list, the timeline and
// one's own tasks; labels, comments, who finished a task, the filters,
// the Review column, Done folded, and cards carried by keyboard (with
// what the live region says) and by mouse (the drop placeholder).
// The board on a phone is phone.spec.ts.
import { expect, test, type Page } from "@playwright/test";
import en from "../src/locales/en.js";
import { headers, newcomer, post, seedBoard } from "./people.js";

test.describe.configure({ mode: "serial" });

test("a project board", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto("/tasks");
  const board = page.locator("ortus-tasks-board");
  // No project yet: the empty state offers one.
  await board.getByRole("button", { name: en.newProject }).click();
  const made = board.getByRole("dialog", { name: en.newProject });
  await made.getByLabel(en.projectName).fill("Flood response 2026");
  await made.getByRole("button", { name: en.create }).click();
  await expect(board.getByRole("combobox", { name: en.project, exact: true })).toHaveValue(/.+/);

  const add = async (title: string, opts: { who?: string; due?: string; column?: string; checklist?: string } = {}) => {
    await board.getByRole("button", { name: en.newTask }).click();
    const d = board.getByRole("dialog", { name: en.newTask });
    await d.getByLabel(en.title).fill(title);
    if (opts.who) await d.getByLabel(en.assignee).fill(opts.who);
    if (opts.due) await d.getByLabel(en.dueAt).fill(opts.due);
    if (opts.column) await d.getByLabel(en.column).selectOption(opts.column);
    if (opts.checklist) await d.getByLabel(en.checklistLines).fill(opts.checklist);
    await d.getByRole("button", { name: en.save }).click();
    await expect(d).toBeHidden();
  };
  // Days as the browser counts them: it runs in UTC (playwright.config.ts),
  // so near midnight the test machine's own day can be another one.
  const today = new Date();
  const at = (days: number, hour: number) => {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + days, hour, 0));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}T${String(hour).padStart(2, "0")}:00`;
  };
  await add("Book 6 buses for evacuation", { who: "olena@ministry.example", due: at(3, 12) });
  await add("Close road R-12 and divert traffic", { who: "olena@ministry.example", due: at(0, 17), checklist: "Barriers at both ends\nSigns for the detour\nTell the police\nRadio announcement" });
  await add("Hydrology: confirm 3.8 m threshold", { due: at(-1, 9), column: "waiting" });
  await add("Shelter capacity sheet", { column: "done" });

  const column = (name: string) => board.getByRole("region", { name });
  await expect(column(en.todo).getByRole("button")).toHaveCount(2);
  // Waiting is shown as Review; an overdue card says so in red.
  await expect(board.getByRole("heading", { name: `${en.waiting} · 1` })).toBeVisible();
  await expect(column(en.waiting).locator(".due.late")).toContainText("Overdue · ");
  await expect(column(en.todo)).toContainText("0 of 4");

  // Order in a column without dragging: up in the task's dialog.
  await expect(column(en.todo).getByRole("button").first()).toContainText("Book 6 buses");
  await column(en.todo).getByRole("button", { name: /Close road R-12/ }).click();
  const moving = board.getByRole("dialog", { name: "Close road R-12 and divert traffic" });
  await expect(moving.getByRole("button", { name: en.moveDown })).toBeDisabled();
  await moving.getByRole("button", { name: en.moveUp }).click();
  await expect(column(en.todo).getByRole("button").first()).toContainText("Close road R-12");
  await expect(moving.getByRole("button", { name: en.moveUp })).toBeDisabled();
  await expect(moving.getByRole("button", { name: en.moveDown })).toBeFocused();
  await moving.getByRole("button", { name: en.cancel }).click();

  // Dragged to In progress.
  await column(en.todo).getByRole("button", { name: /Close road R-12/ }).dragTo(column(en.doing));
  await expect(column(en.doing)).toContainText("Close road R-12");
  await expect(column(en.doing)).toContainText(en.today);

  // The checklist, ticked in the task.
  await column(en.doing).getByRole("button", { name: /Close road R-12/ }).click();
  const task = board.getByRole("dialog", { name: "Close road R-12 and divert traffic" });
  await task.getByRole("checkbox", { name: "Barriers at both ends" }).check();
  await task.getByRole("checkbox", { name: "Signs for the detour" }).check();
  await task.getByRole("button", { name: en.cancel }).click();
  await expect(column(en.doing)).toContainText("2 of 4");
  await page.screenshot({ path: "test-results/board.png" });

  // The list, the timeline, one's own tasks.
  await board.getByRole("tab", { name: en.list }).click();
  await expect(board.getByRole("table")).toContainText("Book 6 buses for evacuation");
  await expect(board.getByRole("row", { name: /Hydrology/ })).toContainText("Overdue 1 day");
  await expect(board.getByRole("row", { name: /Hydrology/ })).toContainText(en.waiting);
  await board.getByRole("tab", { name: en.timeline }).click();
  await expect(board.getByRole("table", { name: en.timeline })).toContainText("Hydrology");
  await board.getByRole("tab", { name: /My tasks/ }).click();
  await expect(board.getByRole("tab", { name: /My tasks · 2/ })).toBeVisible();
  await expect(board.getByRole("table")).toContainText("Close road R-12 and divert traffic");
  await expect(board.getByRole("table")).not.toContainText("Hydrology");
  expect(errors).toEqual([]);
});

const board = (page: Page) => page.locator("ortus-tasks-board");
const column = (page: Page, name: string) => board(page).getByRole("region", { name });
const card = (page: Page, title: string) => board(page).locator(".card", { hasText: title });
const status = (page: Page) => board(page).getByRole("status");
const plural = (m: unknown, count: number) => (typeof m === "string" ? m : (m as Record<string, string>)[count === 1 ? "one" : "other"]!).replace("{count}", String(count));
const fill = (m: string, args: Record<string, string | number>) => m.replace(/\{(\w+)\}/g, (_, k: string) => String(args[k]));

let riverside = "";

test("labels, comments, who finished a task, Review, Done folded and the filters", async ({ page, browser }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const jonas = await newcomer(page, browser, "Jonas Weber");
  const { project, done, ids } = await seedBoard(page, "Riverside depot", Date.now(), ["olena@ministry.example", jonas.email]);
  riverside = project;
  await post(page, "/tasks/tasks", { project, title: "Book the fire inspector", dueAt: Date.now() + 14 * 86_400_000 });
  // Jonas (given a task, so a member) comments on the lintel.
  await post(jonas.page, `/tasks/tasks/${ids["Lintel detail at grid C4"]}/comments`, { text: "Bearing 150 mm each side." });
  await page.goto(`/tasks?project=${project}`);
  const b = board(page);

  // The header: the project's name, its open tasks, New task.
  await expect(b.getByRole("heading", { level: 1, name: "Riverside depot" })).toBeVisible();
  await expect(b.getByText(plural(en.tasksOpen, 6), { exact: true })).toBeVisible();
  await expect(b.getByRole("button", { name: en.newTask })).toBeVisible();
  // Four columns with counts; Waiting is shown as Review.
  for (const [name, n] of [[en.todo, 3], [en.doing, 1], [en.waiting, 2], [en.done, 5]] as const) {
    await expect(b.getByRole("heading", { level: 2, name: `${name} · ${n}` })).toBeVisible();
  }
  expect(en.waiting).toBe("Review");
  // Cards: labels, the assignee, due (overdue in red), checklist and comments.
  const reading = card(page, "Revise reading room layout");
  await expect(reading.locator(".chip")).toHaveText(["Client"]);
  await expect(reading.locator(".chip")).toHaveClass(/c-teal/);
  await expect(reading.getByRole("img", { name: "Olena Hrytsenko" })).toBeVisible();
  await expect(reading).toContainText("0 of 2");
  await expect(reading).toContainText(plural(en.commentCount, 2));
  await expect(card(page, "Façade renders").locator(".chip")).toHaveText(["Client", "Drawings"]);
  await expect(card(page, "Order print sets").locator(".due.late")).toContainText(fill(en.overdueOn, { day: "" }).trim());
  await expect(card(page, "Lintel detail")).toContainText(fill(en.commented, { name: "Jonas" }));

  // Done folds after three cards (the newest first), each with who finished it and when.
  const doneColumn = column(page, en.done);
  await expect(doneColumn.locator(".card")).toHaveCount(3);
  await expect(doneColumn.locator(".card").first()).toContainText("Kick-off minutes");
  const day = await page.evaluate((at) => new Intl.DateTimeFormat("en", { weekday: "short" }).format(new Date(at)), done[4]!.doneAt!);
  await expect(doneColumn.locator(".card").first().locator(".done-by")).toHaveText(fill(en.doneBy, { day, name: "Olena" }));
  await doneColumn.getByRole("button", { name: fill(en.showAll, { count: 5 }) }).click();
  await expect(doneColumn.locator(".card")).toHaveCount(5);
  await expect(doneColumn).toContainText("Site survey upload");
  // Down in Done from the task: to its end, as in any column.
  await doneColumn.locator(".card").nth(3).click();
  const fire = b.getByRole("dialog", { name: "Fire strategy meeting notes" });
  await fire.getByRole("button", { name: en.moveDown }).click();
  await expect(fire.getByRole("button", { name: en.moveDown })).toBeDisabled();
  await fire.getByRole("button", { name: en.cancel }).click();
  await expect(doneColumn.locator(".card").last()).toContainText("Fire strategy meeting notes");
  await expect(doneColumn.locator(".card").nth(3)).toContainText("Site survey upload");
  await doneColumn.getByRole("button", { name: en.showFewer }).click();
  await expect(doneColumn.locator(".card")).toHaveCount(3);

  // Filters, on this screen only: who, label, due; the counts follow.
  const filters = b.getByRole("group", { name: en.filters });
  await filters.getByLabel(en.assigneeFilter).selectOption({ label: "Jonas Weber" });
  await expect(b.getByRole("heading", { level: 2, name: `${en.todo} · 1` })).toBeVisible();
  await expect(column(page, en.todo)).toContainText("Order print sets");
  await expect(column(page, en.waiting)).toContainText("Lintel detail");
  await expect(column(page, en.waiting)).not.toContainText("Area schedule check");
  await filters.getByLabel(en.assigneeFilter).selectOption({ label: en.anyone });
  await filters.getByLabel(en.labelFilter).selectOption({ label: "Client" });
  await expect(column(page, en.todo).locator(".card")).toHaveCount(1);
  await expect(column(page, en.doing)).toContainText("Façade renders");
  await expect(column(page, en.waiting).locator(".card")).toHaveCount(0);
  await filters.getByLabel(en.labelFilter).selectOption({ label: en.allLabels });
  await filters.getByLabel(en.due).selectOption({ label: en.overdueFilter });
  await expect(column(page, en.todo).locator(".card")).toHaveText([/Order print sets/]);
  await expect(column(page, en.done).locator(".card")).toHaveCount(0);
  await filters.getByLabel(en.due).selectOption({ label: en.thisWeek });
  await expect(column(page, en.doing)).toContainText("Façade renders");
  await expect(column(page, en.todo)).not.toContainText("Book the fire inspector");
  // The list follows the filters too.
  await filters.getByLabel(en.due).selectOption({ label: en.overdueFilter });
  await b.getByRole("tab", { name: en.list }).click();
  await expect(b.getByRole("table").getByRole("row")).toHaveCount(2);
  await expect(b.getByRole("row", { name: /Order print sets/ })).toContainText("Overdue 3 days");
  await filters.getByLabel(en.due).selectOption({ label: en.anyTime });
  await b.getByRole("tab", { name: en.board }).click();

  // Labels in the task: the project's to pick, and a new one.
  await reading.click();
  const task = b.getByRole("dialog", { name: "Revise reading room layout, option E" });
  const labels = task.getByRole("group", { name: en.labels });
  await expect(labels.getByRole("checkbox", { name: "Client" })).toBeChecked();
  await expect(labels.getByRole("checkbox", { name: "Structure" })).not.toBeChecked();
  await labels.getByRole("checkbox", { name: "Client" }).uncheck();
  await labels.getByRole("checkbox", { name: "Structure" }).check();
  await labels.getByLabel(en.newLabel).fill("Signage");
  await labels.getByLabel(en.labelColour).selectOption({ label: en.colourLime });
  await labels.getByRole("button", { name: en.addLabel }).click();
  await expect(labels.getByRole("checkbox", { name: "Signage" })).toBeChecked();
  // Its review column is named Review there too.
  await expect(task.getByLabel(en.column).locator("option[value=waiting]")).toHaveText(en.waiting);
  await task.getByRole("button", { name: en.save }).click();
  await expect(task).toBeHidden();
  await expect(reading.locator(".chip")).toHaveText(["Signage", "Structure"]);
  await expect(reading.locator(".chip").first()).toHaveClass(/c-lime/);
  await expect(filters.getByLabel(en.labelFilter).locator("option")).toHaveText([en.allLabels, "Client", "Drawings", "Signage", "Structure"]);

  // Comments in the task: read them, write one; the card counts it.
  await reading.click();
  const comments = task.getByRole("group", { name: en.comments });
  await expect(comments.getByRole("listitem")).toHaveCount(2);
  await expect(comments.getByRole("listitem").first()).toContainText("Option E keeps the stacks by the windows.");
  await expect(comments.getByRole("listitem").first()).toContainText("Olena Hrytsenko");
  await expect(comments.getByRole("listitem").first().locator("time")).toHaveText(/\d{2}:\d{2}/);
  await comments.getByLabel(en.writeComment).fill("Approved by the client.");
  await comments.getByRole("button", { name: en.postComment }).click();
  await expect(comments.getByRole("listitem")).toHaveCount(3);
  await expect(comments.getByLabel(en.writeComment)).toHaveValue("");
  await task.getByRole("button", { name: en.cancel }).click();
  await expect(reading).toContainText(plural(en.commentCount, 3));
  // Jonas's comment, from the task: its author's name.
  await card(page, "Lintel detail").click();
  const lintel = b.getByRole("dialog", { name: "Lintel detail at grid C4" });
  await expect(lintel.getByRole("group", { name: en.comments })).toContainText("Jonas Weber");
  await lintel.getByRole("button", { name: en.cancel }).click();

  // Moved to Done by hand: done today, by Olena; back out, no longer.
  const api = await page.request.patch(`/api/v1/tasks/tasks/${ids["Area schedule check"]}`, { headers, data: { state: "done" } });
  expect(api.status()).toBe(200);
  await page.reload();
  await expect(column(page, en.done).locator(".card").first()).toContainText("Area schedule check");
  await expect(column(page, en.done).locator(".card").first().locator(".done-by")).toHaveText(/ · Olena$/);
  await page.request.patch(`/api/v1/tasks/tasks/${ids["Area schedule check"]}`, { headers, data: { state: "waiting" } });
  expect(errors).toEqual([]);
});

test("cards carried by keyboard, said aloud; by mouse, onto a dashed place", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`/tasks?project=${riverside}`);
  const b = board(page);
  await expect(b.getByText(en.keyboardHint)).toBeVisible();
  const area = card(page, "Area schedule check");
  await expect(area).toHaveAccessibleDescription(en.keyboardHint);

  // Space picks it up (no dialog), the arrows carry it, Space drops it.
  await area.focus();
  await page.keyboard.press("Space");
  await expect(status(page)).toHaveText(fill(en.pickedUp, { title: "Area schedule check", column: en.waiting, position: 2, count: 2 }));
  await expect(area).toHaveClass(/moving/);
  await expect(column(page, en.waiting).locator(".drop")).toHaveText(en.dropHere);
  await expect(b.getByRole("dialog")).toHaveCount(0);
  await page.keyboard.press("ArrowLeft");
  await expect(status(page)).toHaveText(fill(en.movedTo, { column: en.doing, position: 2, count: 2 }));
  await expect(column(page, en.doing).locator(".drop")).toBeVisible();
  await expect(column(page, en.waiting).locator(".drop")).toHaveCount(0);
  await page.keyboard.press("ArrowUp");
  await expect(status(page)).toHaveText(fill(en.movedTo, { column: en.doing, position: 1, count: 2 }));
  await expect(area).toBeFocused();
  await page.keyboard.press("Space");
  await expect(status(page)).toHaveText(fill(en.dropped, { title: "Area schedule check", column: en.doing, position: 1, count: 2 }));
  await expect(column(page, en.doing).locator(".card").first()).toContainText("Area schedule check");
  await expect(card(page, "Area schedule check")).toBeFocused();
  await expect(card(page, "Area schedule check")).not.toHaveClass(/moving/);
  await expect(b.locator(".drop")).toHaveCount(0);
  await expect(b.getByRole("dialog")).toHaveCount(0);

  // Down within its column.
  await expect(column(page, en.todo).locator(".card").first()).toContainText("Revise reading room layout");
  await card(page, "Revise reading room layout").focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowDown");
  await expect(status(page)).toHaveText(fill(en.movedTo, { column: en.todo, position: 2, count: 3 }));
  await page.keyboard.press("Space");
  await expect(column(page, en.todo).locator(".card").first()).toContainText("Order print sets");
  await expect(column(page, en.todo).locator(".card").nth(1)).toContainText("Revise reading room layout");

  // Escape puts it back where it was.
  await card(page, "Order print sets").focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(status(page)).toHaveText(fill(en.movedTo, { column: en.waiting, position: 1, count: 2 }));
  await page.keyboard.press("Escape");
  await expect(status(page)).toHaveText(fill(en.moveCancelled, { title: "Order print sets for the review", column: en.todo }));
  await expect(column(page, en.todo).locator(".card").first()).toContainText("Order print sets");
  await expect(b.locator(".drop")).toHaveCount(0);
  // Focus elsewhere puts it back too.
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowRight");
  await expect(status(page)).toHaveText(fill(en.movedTo, { column: en.doing, position: 1, count: 3 }));
  await b.getByRole("tab", { name: en.board }).focus();
  await expect(status(page)).toHaveText(fill(en.moveCancelled, { title: "Order print sets for the review", column: en.todo }));
  await expect(b.locator(".drop")).toHaveCount(0);
  // Into Done (folded): it comes in at the top, as the newest finished,
  // and stays within the cards shown; focus stays on it.
  await card(page, "Revise reading room layout").focus();
  await page.keyboard.press("Space");
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  await expect(status(page)).toHaveText(fill(en.movedTo, { column: en.done, position: 1, count: 6 }));
  await expect(column(page, en.done).locator(".card, .drop").first()).toHaveClass(/drop/);
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowDown");
  await expect(status(page)).toHaveText(fill(en.movedTo, { column: en.done, position: 3, count: 6 }));
  await page.keyboard.press("Space");
  await expect(status(page)).toHaveText(fill(en.dropped, { title: "Revise reading room layout, option E", column: en.done, position: 3, count: 6 }));
  await expect(column(page, en.done).locator(".card")).toHaveCount(3);
  await expect(column(page, en.done).locator(".card").nth(2)).toContainText("Revise reading room layout");
  await expect(card(page, "Revise reading room layout")).toBeFocused();
  await expect(card(page, "Revise reading room layout").locator(".done-by")).toHaveText(/ · Olena$/);
  // Within Done (all shown), to its last place: where it is said to land.
  await column(page, en.done).getByRole("button", { name: fill(en.showAll, { count: 6 }) }).click();
  await card(page, "Kick-off minutes").focus();
  await page.keyboard.press("Space");
  for (let i = 0; i < 9; i++) await page.keyboard.press("ArrowDown");
  await expect(status(page)).toHaveText(fill(en.movedTo, { column: en.done, position: 6, count: 6 }));
  await page.keyboard.press("Space");
  await expect(status(page)).toHaveText(fill(en.dropped, { title: "Kick-off minutes", column: en.done, position: 6, count: 6 }));
  await expect(column(page, en.done).locator(".card").last()).toContainText("Kick-off minutes");
  await expect(card(page, "Kick-off minutes")).toBeFocused();
  await column(page, en.done).getByRole("button", { name: en.showFewer }).click();

  // Enter still opens the task.
  await card(page, "Order print sets").focus();
  await page.keyboard.press("Enter");
  const opened = b.getByRole("dialog", { name: "Order print sets for the review" });
  await expect(opened).toBeVisible();
  await opened.getByRole("button", { name: en.cancel }).click();

  // By mouse: the card being moved, a dashed place where it lands.
  const lintel = card(page, "Lintel detail");
  const from = (await lintel.boundingBox())!;
  const to = (await column(page, en.todo).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height - 12, { steps: 8 });
  // Drag events come with moves: one more, still over the column.
  await page.mouse.move(to.x + to.width / 2 + 4, to.y + to.height - 12);
  await expect(column(page, en.todo).locator(".drop")).toBeVisible();
  await expect(lintel).toHaveClass(/moving/);
  await page.screenshot({ path: "test-results/board-dragging.png" });
  await page.mouse.up();
  await expect(column(page, en.todo)).toContainText("Lintel detail");
  await expect(b.locator(".drop")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the Next UI board at 1440 x 900", async ({ page, browser }) => {
  const now = Date.parse("2026-12-04T15:00:00Z");
  await page.clock.setFixedTime(new Date(now));
  await page.emulateMedia({ reducedMotion: "reduce" });
  const daniel = await newcomer(page, browser, "Daniel Okafor");
  const { project, ids } = await seedBoard(page, "Harbour Library", now, [daniel.email, "olena@ministry.example"]);
  await post(daniel.page, `/tasks/tasks/${ids["Lintel detail at grid C4"]}/comments`, { text: "Checked against the engineer's note." });
  await page.goto(`/tasks?project=${project}`);
  await expect(board(page).getByRole("heading", { level: 1, name: "Harbour Library" })).toBeVisible();
  await expect(card(page, "Lintel detail")).toContainText(fill(en.commented, { name: "Daniel" }));
  // A card on the move, as on the board: picked up in Review, carried to In progress.
  await card(page, "Lintel detail").focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowLeft");
  await expect(column(page, en.doing).locator(".drop")).toBeVisible();
  await page.mouse.move(0, 0);
  await page.screenshot({ path: "test-results/screens/next-ui-tasks.png" });
  await page.keyboard.press("Escape");
});

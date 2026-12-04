// WCAG 2.2 AA with axe on this app's screens: desktop and phone, light
// and dark. The page's CSP forbids inline scripts; the test bypasses it
// to put axe in.
import { expect, test } from "@playwright/test";
import en from "../src/locales/en.js";
import { axe } from "./axe.js";
import { newcomer, seedBoard } from "./people.js";

test.use({ bypassCSP: true });

const PAGES = ["/tasks", "/tasks?view=mine", "/records", "/approvals"];

for (const [name, size] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`the tasks screens pass axe: ${name}, ${scheme}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.emulateMedia({ colorScheme: scheme });
      const failures: string[] = [];
      for (const path of PAGES) {
        await page.goto(path);
        // Live streams keep the network busy: wait for the screen instead.
        await page.locator("main#content > *").first().waitFor();
        await page.waitForTimeout(1000);
        failures.push(...(await axe(page)).map((f) => `${path}: ${f}`));
      }
      expect(failures).toEqual([]);
    });
  }
}

// The board with its card data: labels, comments, overdue, Done folded,
// the filters; a card picked up by keyboard (the placeholder) and a task
// open with its labels and comments.
for (const [name, size] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`the board with labels, comments and a card on the move passes axe: ${name}, ${scheme}`, async ({ page: owner, browser }) => {
      const { page } = await newcomer(owner, browser, "Sofia Rossi", { viewport: size });
      await page.emulateMedia({ colorScheme: scheme });
      const { project } = await seedBoard(page, "Harbour Library");
      await page.goto(`/tasks?project=${project}`);
      const board = page.locator("ortus-tasks-board");
      await board.locator(".card").first().waitFor();
      await page.waitForTimeout(500);
      const failures = (await axe(page)).map((f) => `board: ${f}`);
      await board.locator(".card", { hasText: "Lintel detail" }).focus();
      await page.keyboard.press("Space");
      await page.keyboard.press("ArrowLeft");
      await expect(board.locator(".drop")).toBeVisible();
      failures.push(...(await axe(page)).map((f) => `moving: ${f}`));
      await page.keyboard.press("Escape");
      await board.locator(".card", { hasText: "Revise reading room layout" }).click();
      const task = board.getByRole("dialog", { name: "Revise reading room layout, option E" });
      await expect(task.getByRole("group", { name: en.comments }).getByRole("listitem")).toHaveCount(2);
      failures.push(...(await axe(page)).map((f) => `task: ${f}`));
      expect(failures).toEqual([]);
    });
  }
}

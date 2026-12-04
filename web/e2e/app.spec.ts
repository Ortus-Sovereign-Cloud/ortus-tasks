// Tasks opens in the shell in every language, right to left in Arabic,
// where the arrow keys carry a card the way the columns run.
import { expect, test } from "@playwright/test";
import ar from "../src/locales/ar.js";
import de from "../src/locales/de.js";
import en from "../src/locales/en.js";
import es from "../src/locales/es.js";
import fr from "../src/locales/fr.js";
import it from "../src/locales/it.js";
import pl from "../src/locales/pl.js";
import uk from "../src/locales/uk.js";
import { newcomer, seedBoard } from "./people.js";

for (const [code, texts, dir] of [["en", en, "ltr"], ["pl", pl, "ltr"], ["uk", uk, "ltr"], ["de", de, "ltr"], ["fr", fr, "ltr"], ["es", es, "ltr"], ["it", it, "ltr"], ["ar", ar, "rtl"]] as const) {
  test(`tasks opens in ${code}`, async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    await page.addInitScript((c) => localStorage.setItem("ortus.locale", c), code);
    await page.goto("/tasks?view=mine");
    const board = page.locator("ortus-tasks-board");
    await expect(board.getByRole("tab", { name: new RegExp(texts.list as string) })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("dir", dir);
    await expect(board.getByRole("heading", { level: 1, name: texts.todayOpenTasks as string })).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test("right to left, the arrow keys follow the columns: left is the next one", async ({ page: owner, browser }) => {
  const { page } = await newcomer(owner, browser, "Layla Haddad", { locale: "ar" });
  const { project } = await seedBoard(page, "Harbour Library");
  await page.goto(`/tasks?project=${project}`);
  const board = page.locator("ortus-tasks-board");
  const column = (name: string) => board.getByRole("region", { name });
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(board.getByText(ar.keyboardHint as string)).toBeVisible();
  await board.locator(".card", { hasText: "Order print sets" }).focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowLeft");
  await expect(column(ar.doing as string).locator(".drop")).toBeVisible();
  await expect(board.getByRole("status")).toContainText(ar.doing as string);
  await page.keyboard.press("ArrowRight");
  await expect(column(ar.todo as string).locator(".drop")).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Space");
  await expect(column(ar.doing as string)).toContainText("Order print sets");
});

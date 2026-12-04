// Approvals (board Approvals): the tabs, the list beside the open request
// with its facts, Approve, Decline (needs a comment), Ask a question, a
// signing step that asks for the password, New request (the document,
// its shares, the attachment's, then the route with the facts), the
// phone layout and axe. The test server has no docs, drive or people app:
// their routes are answered here in ortus-docs' and ortus-drive's shapes.
import { expect, test, type Page, type Route } from "@playwright/test";
import en from "../src/locales/en.js";
import { axe } from "./axe.js";

const NOW = Date.parse("2026-12-04T10:00:00Z");
const DAY = 86_400_000;
const PHONE = { width: 390, height: 844 };

type Json = Record<string, unknown>;
interface Sent {
  method: string;
  path: string;
  body: Json | null;
}

function fill(text: string, args: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (_, k: string) => String(args[k]));
}

function plural(m: unknown, count: number): string {
  const forms = m as Record<string, string>;
  return fill(forms[new Intl.PluralRules("en").select(count)] ?? forms.other!, {
    count,
  });
}

function workingDays(from: number, to: number): number {
  let n = 0;
  for (let d = from; d <= to; d += DAY)
    if (![0, 6].includes(new Date(d).getUTCDay())) n++;
  return n;
}

function step(
  n: number,
  user: string,
  name: string,
  state: string,
  extra: Json = {},
): Json {
  return {
    n,
    user,
    name,
    title: "",
    dueAt: null,
    state,
    comment: "",
    decidedAt: null,
    kind: "approve",
    ...extra,
  };
}

/** The person's requests, in ortus-docs' review JSON. */
function fixtures(me: string) {
  const invoice = {
    id: "r-inv",
    doc: "d-inv",
    by: "Sofia Reyes",
    byId: "u-sofia",
    state: "open",
    note: "Second batch of print sets for the client.",
    at: Date.parse("2026-12-04T09:12:00Z"),
    case: null,
    signed: false,
    record: null,
    name: "Invoice: Harbour Library drawings",
    facts: {
      kind: "invoice",
      amount: 1_840_000,
      currency: "EUR",
      cost_code: "HL-24 · Drawings",
      supplier: "Kreska Print sp. z o.o.",
      attachment: "f-1182",
      attachment_name: "FV-2026-1182.pdf",
    },
    steps: [
      step(1, me, "Olena Hrytsenko", "current", {
        dueAt: Date.parse("2026-12-04T14:00:00Z"),
      }),
      step(2, "u-dan", "Daniel Okafor", "waiting"),
    ],
  };
  const leave = {
    ...invoice,
    id: "r-leave",
    doc: "d-leave",
    by: "Aiko Tanaka",
    byId: "u-aiko",
    note: "Family visit.",
    at: NOW - DAY,
    name: "Leave: 22–29 December",
    facts: {
      kind: "leave",
      from: Date.UTC(2026, 11, 22),
      to: Date.UTC(2026, 11, 29),
    },
    steps: [
      step(1, me, "Olena Hrytsenko", "current", {
        dueAt: Date.parse("2026-12-07T12:00:00Z"),
      }),
    ],
  };
  const signing = {
    ...invoice,
    id: "r-sign",
    doc: "d-sign",
    by: "Marek Nowak",
    byId: "u-marek",
    note: "For your signature.",
    at: NOW - 2 * DAY,
    signed: true,
    name: "Flood response plan 2026",
    facts: null,
    steps: [
      step(1, "u-marek", "Marek Nowak", "approved", {
        decidedAt: NOW - 2 * DAY,
      }),
      step(2, me, "Olena Hrytsenko", "current", {
        kind: "sign",
        title: "Director",
      }),
    ],
  };
  const sent = {
    ...invoice,
    id: "r-sent",
    doc: "d-sent",
    by: "Olena Hrytsenko",
    byId: me,
    note: "",
    at: NOW - 3 * DAY,
    name: "Software: rendering licences",
    facts: {
      kind: "purchase",
      amount: 126_000,
      currency: "EUR",
      supplier: "Chaos GmbH",
    },
    steps: [step(1, "u-dan", "Daniel Okafor", "current")],
  };
  const decided = {
    ...invoice,
    id: "r-dec",
    doc: "d-dec",
    state: "approved",
    name: "Invoice: site survey",
    facts: { kind: "invoice", amount: 52_000, currency: "EUR" },
    steps: [
      step(1, me, "Olena Hrytsenko", "approved", {
        decidedAt: NOW - DAY,
        comment: "Fine.",
      }),
    ],
  };
  return { invoice, leave, signing, sent, decided };
}

/**
 * Answers the docs, drive and people routes; every request that changes
 * something is recorded in order. `decide` answers a decision.
 */
async function mock(
  page: Page,
  options: {
    decide?: (body: Json, id: string) => { status: number; body: Json };
    share?: (path: string, body: Json) => { status: number; body: Json } | null;
  } = {},
) {
  await page.clock.setFixedTime(new Date(NOW));
  const me = (
    (await (await page.request.get("/api/v1/me")).json()) as { id: string }
  ).id;
  const f = fixtures(me);
  const lists = {
    mine: [f.invoice, f.leave, f.signing] as Json[],
    sent: [f.sent] as Json[],
    decided: [f.decided] as Json[],
  };
  const sent: Sent[] = [];
  const answer = (route: Route, body: unknown, status = 200) =>
    route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(body),
    });
  await page.route("**/api/v1/docs/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace("/api/v1", "");
    const body = req.postData() ? (JSON.parse(req.postData()!) as Json) : null;
    if (req.method() !== "GET") sent.push({ method: req.method(), path, body });
    if (path === "/docs/reviews/mine")
      return answer(route, { waiting: lists.mine });
    if (path === "/docs/reviews/sent")
      return answer(route, { reviews: lists.sent });
    if (path === "/docs/reviews/decided")
      return answer(route, { reviews: lists.decided });
    let m = /^\/docs\/reviews\/([^/]+)\/decide$/.exec(path);
    if (m) {
      const id = m[1]!;
      const r = options.decide?.(body!, id) ?? { status: 200, body: {} };
      if (r.status === 200) {
        const was = lists.mine.find((x) => x.id === id)!;
        const after = {
          ...was,
          state: body!.approve ? "approved" : "returned",
          steps: (was.steps as Json[]).map((s) =>
            s.user === me
              ? {
                  ...s,
                  state: body!.approve
                    ? s.kind === "sign"
                      ? "signed"
                      : "approved"
                    : "returned",
                  comment: body!.comment,
                  decidedAt: NOW,
                }
              : s,
          ),
        };
        lists.mine = lists.mine.filter((x) => x.id !== id);
        lists.decided = [after, ...lists.decided];
        return answer(route, after);
      }
      return answer(route, r.body, r.status);
    }
    if (/^\/docs\/reviews\/[^/]+\/questions$/.test(path))
      return answer(route, { thread: "c-1" });
    if (path === "/docs/documents")
      return answer(route, { id: "d-new", path: "/New" });
    m = /^\/docs\/documents\/([^/]+)\/reviews$/.exec(path);
    if (m) {
      const made = {
        ...f.sent,
        id: "r-new",
        doc: m[1],
        note: body!.note,
        at: NOW,
        facts: body!.facts,
        name: "",
        steps: (body!.steps as Json[]).map((s, i) =>
          step(i + 1, `u-${i}`, String(s.email), i ? "waiting" : "current"),
        ),
      };
      lists.sent = [
        { ...made, name: "Invoice: Harbour Library drawings" },
        ...lists.sent,
      ];
      return answer(route, made);
    }
    return answer(
      route,
      { error: { code: "not_found", message: "No such route." } },
      404,
    );
  });
  await page.route("**/api/v1/drive/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace("/api/v1", "");
    const body = req.postData() ? (JSON.parse(req.postData()!) as Json) : null;
    if (req.method() !== "GET") sent.push({ method: req.method(), path, body });
    if (path === "/drive/special")
      return answer(route, {
        items: [
          {
            id: "f-recent",
            name: "Quote-118.pdf",
            kind: "file",
            mime: "application/pdf",
          },
        ],
      });
    if (path === "/drive/items" && url.searchParams.get("parent") === "fo-inv")
      return answer(route, {
        items: [
          {
            id: "f-1182",
            name: "FV-2026-1182.pdf",
            kind: "file",
            mime: "application/pdf",
          },
        ],
      });
    if (path === "/drive/items")
      return answer(route, {
        items: [
          { id: "fo-inv", name: "Invoices", kind: "folder", mime: null },
          {
            id: "f-plan",
            name: "Budget 2027.xlsx",
            kind: "file",
            mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          },
        ],
      });
    if (/\/shares$/.test(path)) {
      const r = options.share?.(path, body!);
      if (r) return answer(route, r.body, r.status);
      return answer(route, { id: "s-1" });
    }
    return answer(
      route,
      { error: { code: "not_found", message: "No such route." } },
      404,
    );
  });
  await page.route("**/api/v1/people/directory**", (route) =>
    answer(route, {
      people: [{ name: "Daniel Okafor", email: "daniel@ministry.example" }],
      total: 1,
    }),
  );
  return { me, f, sent, lists };
}

const home = (page: Page) => page.locator("ortus-approvals-home");
const detail = (page: Page) => home(page).getByRole("article");
const row = (page: Page, name: string) =>
  home(page).getByRole("button", { name: new RegExp(name) });
const changes = (sent: Sent[], what: RegExp) =>
  sent.filter((s) => what.test(s.path));

test("the tabs, the list beside the open request with its facts, steps and attachment", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await mock(page);
  await page.goto("/approvals");
  const h = home(page);
  await expect(
    h.getByRole("heading", { level: 1, name: en.approvals }),
  ).toBeVisible();
  await expect(h.getByRole("button", { name: en.newRequest })).toBeVisible();
  const waiting = h.getByRole("tab", { name: plural(en.tabWaiting, 3) });
  await expect(waiting).toHaveAttribute("aria-selected", "true");
  // The rows: who sent it and the fact line; the invoice due today at 14:00.
  const list = h.getByRole("list", { name: plural(en.tabWaiting, 3) });
  await expect(list.getByRole("listitem")).toHaveCount(3);
  const invoice = row(page, "Invoice: Harbour Library drawings");
  await expect(invoice).toContainText("Sofia Reyes · €18,400.00");
  await expect(invoice.locator(".when")).toHaveText(
    fill(en.todayDue, { when: "14:00" }),
  );
  await expect(invoice.locator(".when")).toHaveClass(/soon/);
  await expect(invoice).toHaveAttribute("aria-current", "true");
  const days = workingDays(Date.UTC(2026, 11, 22), Date.UTC(2026, 11, 29));
  await expect(row(page, "Leave: 22–29 December")).toContainText(
    "Aiko Tanaka · ",
  );
  await expect(row(page, "Leave: 22–29 December")).toContainText(
    ` · ${plural(en.workingDays, days)}`,
  );
  await expect(row(page, "Flood response plan 2026")).toContainText(
    "Marek Nowak · For your signature.",
  );
  // The open request.
  const d = detail(page);
  await expect(d.getByRole("heading", { level: 2 })).toHaveText(
    "Invoice: Harbour Library drawings",
  );
  await expect(d.locator(".chip")).toHaveText(
    `${en.waitingForYou} · ${fill(en.dueToday, { time: "14:00" })}`,
  );
  const facts = d.locator("dl");
  await expect(facts.locator("dt")).toHaveText([
    en.amount,
    en.costCode,
    en.supplier,
  ]);
  await expect(facts.locator("dd")).toHaveText([
    "€18,400.00",
    "HL-24 · Drawings",
    "Kreska Print sp. z o.o.",
  ]);
  await expect(
    d.getByRole("link", { name: /FV-2026-1182\.pdf/ }),
  ).toHaveAttribute("href", "/drive?file=f-1182");
  await expect(d.getByRole("link", { name: en.openDocument })).toHaveAttribute(
    "href",
    "/docs?doc=d-inv",
  );
  await expect(d.getByRole("link", { name: en.fullReview })).toHaveAttribute(
    "href",
    "/docs?review=r-inv",
  );
  const steps = d.getByRole("region", { name: en.steps }).getByRole("listitem");
  await expect(steps).toHaveCount(3);
  await expect(steps.nth(0)).toContainText(
    fill(en.submittedBy, { name: "Sofia Reyes" }),
  );
  await expect(steps.nth(0)).toContainText(
    "“Second batch of print sets for the client.”",
  );
  await expect(steps.nth(1)).toContainText(
    fill(en.stepApproves, { name: "Olena Hrytsenko" }),
  );
  await expect(steps.nth(1)).toContainText(en.waitingForYou);
  await expect(steps.nth(2)).toContainText(en.stepNext);
  await expect(
    d.getByLabel(fill(en.commentFor, { name: "Sofia" })),
  ).toBeVisible();
  await expect(d.getByRole("button", { name: en.approve })).toBeVisible();
  // Leave: its days and the working days in them.
  await row(page, "Leave: 22–29 December").click();
  await expect(d.getByRole("heading", { level: 2 })).toHaveText(
    "Leave: 22–29 December",
  );
  await expect(d.locator("dt")).toHaveText([
    en.fromDate,
    en.toDate,
    en.workingDaysLabel,
  ]);
  await expect(d.locator("dd").nth(2)).toHaveText(String(days));
  // Sent by me, by the keyboard: the arrows move between the tabs.
  await waiting.focus();
  await page.keyboard.press("ArrowRight");
  const sentTab = h.getByRole("tab", { name: en.tabSent });
  await expect(sentTab).toHaveAttribute("aria-selected", "true");
  await expect(sentTab).toBeFocused();
  await expect(row(page, "Software: rendering licences")).toContainText(
    "€1,260.00",
  );
  await expect(d.locator(".chip")).toHaveText(
    fill(en.waitingForName, { name: "Daniel Okafor" }),
  );
  await expect(d.getByRole("button", { name: en.approve })).toHaveCount(0);
  // Decided: approved, with my comment on my step.
  await h.getByRole("tab", { name: en.tabDecided }).click();
  await expect(d.locator(".chip")).toHaveText(en.stateApproved);
  await expect(d.getByRole("region", { name: en.steps })).toContainText(
    "“Fine.”",
  );
  expect(errors).toEqual([]);
});

test("Approve sends the comment and the request moves to Decided", async ({
  page,
}) => {
  const { sent } = await mock(page);
  await page.goto("/approvals");
  const d = detail(page);
  await d
    .getByLabel(fill(en.commentFor, { name: "Sofia" }))
    .fill("Matches the order.");
  await d.getByRole("button", { name: en.approve }).click();
  await expect(d.getByRole("status")).toHaveText(en.youApproved);
  expect(changes(sent, /decide$/)).toEqual([
    {
      method: "POST",
      path: "/docs/reviews/r-inv/decide",
      body: { approve: true, comment: "Matches the order." },
    },
  ]);
  await expect(
    home(page).getByRole("tab", { name: en.tabDecided }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    home(page).getByRole("tab", { name: plural(en.tabWaiting, 2) }),
  ).toBeVisible();
  await expect(d.locator(".chip")).toHaveText(en.stateApproved);
});

test("Decline needs a comment, then sends the request back with it", async ({
  page,
}) => {
  const { sent } = await mock(page);
  await page.goto("/approvals");
  const d = detail(page);
  await d.getByRole("button", { name: en.decline }).click();
  await expect(d.getByRole("alert")).toHaveText(en.declineNeedsComment);
  const box = d.getByLabel(fill(en.commentFor, { name: "Sofia" }));
  await expect(box).toBeFocused();
  expect(changes(sent, /decide$/)).toEqual([]);
  await box.fill("The amount is the first batch's.");
  await d.getByRole("button", { name: en.decline }).click();
  await expect(d.getByRole("status")).toHaveText(en.youDeclined);
  expect(changes(sent, /decide$/)).toEqual([
    {
      method: "POST",
      path: "/docs/reviews/r-inv/decide",
      body: { approve: false, comment: "The amount is the first batch's." },
    },
  ]);
  await expect(d.locator(".chip")).toHaveText(en.stateReturned);
});

test("Ask a question posts the comment as a question to the sender", async ({
  page,
}) => {
  const { sent } = await mock(page);
  await page.goto("/approvals");
  const d = detail(page);
  await d.getByRole("button", { name: en.askQuestion }).click();
  await expect(d.getByRole("alert")).toHaveText(en.questionNeedsText);
  const box = d.getByLabel(fill(en.commentFor, { name: "Sofia" }));
  await box.fill("Is this the second batch?");
  await d.getByRole("button", { name: en.askQuestion }).click();
  await expect(d.getByRole("status")).toHaveText(
    fill(en.questionSent, { name: "Sofia Reyes" }),
  );
  await expect(box).toHaveValue("");
  expect(sent).toEqual([
    {
      method: "POST",
      path: "/docs/reviews/r-inv/questions",
      body: { text: "Is this the second batch?" },
    },
  ]);
});

test("a signing step: Sign asks for the password when the server says so", async ({
  page,
}) => {
  let tries = 0;
  const { sent } = await mock(page, {
    decide: (body) =>
      ++tries === 1 && !body.password
        ? {
            status: 403,
            body: {
              error: {
                code: "confirm",
                message: "Confirm it is you before signing.",
              },
            },
          }
        : { status: 200, body: {} },
  });
  await page.goto("/approvals");
  await row(page, "Flood response plan 2026").click();
  const d = detail(page);
  await expect(d.getByRole("heading", { level: 2 })).toHaveText(
    "Flood response plan 2026",
  );
  // A plain document route: no facts, the note in the list, Sign as the action.
  await expect(d.locator("dl")).toHaveCount(0);
  await expect(d.getByRole("region", { name: en.steps })).toContainText(
    fill(en.stepSigns, { name: "Olena Hrytsenko" }),
  );
  await expect(d.getByRole("button", { name: en.approve })).toHaveCount(0);
  await expect(d.getByRole("link", { name: en.openPdf })).toHaveAttribute(
    "href",
    "/api/v1/docs/reviews/r-sign/pdf",
  );
  await d.getByRole("button", { name: en.sign, exact: true }).click();
  await expect(d.getByRole("alert")).toHaveText(
    "Confirm it is you before signing.",
  );
  await d.getByLabel(en.confirmPassword).fill("correct horse battery staple");
  await d.getByRole("button", { name: en.sign, exact: true }).click();
  await expect(d.getByRole("status")).toHaveText(en.youSigned);
  expect(changes(sent, /decide$/).map((s) => s.body)).toEqual([
    { approve: true, comment: "" },
    { approve: true, comment: "", password: "correct horse battery staple" },
  ]);
  await expect(d.locator(".chip")).toHaveText(en.stateSigned);
});

test("New request: the document, its shares, the attachment's, then the route with the facts", async ({
  page,
}) => {
  const { sent } = await mock(page);
  await page.goto("/approvals");
  await home(page).getByRole("button", { name: en.newRequest }).click();
  const dialog = home(page).getByRole("dialog", { name: en.newRequest });
  await expect(dialog).toBeVisible();
  // Nothing filled: said in place.
  await dialog.getByRole("button", { name: en.sendRequest }).click();
  await expect(dialog.getByRole("alert")).toHaveText(en.needTitle);
  await dialog.getByLabel(en.kindInvoice).check();
  await dialog
    .getByLabel(en.title, { exact: true })
    .fill("Invoice: Harbour Library drawings");
  await dialog.getByLabel(en.amount).fill("18400.50");
  await expect(dialog.getByLabel(en.currency)).toHaveValue("EUR");
  await dialog.getByLabel(en.costCode).fill("HL-24");
  await dialog.getByLabel(en.supplier).fill("Kreska Print sp. z o.o.");
  // The attachment, from a folder in Drive.
  await dialog.getByRole("button", { name: en.chooseFromDrive }).click();
  const picker = home(page).getByRole("dialog", { name: en.chooseFromDrive });
  await picker.getByRole("button", { name: /Invoices/ }).click();
  await picker.getByRole("button", { name: /FV-2026-1182\.pdf/ }).click();
  await expect(picker).toBeHidden();
  await expect(dialog).toContainText("FV-2026-1182.pdf");
  // Approvers: one from the directory, one typed.
  const approver = dialog.getByRole("textbox", { name: en.approvers });
  await approver.pressSequentially("dan");
  await dialog
    .getByRole("list", { name: en.suggestions })
    .getByRole("button", { name: /Daniel Okafor/ })
    .click();
  await approver.fill("maja@ministry.example");
  await approver.press("Enter");
  await expect(
    dialog.getByRole("list", { name: en.approvers }).getByRole("listitem"),
  ).toHaveText([/Daniel Okafor/, /maja@ministry\.example/]);
  await dialog.getByLabel(en.noteOptional).fill("Second batch of print sets.");
  await dialog.getByRole("button", { name: en.sendRequest }).click();
  await expect(dialog).toBeHidden();
  const share = (item: string, email: string, role: string) => ({
    method: "POST",
    path: `/drive/items/${item}/shares`,
    body: { email, role, notify: false },
  });
  expect(sent).toEqual([
    {
      method: "POST",
      path: "/docs/documents",
      body: { parent: "", name: "Invoice: Harbour Library drawings" },
    },
    share("d-new", "daniel@ministry.example", "comment"),
    share("d-new", "maja@ministry.example", "comment"),
    share("f-1182", "daniel@ministry.example", "view"),
    share("f-1182", "maja@ministry.example", "view"),
    {
      method: "POST",
      path: "/docs/documents/d-new/reviews",
      body: {
        steps: [
          {
            email: "daniel@ministry.example",
            title: "",
            dueAt: null,
            kind: "approve",
          },
          {
            email: "maja@ministry.example",
            title: "",
            dueAt: null,
            kind: "approve",
          },
        ],
        note: "Second batch of print sets.",
        facts: {
          kind: "invoice",
          amount: 1_840_050,
          currency: "EUR",
          cost_code: "HL-24",
          supplier: "Kreska Print sp. z o.o.",
          attachment: "f-1182",
          attachment_name: "FV-2026-1182.pdf",
        },
      },
    },
  ]);
  // Sent by me, the new request open.
  await expect(
    home(page).getByRole("tab", { name: en.tabSent }),
  ).toHaveAttribute("aria-selected", "true");
  await expect(detail(page).getByRole("heading", { level: 2 })).toHaveText(
    "Invoice: Harbour Library drawings",
  );
  await expect(detail(page).locator("dd").first()).toHaveText("€18,400.50");
});

test("New request for leave: a failed share is said in place, and sending again reuses the document", async ({
  page,
}) => {
  let fail = true;
  const { sent } = await mock(page, {
    share: () =>
      fail
        ? ((fail = false),
          {
            status: 400,
            body: {
              error: {
                code: "bad_request",
                message: "That person cannot be shared with.",
              },
            },
          })
        : null,
  });
  await page.goto("/approvals");
  await home(page).getByRole("button", { name: en.newRequest }).click();
  const dialog = home(page).getByRole("dialog", { name: en.newRequest });
  await dialog.getByLabel(en.kindLeave).check();
  await expect(dialog.getByLabel(en.amount)).toHaveCount(0);
  await dialog
    .getByLabel(en.title, { exact: true })
    .fill("Leave: 22–29 December");
  await dialog.getByLabel(en.fromDate, { exact: true }).fill("2026-12-29");
  await dialog.getByLabel(en.toDate, { exact: true }).fill("2026-12-22");
  await dialog
    .getByRole("textbox", { name: en.approvers })
    .fill("maja@ministry.example");
  await dialog.getByRole("button", { name: en.sendRequest }).click();
  await expect(dialog.getByRole("alert")).toHaveText(en.datesOrder);
  await dialog.getByLabel(en.fromDate, { exact: true }).fill("2026-12-22");
  await dialog.getByLabel(en.toDate, { exact: true }).fill("2026-12-29");
  await dialog.getByRole("button", { name: en.sendRequest }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    "That person cannot be shared with.",
  );
  await dialog.getByRole("button", { name: en.sendRequest }).click();
  await expect(dialog).toBeHidden();
  expect(sent.map((s) => s.path)).toEqual([
    "/docs/documents",
    "/drive/items/d-new/shares",
    "/drive/items/d-new/shares",
    "/docs/documents/d-new/reviews",
  ]);
  expect(sent[3]!.body!.facts).toEqual({
    kind: "leave",
    from: Date.UTC(2026, 11, 22),
    to: Date.UTC(2026, 11, 29),
  });
});

test("Approvals on a phone: the list, then the request with a back button; nothing wider than the screen", async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await mock(page);
  await page.goto("/approvals");
  const h = home(page);
  const fits = async () =>
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(PHONE.width);
  const tall = async (l: import("@playwright/test").Locator) =>
    expect((await l.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const invoice = row(page, "Invoice: Harbour Library drawings");
  await expect(invoice).toBeVisible();
  await expect(detail(page)).toBeHidden();
  await fits();
  await tall(invoice);
  await tall(h.getByRole("tab", { name: en.tabSent }));
  await tall(h.getByRole("button", { name: en.newRequest }));
  await page.screenshot({ path: "test-results/phone-approvals.png" });
  await invoice.click();
  const d = detail(page);
  await expect(d).toBeVisible();
  await expect(invoice).toBeHidden();
  await expect(d.getByRole("heading", { level: 2 })).toBeFocused();
  await fits();
  for (const name of [en.back, en.approve, en.decline, en.askQuestion])
    await tall(d.getByRole("button", { name, exact: true }));
  await tall(d.getByRole("link", { name: /FV-2026-1182\.pdf/ }));
  await tall(d.getByRole("link", { name: en.openDocument }));
  await page.screenshot({
    path: "test-results/phone-approvals-request.png",
    fullPage: true,
  });
  // The actions can be reached past the shell's bar at the bottom.
  for (const name of [en.approve, en.decline, en.askQuestion])
    await d.getByRole("button", { name, exact: true }).click({ trial: true });
  await d.getByRole("button", { name: en.back }).click();
  await expect(invoice).toBeVisible();
  // A signing request: Sign and the PDF link, easy to tap.
  await row(page, "Flood response plan 2026").click();
  await tall(d.getByRole("button", { name: en.sign, exact: true }));
  await tall(d.getByRole("link", { name: en.openPdf }));
  await d
    .getByRole("button", { name: en.sign, exact: true })
    .click({ trial: true });
  await fits();
  await d.getByRole("button", { name: en.back }).click();
  // The New request dialog fits too.
  await h.getByRole("button", { name: en.newRequest }).click();
  const dialog = h.getByRole("dialog", { name: en.newRequest });
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
  await tall(dialog.getByRole("button", { name: en.chooseFromDrive }));
  await tall(dialog.getByLabel(en.kindLeave).locator(".."));
  const approver = dialog.getByRole("textbox", { name: en.approvers });
  await approver.fill("maja@ministry.example");
  await approver.press("Enter");
  await tall(
    dialog.getByRole("button", {
      name: fill(en.removePerson, { name: "maja@ministry.example" }),
    }),
  );
  await dialog
    .getByRole("button", { name: en.sendRequest })
    .click({ trial: true });
  await fits();
});

test.describe("axe", () => {
  // axe goes in past the page's CSP (it forbids inline scripts).
  test.use({ bypassCSP: true });
  for (const [name, size] of [
    ["desktop", { width: 1440, height: 900 }],
    ["phone", PHONE],
  ] as const) {
    for (const scheme of ["dark", "light"] as const) {
      test(`Approvals pass axe: ${name}, ${scheme}`, async ({ page }) => {
        await page.setViewportSize(size);
        await page.emulateMedia({ colorScheme: scheme });
        await mock(page);
        await page.goto("/approvals");
        const h = home(page);
        await row(page, "Invoice: Harbour Library drawings").waitFor();
        if (name === "phone")
          await row(page, "Invoice: Harbour Library drawings").click();
        await detail(page).getByRole("heading", { level: 2 }).waitFor();
        const failures = (await axe(page)).map((f) => `request: ${f}`);
        if (name === "phone")
          await detail(page).getByRole("button", { name: en.back }).click();
        await h.getByRole("button", { name: en.newRequest }).click();
        const dialog = h.getByRole("dialog", { name: en.newRequest });
        await dialog
          .getByRole("textbox", { name: en.approvers })
          .pressSequentially("dan");
        await dialog.getByRole("list", { name: en.suggestions }).waitFor();
        failures.push(...(await axe(page)).map((f) => `new request: ${f}`));
        await dialog.getByRole("button", { name: en.chooseFromDrive }).click();
        await h
          .getByRole("dialog", { name: en.chooseFromDrive })
          .getByRole("button", { name: /Invoices/ })
          .waitFor();
        failures.push(...(await axe(page)).map((f) => `drive: ${f}`));
        expect(failures).toEqual([]);
      });
    }
  }
});

test("the Next UI approvals at 1440 x 900", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mock(page);
  await page.goto("/approvals");
  await expect(detail(page).getByRole("heading", { level: 2 })).toHaveText(
    "Invoice: Harbour Library drawings",
  );
  await page.mouse.move(0, 0);
  await page.screenshot({ path: "test-results/screens/next-ui-approvals.png" });
  // The New request dialog, filled in, for review.
  await home(page).getByRole("button", { name: en.newRequest }).click();
  const dialog = home(page).getByRole("dialog", { name: en.newRequest });
  await dialog
    .getByLabel(en.title, { exact: true })
    .fill("Invoice: Harbour Library drawings");
  await dialog.getByLabel(en.amount).fill("18400");
  await dialog
    .getByRole("textbox", { name: en.approvers })
    .fill("maja@ministry.example");
  await dialog.getByRole("textbox", { name: en.approvers }).press("Enter");
  await page.screenshot({ path: "test-results/approvals-new.png" });
});

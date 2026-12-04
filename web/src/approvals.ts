// Approvals (board Approvals): requests on approval routes (ortus-docs'
// review routes, with a request's facts when it has them). Tabs: waiting
// for me, sent by me, decided. A list beside the open request: its facts,
// its attachment in Drive, the steps as a timeline, and a comment with
// Approve (or Sign), Decline and Ask a question. On a phone the list and
// the request show one at a time. New request opens a dialog
// (approvals-new.ts). The docs app's own review screen stays at
// /approvals?review= (approvals-app.ts) and /docs?review=.
import { ApiError, LitElement, LocalizeController, call, controls, css, customElement, html, nothing, state, type TemplateResult } from "ortus-kit";
import { t } from "./i18n.js";
import type { TasksKey } from "./locales/en.js";
import { currentStep, dateRange, dayWord, fileBadge, hm, isToday, longDate, money, workingDays, type Review, type Step } from "./approvals-facts.js";
import "./approvals-new.js";
import type { OrtusApprovalsNew } from "./approvals-new.js";

type Tab = "mine" | "sent" | "decided";

const ICON_CHECK = html`<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="m5 12 5 5 9-10"></path></svg>`;

@customElement("ortus-approvals-home")
export class OrtusApprovalsHome extends LitElement {
  static override styles = [
    controls,
    css`
      :host {
        display: block;
        color: var(--ortus-text);
        font-family: var(--ortus-font);
      }
      .page {
        display: flex;
        flex-direction: column;
        gap: 20px;
        padding-block: 28px 40px;
        padding-inline: 32px;
        box-sizing: border-box;
      }
      .top {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 12px;
      }
      h1 {
        margin: 0;
        font-size: 30px;
        font-weight: 600;
        letter-spacing: -0.02em;
      }
      .top .new {
        margin-inline-start: auto;
        block-size: 44px;
        font-size: 14px;
      }
      [role="tablist"] {
        display: flex;
        gap: 6px;
        border-block-end: 1px solid var(--ortus-line);
        overflow-x: auto;
      }
      [role="tab"] {
        flex: none;
        block-size: 44px;
        padding-inline: 14px;
        border: 0;
        border-block-end: 2px solid transparent;
        background: none;
        color: var(--ortus-text-3);
        font: inherit;
        font-size: 14px;
        font-weight: 500;
        cursor: pointer;
      }
      [role="tab"][aria-selected="true"] {
        border-block-end-color: var(--ortus-accent);
        color: var(--ortus-text);
        font-weight: 600;
      }
      [role="tab"]:focus-visible,
      button:focus-visible,
      textarea:focus-visible {
        outline: 2px solid var(--ortus-accent);
        outline-offset: 2px;
      }
      .split {
        display: flex;
        flex-wrap: wrap;
        gap: 20px;
        align-items: flex-start;
      }
      .list {
        flex: 1 1 320px;
        min-inline-size: 0;
        margin: 0;
        padding: 0;
        list-style: none;
        border-radius: 16px;
        border: 1px solid var(--ortus-line);
        background: var(--ortus-surface);
        overflow: hidden;
      }
      .list li + li {
        border-block-start: 1px solid var(--ortus-line);
      }
      .row {
        display: flex;
        gap: 12px;
        inline-size: 100%;
        min-block-size: 44px;
        padding: 16px;
        border: 0;
        border-inline-start: 3px solid transparent;
        background: none;
        color: inherit;
        font: inherit;
        text-align: start;
        cursor: pointer;
      }
      .row:hover {
        background: var(--ortus-current);
      }
      .row[aria-current="true"] {
        background: var(--ortus-current);
        border-inline-start-color: var(--ortus-orange);
      }
      .row .what {
        flex: 1;
        min-inline-size: 0;
      }
      .row strong {
        display: block;
        font-size: 15px;
        font-weight: 500;
        overflow-wrap: anywhere;
      }
      .row[aria-current="true"] strong {
        font-weight: 600;
      }
      .row small,
      .row .when {
        display: block;
        font-size: 13px;
        color: var(--ortus-text-3);
      }
      .row .when {
        flex: none;
      }
      .soon {
        color: var(--ortus-orange) !important;
      }
      .empty,
      .quiet {
        margin: 0;
        color: var(--ortus-text-3);
      }
      .empty {
        flex: 1 1 320px;
        padding: 24px;
        border-radius: 16px;
        border: 1px solid var(--ortus-line);
        background: var(--ortus-surface);
      }
      article {
        flex: 999 1 480px;
        min-inline-size: 0;
        display: flex;
        flex-direction: column;
        gap: 20px;
        padding: 24px;
        box-sizing: border-box;
        border-radius: 16px;
        border: 1px solid var(--ortus-line);
        background: var(--ortus-surface);
      }
      .head {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
        align-items: baseline;
      }
      h2 {
        margin: 0;
        font-size: 22px;
        font-weight: 600;
        overflow-wrap: anywhere;
      }
      .chip {
        padding-block: 2px;
        padding-inline: 8px;
        border-radius: 6px;
        border: 1px solid var(--ortus-line-strong);
        color: var(--ortus-text-2);
        font-size: 13px;
      }
      .chip.turn {
        border-color: color-mix(in srgb, var(--ortus-orange) 45%, transparent);
        color: var(--ortus-orange);
      }
      .chip.done {
        border-color: color-mix(in srgb, var(--ortus-lime) 45%, transparent);
        color: var(--ortus-lime);
      }
      .chip.back {
        border-color: color-mix(in srgb, var(--ortus-red) 45%, transparent);
        color: var(--ortus-red);
      }
      dl {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
        gap: 12px;
        margin: 0;
      }
      dl div {
        min-inline-size: 0;
        padding: 14px;
        border-radius: 12px;
        border: 1px solid var(--ortus-line);
        background: var(--ortus-field);
      }
      dt {
        font-size: 12px;
        color: var(--ortus-text-3);
      }
      dd {
        margin-block: 4px 0;
        margin-inline: 0;
        font-size: 16px;
        font-weight: 500;
        overflow-wrap: anywhere;
      }
      dd.big {
        font-size: 20px;
        font-weight: 600;
      }
      a.file {
        display: flex;
        align-items: center;
        gap: 12px;
        padding-block: 12px;
        padding-inline: 14px;
        border-radius: 12px;
        border: 1px solid var(--ortus-line-strong);
        color: var(--ortus-text);
        text-decoration: none;
      }
      a.file:hover {
        background: var(--ortus-current);
      }
      .badge {
        flex: none;
        display: flex;
        align-items: center;
        justify-content: center;
        inline-size: 36px;
        block-size: 44px;
        border-radius: 6px;
        background: var(--ortus-accent-soft);
        color: var(--ortus-accent);
        font-size: 11px;
        font-weight: 700;
      }
      .badge.pdf {
        background: color-mix(in srgb, var(--ortus-red) 18%, transparent);
        color: var(--ortus-red);
      }
      .badge.sheet {
        background: color-mix(in srgb, var(--ortus-teal) 18%, transparent);
        color: var(--ortus-teal);
      }
      a.file span.name {
        flex: 1;
        min-inline-size: 0;
      }
      a.file b {
        display: block;
        font-size: 14px;
        font-weight: 500;
        overflow-wrap: anywhere;
      }
      a.file small {
        display: block;
        font-size: 13px;
        color: var(--ortus-text-3);
      }
      .links {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 18px;
        font-size: 14px;
      }
      .links a {
        display: inline-flex;
        align-items: center;
        min-block-size: 24px;
        color: var(--ortus-accent);
      }
      h3 {
        margin-block: 0 12px;
        margin-inline: 0;
        font-size: 12px;
        font-weight: 600;
        color: var(--ortus-text-3);
        text-transform: uppercase;
        letter-spacing: 0.06em;
      }
      ol.steps {
        margin: 0;
        padding: 0;
        list-style: none;
      }
      ol.steps li {
        display: flex;
        gap: 14px;
      }
      .rail {
        display: flex;
        flex-direction: column;
        align-items: center;
      }
      .dot {
        display: flex;
        align-items: center;
        justify-content: center;
        inline-size: 22px;
        block-size: 22px;
        box-sizing: border-box;
        border-radius: 50%;
        border: 2px solid var(--ortus-line-strong);
        font-size: 12px;
      }
      .dot.done {
        border: 0;
        background: var(--ortus-lime);
        color: var(--ortus-bg);
      }
      .dot.current {
        border-color: var(--ortus-orange);
      }
      .dot.back {
        border-color: var(--ortus-red);
        color: var(--ortus-red);
      }
      .line {
        flex: 1;
        inline-size: 2px;
        min-block-size: 28px;
        background: var(--ortus-line-strong);
      }
      li:last-child .line {
        display: none;
      }
      .step {
        padding-block-end: 14px;
        min-inline-size: 0;
      }
      .step b {
        display: block;
        font-size: 15px;
        font-weight: 500;
      }
      .step b.mine {
        font-weight: 600;
      }
      .step small {
        display: block;
        font-size: 13px;
        color: var(--ortus-text-3);
        overflow-wrap: anywhere;
      }
      .act {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .act label {
        margin: 0;
        font-size: 14px;
        color: var(--ortus-text-2);
      }
      textarea {
        box-sizing: border-box;
        inline-size: 100%;
        padding: 12px;
        border-radius: 10px;
        border: 1px solid var(--ortus-line-input);
        background: var(--ortus-field);
        color: var(--ortus-text);
        font: inherit;
        font-size: 15px;
        resize: vertical;
      }
      .buttons {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
      }
      .buttons .button {
        block-size: 44px;
        padding-inline: 18px;
        font-size: 14px;
      }
      .button.approve {
        border-color: transparent;
        background: var(--ortus-orange);
        color: var(--ortus-bg);
      }
      .button.decline {
        border-color: color-mix(in srgb, var(--ortus-red) 45%, transparent);
        color: var(--ortus-red);
        font-weight: 500;
      }
      .button.ask {
        font-weight: 500;
      }
      .act .error {
        margin: 0;
      }
      .ok {
        margin: 0;
        color: var(--ortus-lime);
        font-size: 14px;
      }
      .confirm {
        display: grid;
        gap: 6px;
      }
      .confirm small {
        color: var(--ortus-text-3);
        font-size: 13px;
      }
      .confirm a {
        color: var(--ortus-accent);
      }
      .phone {
        display: none;
      }
      /* A phone: the list or the open request, one at a time. */
      @media (max-width: 720px) {
        .page {
          gap: 16px;
          padding-block: 16px 28px;
          padding-inline: 12px;
        }
        h1 {
          font-size: 24px;
        }
        .split.open .list,
        .split.open .empty,
        .split:not(.open) article {
          display: none;
        }
        article {
          padding: 16px;
        }
        .phone {
          display: inline-flex;
          align-self: flex-start;
          block-size: 44px;
        }
        .links a,
        a.pdf {
          display: inline-flex;
          align-items: center;
          min-block-size: 44px;
        }
      }
      @media (prefers-reduced-motion: no-preference) {
        .row {
          transition: background calc(120ms * var(--ortus-motion, 1));
        }
      }
    `,
  ];

  private readonly localize = new LocalizeController(this);
  @state() private tab: Tab = "mine";
  @state() private lists: Record<Tab, Review[]> = { mine: [], sent: [], decided: [] };
  @state() private loaded = false;
  @state() private selected: string | null = null;
  /** On a phone: the request open instead of the list. */
  @state() private opened = false;
  @state() private me = "";
  @state() private busy = false;
  @state() private error = "";
  @state() private notice = "";
  @state() private confirming = false;

  override connectedCallback(): void {
    super.connectedCallback();
    void call<{ id: string }>("GET", "/me")
      .then((m) => (this.me = m.id))
      .catch(() => undefined);
    void this.load().finally(() => (this.loaded = true));
  }

  private async load(): Promise<void> {
    const [mine, sent, decided] = await Promise.all([
      call<{ waiting: Review[] }>("GET", "/docs/reviews/mine")
        .then((r) => r.waiting)
        .catch(() => [] as Review[]),
      call<{ reviews: Review[] }>("GET", "/docs/reviews/sent")
        .then((r) => r.reviews)
        .catch(() => [] as Review[]),
      call<{ reviews: Review[] }>("GET", "/docs/reviews/decided")
        .then((r) => r.reviews)
        .catch(() => [] as Review[]),
    ]);
    this.lists = { mine, sent, decided };
    const shown = this.lists[this.tab];
    if (!shown.some((r) => r.id === this.selected)) this.selected = shown[0]?.id ?? null;
  }

  private choose(tab: Tab): void {
    if (tab === this.tab) return;
    this.tab = tab;
    this.selected = this.lists[tab][0]?.id ?? null;
    this.opened = false;
    this.reset();
  }

  private reset(): void {
    this.error = "";
    this.notice = "";
    this.confirming = false;
    const box = this.renderRoot.querySelector<HTMLTextAreaElement>("#comment");
    if (box) box.value = "";
  }

  private open(r: Review): void {
    this.selected = r.id;
    this.opened = true;
    this.reset();
    void this.updateComplete.then(() => {
      if (matchMedia("(max-width: 720px)").matches) this.renderRoot.querySelector<HTMLElement>("article h2")?.focus();
    });
  }

  private onTabKey(e: KeyboardEvent): void {
    const order: Tab[] = ["mine", "sent", "decided"];
    const i = order.indexOf(this.tab);
    const rtl = getComputedStyle(this).direction === "rtl";
    const step = e.key === "ArrowRight" ? (rtl ? -1 : 1) : e.key === "ArrowLeft" ? (rtl ? 1 : -1) : 0;
    if (!step) return;
    e.preventDefault();
    this.choose(order[(i + step + order.length) % order.length]!);
    void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus());
  }

  // --- What a request says ---

  private fact(r: Review): string {
    const f = r.facts;
    if (f?.amount != null && f.currency) return money(f.amount, f.currency);
    if (f?.kind === "leave" && f.from != null && f.to != null) return `${dateRange(f.from, f.to)} · ${t(this.localize, "workingDays", { count: workingDays(f.from, f.to) })}`;
    return r.note ?? "";
  }

  /** The due time of the step whose turn it is: "due 14:00" today. */
  private due(r: Review): { text: string; soon: boolean } | null {
    const s = currentStep(r);
    if (r.state !== "open" || !s?.dueAt) return null;
    if (isToday(s.dueAt)) return { text: t(this.localize, "todayDue", { when: hm(s.dueAt) }), soon: true };
    return { text: t(this.localize, "todayDue", { when: dayWord(s.dueAt) }), soon: false };
  }

  private chip(r: Review): TemplateResult {
    const s = currentStep(r);
    if (r.state === "open" && s) {
      if (s.user === this.me) {
        const due = s.dueAt ? (isToday(s.dueAt) ? t(this.localize, "dueToday", { time: hm(s.dueAt) }) : t(this.localize, "todayDue", { when: dayWord(s.dueAt) })) : "";
        return html`<span class="chip turn">${t(this.localize, "waitingForYou")}${due ? ` · ${due}` : ""}</span>`;
      }
      return html`<span class="chip">${t(this.localize, "waitingForName", { name: s.name })}</span>`;
    }
    const [key, cls]: [TasksKey, string] =
      r.state === "approved" ? [r.signed ? "stateSigned" : "stateApproved", "done"] : r.state === "returned" ? ["stateReturned", "back"] : r.state === "cancelled" ? ["stateCancelled", ""] : ["stateOpen", ""];
    return html`<span class="chip ${cls}">${t(this.localize, key)}</span>`;
  }

  private facts(r: Review): TemplateResult | typeof nothing {
    const f = r.facts;
    if (!f) return nothing;
    const items: [TasksKey, string, boolean][] = [];
    if (f.amount != null && f.currency) items.push(["amount", money(f.amount, f.currency), true]);
    if (f.cost_code) items.push(["costCode", f.cost_code, false]);
    if (f.supplier) items.push(["supplier", f.supplier, false]);
    if (f.from != null) items.push(["fromDate", longDate(f.from), false]);
    if (f.to != null) items.push(["toDate", longDate(f.to), false]);
    if (f.kind === "leave" && f.from != null && f.to != null) items.push(["workingDaysLabel", String(workingDays(f.from, f.to)), true]);
    if (!items.length) return nothing;
    return html`<dl>
      ${items.map(([k, v, big]) => html`<div><dt>${t(this.localize, k)}</dt><dd class=${big ? "big" : ""} dir="auto">${v}</dd></div>`)}
    </dl>`;
  }

  private attachment(r: Review): TemplateResult | typeof nothing {
    const id = r.facts?.attachment;
    if (!id) return nothing;
    const name = r.facts?.attachment_name || t(this.localize, "attachment");
    const badge = fileBadge(name);
    return html`<a class="file" href=${`/drive?file=${encodeURIComponent(id)}`}>
      <span class="badge ${badge.tone}" aria-hidden="true">${badge.text}</span>
      <span class="name"><b dir="auto">${name}</b><small>${t(this.localize, "opensInDrive")}</small></span>
    </a>`;
  }

  private stepLine(s: Step): { text: string; cls: string } {
    const when = s.decidedAt ? `${isToday(s.decidedAt) ? t(this.localize, "today") : dayWord(s.decidedAt)} ${hm(s.decidedAt)}` : "";
    switch (s.state) {
      case "current":
        return s.user === this.me ? { text: t(this.localize, "waitingForYou"), cls: "soon" } : { text: t(this.localize, "stepWaiting"), cls: "" };
      case "approved":
        return { text: t(this.localize, "stepApprovedAt", { time: when }), cls: "" };
      case "signed":
        return { text: t(this.localize, "stepSignedAt", { time: when }), cls: "" };
      case "returned":
        return { text: t(this.localize, "stepReturnedAt", { time: when }), cls: "" };
      case "cancelled":
        return { text: t(this.localize, "stepCancelled"), cls: "" };
      default:
        return { text: t(this.localize, "stepNext"), cls: "" };
    }
  }

  private steps(r: Review): TemplateResult {
    const sent = `${isToday(r.at) ? t(this.localize, "today") : dayWord(r.at)} ${hm(r.at)}`;
    return html`<section aria-labelledby="steps-title">
      <h3 id="steps-title">${t(this.localize, "steps")}</h3>
      <ol class="steps">
        <li>
          <span class="rail" aria-hidden="true"><span class="dot done">${ICON_CHECK}</span><span class="line"></span></span>
          <span class="step"><b>${t(this.localize, "submittedBy", { name: r.by })}</b><small>${sent}${r.note ? html` · “<span dir="auto">${r.note}</span>”` : nothing}</small></span>
        </li>
        ${r.steps.map((s) => {
          const line = this.stepLine(s);
          const done = s.state === "approved" || s.state === "signed";
          const dot = done ? "done" : s.state === "current" ? "current" : s.state === "returned" ? "back" : "";
          return html`<li>
            <span class="rail" aria-hidden="true"><span class="dot ${dot}">${done ? ICON_CHECK : s.state === "returned" ? "↩" : nothing}</span><span class="line"></span></span>
            <span class="step">
              <b class=${s.state === "current" ? "mine" : ""}>${t(this.localize, s.kind === "sign" ? "stepSigns" : "stepApproves", { name: s.name })}${s.title ? html` · <span dir="auto">${s.title}</span>` : nothing}</b>
              <small class=${line.cls}>${line.text}${s.comment ? html` · “<span dir="auto">${s.comment}</span>”` : nothing}</small>
            </span>
          </li>`;
        })}
      </ol>
    </section>`;
  }

  // --- Acting on it ---

  private comment(): string {
    return this.renderRoot.querySelector<HTMLTextAreaElement>("#comment")?.value.trim() ?? "";
  }

  private async decide(r: Review, approve: boolean): Promise<void> {
    const comment = this.comment();
    this.notice = "";
    if (!approve && !comment) {
      this.error = t(this.localize, "declineNeedsComment");
      this.renderRoot.querySelector<HTMLTextAreaElement>("#comment")?.focus();
      return;
    }
    const password = this.renderRoot.querySelector<HTMLInputElement>("input.password")?.value || undefined;
    this.busy = true;
    this.error = "";
    try {
      const after = await call<Review>("POST", `/docs/reviews/${encodeURIComponent(r.id)}/decide`, { approve, comment, password });
      this.confirming = false;
      // Kept open where it now is: decided by me.
      this.patch({ ...after, name: r.name });
      this.notice = t(this.localize, approve ? (currentStep(r)?.kind === "sign" ? "youSigned" : "youApproved") : "youDeclined");
      await this.load();
      if (this.tab === "mine" && !this.lists.mine.some((x) => x.id === r.id)) {
        this.tab = "decided";
        this.selected = r.id;
      }
    } catch (e) {
      // Signing asks who it is when the sign-in is old (as the docs review does).
      if (e instanceof ApiError && e.code === "confirm") this.confirming = true;
      this.error = e instanceof ApiError ? e.message : t(this.localize, "failedTryAgain");
    } finally {
      this.busy = false;
    }
  }

  /** One request replaced in every list it is in. */
  private patch(r: Review): void {
    const swap = (l: Review[]) => l.map((x) => (x.id === r.id ? r : x));
    this.lists = { mine: swap(this.lists.mine), sent: swap(this.lists.sent), decided: swap(this.lists.decided) };
  }

  private async ask(r: Review): Promise<void> {
    const text = this.comment();
    this.notice = "";
    if (!text) {
      this.error = t(this.localize, "questionNeedsText");
      this.renderRoot.querySelector<HTMLTextAreaElement>("#comment")?.focus();
      return;
    }
    this.busy = true;
    this.error = "";
    try {
      await call("POST", `/docs/reviews/${encodeURIComponent(r.id)}/questions`, { text });
      const box = this.renderRoot.querySelector<HTMLTextAreaElement>("#comment");
      if (box) box.value = "";
      this.notice = t(this.localize, "questionSent", { name: r.by });
    } catch (e) {
      this.error = e instanceof ApiError ? e.message : t(this.localize, "failedTryAgain");
    } finally {
      this.busy = false;
    }
  }

  private actions(r: Review): TemplateResult | typeof nothing {
    const mine = r.state === "open" ? r.steps.find((s) => s.state === "current" && s.user === this.me) : undefined;
    const inRoute = r.steps.some((s) => s.user === this.me) && r.byId !== this.me;
    if (!mine && !inRoute) return this.notice ? html`<p class="ok" role="status">${this.notice}</p>` : nothing;
    const first = r.by.split(" ")[0] || r.by;
    return html`<div class="act">
      <label for="comment">${mine ? t(this.localize, "commentFor", { name: first }) : t(this.localize, "commentWord")}</label>
      <textarea id="comment" rows="3" aria-describedby=${this.error ? "act-error" : nothing}></textarea>
      ${mine?.kind === "sign" ? html`<small class="quiet">${t(this.localize, "signNote")} <a class="pdf" href=${`/api/v1/docs/reviews/${encodeURIComponent(r.id)}/pdf`} target="_blank" rel="noopener">${t(this.localize, "openPdf")}</a></small>` : nothing}
      ${this.confirming
        ? html`<div class="confirm">
            <label for="password">${t(this.localize, "confirmPassword")}</label>
            <input id="password" class="password" type="password" autocomplete="current-password" />
            <small>${t(this.localize, "orSignInAgain")} <a href="/sign-in">${t(this.localize, "signInAgain")}</a></small>
          </div>`
        : nothing}
      ${this.error ? html`<p class="error" id="act-error" role="alert">${this.error}</p>` : nothing}
      ${this.notice ? html`<p class="ok" role="status">${this.notice}</p>` : nothing}
      <div class="buttons">
        ${mine
          ? html`<button type="button" class="button approve" ?disabled=${this.busy} @click=${() => this.decide(r, true)}>${t(this.localize, mine.kind === "sign" ? "sign" : "approve")}</button>
              <button type="button" class="button decline" ?disabled=${this.busy} @click=${() => this.decide(r, false)}>${t(this.localize, "decline")}</button>`
          : nothing}
        <button type="button" class="button ask" ?disabled=${this.busy} @click=${() => this.ask(r)}>${t(this.localize, "askQuestion")}</button>
      </div>
    </div>`;
  }

  private detail(r: Review): TemplateResult {
    return html`<article aria-labelledby="request-title">
      <button type="button" class="button phone" @click=${() => (this.opened = false)}><span aria-hidden="true">${document.dir === "rtl" ? "›" : "‹"}</span>${t(this.localize, "back")}</button>
      <div class="head">
        <h2 id="request-title" tabindex="-1" dir="auto">${r.name}</h2>
        ${this.chip(r)}
      </div>
      ${this.facts(r)}
      ${this.attachment(r)}
      <div class="links">
        <a href=${`/docs?doc=${encodeURIComponent(r.doc)}`}>${t(this.localize, "openDocument")}</a>
        <a href=${`/docs?review=${encodeURIComponent(r.id)}`}>${t(this.localize, "fullReview")}</a>
        ${r.record ? html`<a href=${r.record}>${t(this.localize, "openRecordLink")}</a>` : nothing}
      </div>
      ${this.steps(r)} ${this.actions(r)}
    </article>`;
  }

  private row(r: Review): TemplateResult {
    const due = this.due(r);
    const fact = this.fact(r);
    return html`<li>
      <button type="button" class="row" aria-current=${r.id === this.selected ? "true" : "false"} @click=${() => this.open(r)}>
        <span class="what">
          <strong dir="auto">${r.name}</strong>
          <small><span dir="auto">${r.by}</span>${fact ? html` · <span dir="auto">${fact}</span>` : nothing}</small>
        </span>
        ${due ? html`<span class="when ${due.soon ? "soon" : ""}">${due.text}</span>` : nothing}
      </button>
    </li>`;
  }

  override render() {
    const tabs: [Tab, string][] = [
      ["mine", t(this.localize, "tabWaiting", { count: this.lists.mine.length })],
      ["sent", t(this.localize, "tabSent")],
      ["decided", t(this.localize, "tabDecided")],
    ];
    const shown = this.lists[this.tab];
    const chosen = shown.find((r) => r.id === this.selected) ?? null;
    const label = tabs.find(([k]) => k === this.tab)![1];
    const empty: TasksKey = this.tab === "mine" ? "nothingWaiting" : this.tab === "sent" ? "nothingSent" : "nothingDecided";
    return html`<div class="page">
      <div class="top">
        <h1>${t(this.localize, "approvals")}</h1>
        <button type="button" class="button primary new" @click=${() => this.renderRoot.querySelector<OrtusApprovalsNew>("ortus-approvals-new")?.openDialog()}>${t(this.localize, "newRequest")}</button>
      </div>
      <div role="tablist" aria-label=${t(this.localize, "approvals")} @keydown=${(e: KeyboardEvent) => this.onTabKey(e)}>
        ${tabs.map(([k, text]) => html`<button type="button" role="tab" id=${`tab-${k}`} aria-controls="panel" aria-selected=${this.tab === k ? "true" : "false"} tabindex=${this.tab === k ? "0" : "-1"} @click=${() => this.choose(k)}>${text}</button>`)}
      </div>
      <div id="panel" role="tabpanel" aria-labelledby=${`tab-${this.tab}`} class="split ${this.opened && chosen ? "open" : ""}">
        ${!this.loaded
          ? nothing
          : shown.length
            ? html`<ul class="list" aria-label=${label}>
                ${shown.map((r) => this.row(r))}
              </ul>`
            : html`<p class="empty" role="status">${t(this.localize, empty)}</p>`}
        ${chosen ? this.detail(chosen) : nothing}
      </div>
      <ortus-approvals-new
        @sent=${async (e: CustomEvent<Review>) => {
          await this.load();
          this.tab = "sent";
          this.selected = e.detail.id;
          this.opened = true;
          this.reset();
        }}
      ></ortus-approvals-new>
    </div>`;
  }
}

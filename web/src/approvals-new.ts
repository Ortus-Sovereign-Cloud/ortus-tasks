// New request (board Approvals): a dialog with the kind (invoice, leave,
// purchase or other), a title, the kind's facts, an attachment from Drive,
// the approvers and a note. Sending makes a document with the title,
// shares it with each approver (comment; the route tells them), shares the
// attachment with them (view), then sends the document along a route of
// those people with the facts.
import {
  ApiError,
  LitElement,
  LocalizeController,
  call,
  controls,
  css,
  customElement,
  html,
  nothing,
  state,
} from "ortus-kit";
import { t } from "./i18n.js";
import {
  fileBadge,
  fromDateInput,
  parseAmount,
  type Facts,
  type Review,
} from "./approvals-facts.js";

type Kind = Facts["kind"];

interface Person {
  email: string;
  name: string | null;
}

interface DriveItem {
  id: string;
  name: string;
  kind: string;
  mime: string | null;
}

interface Picker {
  where: "mine" | "recent";
  path: { id: string; name: string }[];
  items: DriveItem[] | null;
  error: string;
}

const ADDRESS = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
const CURRENCIES = [
  "EUR",
  "USD",
  "GBP",
  "CHF",
  "PLN",
  "CZK",
  "HUF",
  "RON",
  "SEK",
  "NOK",
  "DKK",
  "UAH",
];

@customElement("ortus-approvals-new")
export class OrtusApprovalsNew extends LitElement {
  static override styles = [
    controls,
    css`
      dialog {
        box-sizing: border-box;
        inline-size: min(600px, calc(100vw - 32px));
        max-block-size: calc(100dvh - 32px);
        padding: 0;
        border-radius: 22px;
        border: 1px solid var(--ortus-glass-line);
        background: var(--ortus-surface);
        color: var(--ortus-text);
        box-shadow: var(--ortus-glass-shadow);
        font-family: var(--ortus-font);
      }
      dialog::backdrop {
        background: rgb(0 0 0 / 0.55);
      }
      form,
      .pick {
        display: grid;
        gap: 14px;
        padding: 26px;
      }
      h2 {
        margin: 0;
        font-size: 20px;
        font-weight: 600;
      }
      label,
      .label {
        display: grid;
        gap: 6px;
        margin: 0;
        font-size: 13px;
        font-weight: 500;
        color: var(--ortus-text-2);
      }
      fieldset {
        margin: 0;
        padding: 0;
        border: 0;
        min-inline-size: 0;
      }
      legend {
        margin-block-end: 6px;
        padding: 0;
        font-size: 13px;
        font-weight: 500;
        color: var(--ortus-text-2);
      }
      .kinds {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .kinds label {
        display: flex;
        align-items: center;
        gap: 8px;
        min-block-size: 44px;
        padding-inline: 14px;
        box-sizing: border-box;
        border-radius: 10px;
        border: 1px solid var(--ortus-line-strong);
        color: var(--ortus-text);
        font-size: 14px;
        cursor: pointer;
      }
      .kinds label:has(input:checked) {
        border-color: var(--ortus-accent);
        background: var(--ortus-accent-soft);
      }
      .kinds label:has(input:focus-visible) {
        outline: 2px solid var(--ortus-accent);
        outline-offset: 2px;
      }
      input,
      select,
      textarea {
        box-sizing: border-box;
        inline-size: 100%;
        min-block-size: 44px;
        padding-inline: 12px;
        border-radius: 10px;
        border: 1px solid var(--ortus-line-input);
        background-color: var(--ortus-field);
        color: var(--ortus-text);
        font: inherit;
        font-size: 15px;
      }
      textarea {
        padding-block: 10px;
        resize: vertical;
      }
      select:focus-visible,
      textarea:focus-visible,
      button:focus-visible {
        outline: 2px solid var(--ortus-accent);
        outline-offset: 2px;
      }
      .pair {
        display: grid;
        grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
        gap: 12px;
      }
      .pair.even {
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      }
      .file {
        display: flex;
        align-items: center;
        gap: 12px;
        padding-block: 8px;
        padding-inline: 12px;
        border-radius: 12px;
        border: 1px solid var(--ortus-line-strong);
      }
      .file span.name {
        flex: 1;
        min-inline-size: 0;
        overflow-wrap: anywhere;
        font-size: 14px;
      }
      .badge {
        flex: none;
        min-inline-size: 36px;
        color: var(--ortus-accent);
        font-size: 12px;
        font-weight: 600;
      }
      .badge.pdf {
        color: var(--ortus-red);
      }
      .badge.sheet {
        color: var(--ortus-teal);
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .chips li {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding-inline: 12px 4px;
        border-radius: 999px;
        background: var(--ortus-current);
        font-size: 14px;
      }
      .chips button {
        inline-size: 44px;
        block-size: 44px;
        border: 0;
        border-radius: 50%;
        background: none;
        color: var(--ortus-text-2);
        font: inherit;
        font-size: 18px;
        cursor: pointer;
      }
      .suggest {
        display: grid;
        gap: 2px;
        margin: 0;
        padding: 4px;
        list-style: none;
        border-radius: 12px;
        border: 1px solid var(--ortus-line);
        background: var(--ortus-bg);
      }
      .suggest button,
      .pick li button {
        display: flex;
        align-items: center;
        gap: 10px;
        inline-size: 100%;
        min-block-size: 44px;
        padding-block: 6px;
        padding-inline: 12px;
        border: 0;
        border-radius: 10px;
        background: none;
        color: var(--ortus-text);
        font: inherit;
        font-size: 14px;
        text-align: start;
        cursor: pointer;
      }
      .suggest button:hover,
      .pick li button:hover {
        background: var(--ortus-current);
      }
      .suggest small {
        color: var(--ortus-text-3);
      }
      .hint {
        margin: 0;
        font-size: 13px;
        color: var(--ortus-text-3);
      }
      .row {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        justify-content: flex-end;
      }
      .button {
        block-size: 44px;
        font-size: 14px;
      }
      .row .grow {
        flex: 1;
      }
      .error {
        margin: 0;
      }
      .pick ul {
        display: grid;
        gap: 2px;
        max-block-size: 320px;
        margin: 0;
        padding: 0;
        overflow-y: auto;
        list-style: none;
      }
      .pick .where {
        display: flex;
        gap: 6px;
      }
      .pick .where .button[aria-pressed="true"] {
        border-color: var(--ortus-accent);
        background: var(--ortus-accent-soft);
      }
      .quiet {
        margin: 0;
        color: var(--ortus-text-3);
      }
      @media (max-width: 720px) {
        form,
        .pick {
          padding: 18px;
        }
        .pair,
        .pair.even {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ];

  private readonly localize = new LocalizeController(this);
  @state() private kind: Kind = "invoice";
  @state() private heading = "";
  @state() private amount = "";
  @state() private currency = "EUR";
  @state() private costCode = "";
  @state() private supplier = "";
  @state() private from = "";
  @state() private to = "";
  @state() private file: { id: string; name: string } | null = null;
  @state() private people: Person[] = [];
  @state() private typing = "";
  @state() private suggestions: Person[] = [];
  @state() private note = "";
  @state() private error = "";
  @state() private busy = false;
  @state() private picker: Picker | null = null;
  /** The document made by a send that failed later: a retry reuses it. */
  private made: string | null = null;
  private suggestTimer = 0;

  /** Opens the dialog with an empty form. */
  openDialog(): void {
    this.kind = "invoice";
    this.heading = "";
    this.amount = "";
    this.currency = "EUR";
    this.costCode = "";
    this.supplier = "";
    this.from = "";
    this.to = "";
    this.file = null;
    this.people = [];
    this.typing = "";
    this.suggestions = [];
    this.note = "";
    this.error = "";
    this.made = null;
    this.renderRoot.querySelector<HTMLDialogElement>("dialog.new")?.showModal();
  }

  private close(): void {
    this.renderRoot.querySelector<HTMLDialogElement>("dialog.new")?.close();
  }

  // --- Approvers ---

  private addPerson(p: Person): void {
    const email = p.email.trim().toLowerCase();
    if (!this.people.some((x) => x.email === email))
      this.people = [...this.people, { email, name: p.name }];
    this.typing = "";
    this.suggestions = [];
    const input = this.renderRoot.querySelector<HTMLInputElement>("#approver");
    if (input) {
      input.value = "";
      input.focus();
    }
  }

  /** What is typed, as an approver, when it is an address. */
  private takeTyped(): boolean {
    const typed = this.typing.trim().replace(/[,;]$/, "");
    if (!typed) return true;
    if (!ADDRESS.test(typed)) {
      this.error = t(this.localize, "badAddress", { address: typed });
      return false;
    }
    this.addPerson({ email: typed, name: null });
    return true;
  }

  private onApproverKey(e: KeyboardEvent): void {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      const first = this.suggestions[0];
      if (first && !ADDRESS.test(this.typing.trim())) this.addPerson(first);
      else if (this.takeTyped()) this.error = "";
    } else if (e.key === "Backspace" && !this.typing && this.people.length) {
      this.people = this.people.slice(0, -1);
    }
  }

  private onApproverInput(e: Event): void {
    this.typing = (e.target as HTMLInputElement).value;
    window.clearTimeout(this.suggestTimer);
    this.suggestTimer = window.setTimeout(() => void this.suggest(), 150);
  }

  /** Colleagues matching what is typed (the people app's directory). */
  private async suggest(): Promise<void> {
    const q = this.typing.trim();
    if (!q) {
      this.suggestions = [];
      return;
    }
    const found = await call<{ people: { name: string; email: string }[] }>(
      "GET",
      `/people/directory?q=${encodeURIComponent(q)}`,
    )
      .then((r) => r.people)
      .catch(() => []);
    if (q !== this.typing.trim()) return;
    const taken = new Set(this.people.map((p) => p.email));
    this.suggestions = found
      .map((p) => ({ email: p.email.toLowerCase(), name: p.name || null }))
      .filter((p) => !taken.has(p.email))
      .slice(0, 6);
  }

  // --- The Drive picker ---

  private async openDrive(
    where: Picker["where"],
    path: { id: string; name: string }[] = [],
  ): Promise<void> {
    this.picker = { where, path, items: null, error: "" };
    await this.updateComplete;
    const dialog =
      this.renderRoot.querySelector<HTMLDialogElement>("dialog.picker");
    if (dialog && !dialog.open) dialog.showModal();
    const parent = path[path.length - 1]?.id;
    try {
      const r = await call<{ items: DriveItem[] }>(
        "GET",
        where === "recent"
          ? "/drive/special?which=recent"
          : `/drive/items${parent ? `?parent=${encodeURIComponent(parent)}` : ""}`,
      );
      if (this.picker) this.picker = { ...this.picker, items: r.items };
    } catch (e) {
      if (this.picker)
        this.picker = {
          ...this.picker,
          items: [],
          error:
            e instanceof ApiError
              ? e.message
              : t(this.localize, "failedTryAgain"),
        };
    }
  }

  private closeDrive(): void {
    this.renderRoot.querySelector<HTMLDialogElement>("dialog.picker")?.close();
    this.picker = null;
  }

  private pickFile(item: DriveItem): void {
    this.file = { id: item.id, name: item.name };
    this.closeDrive();
  }

  // --- Sending ---

  private facts(): Facts | string {
    const facts: Facts = { kind: this.kind };
    if (this.kind === "invoice" || this.kind === "purchase") {
      if (this.amount.trim()) {
        const cents = parseAmount(this.amount, this.currency);
        if (cents === null) return t(this.localize, "badAmount");
        facts.amount = cents;
        facts.currency = this.currency;
      }
      if (this.costCode.trim()) facts.cost_code = this.costCode.trim();
      if (this.supplier.trim()) facts.supplier = this.supplier.trim();
    }
    if (this.kind === "leave") {
      const from = fromDateInput(this.from);
      const to = fromDateInput(this.to);
      if (from === null || to === null) return t(this.localize, "needDates");
      if (to < from) return t(this.localize, "datesOrder");
      facts.from = from;
      facts.to = to;
    }
    if (this.file) {
      facts.attachment = this.file.id;
      facts.attachment_name = this.file.name;
    }
    return facts;
  }

  private async send(e: Event): Promise<void> {
    e.preventDefault();
    if (this.busy) return;
    this.error = "";
    const name = this.heading.trim();
    if (!name) {
      this.error = t(this.localize, "needTitle");
      return;
    }
    const facts = this.facts();
    if (typeof facts === "string") {
      this.error = facts;
      return;
    }
    if (!this.takeTyped()) return;
    if (!this.people.length) {
      this.error = t(this.localize, "needApprover");
      return;
    }
    this.busy = true;
    try {
      // One after another: the document, its shares, the attachment's,
      // then the route.
      if (!this.made) {
        const doc = await call<{ id: string }>("POST", "/docs/documents", {
          parent: "",
          name,
        });
        this.made = doc.id;
      }
      const doc = this.made;
      for (const p of this.people) {
        await call("POST", `/drive/items/${encodeURIComponent(doc)}/shares`, {
          email: p.email,
          role: "comment",
          notify: false,
        });
      }
      if (this.file) {
        for (const p of this.people) {
          await call(
            "POST",
            `/drive/items/${encodeURIComponent(this.file.id)}/shares`,
            {
              email: p.email,
              role: "view",
              notify: false,
            },
          );
        }
      }
      const review = await call<Review>(
        "POST",
        `/docs/documents/${encodeURIComponent(doc)}/reviews`,
        {
          steps: this.people.map((p) => ({
            email: p.email,
            title: "",
            dueAt: null,
            kind: "approve",
          })),
          note: this.note.trim(),
          facts,
        },
      );
      this.made = null;
      this.close();
      this.dispatchEvent(
        new CustomEvent<Review>("sent", { detail: { ...review, name } }),
      );
    } catch (err) {
      this.error =
        err instanceof ApiError
          ? err.message
          : t(this.localize, "failedTryAgain");
    } finally {
      this.busy = false;
    }
  }

  // --- Drawing ---

  private kindFields() {
    if (this.kind === "invoice" || this.kind === "purchase")
      return html`<div class="pair">
          <label
            >${t(this.localize, "amount")}
            <input
              id="amount"
              inputmode="decimal"
              autocomplete="off"
              .value=${this.amount}
              @input=${(e: Event) =>
                (this.amount = (e.target as HTMLInputElement).value)}
          /></label>
          <label
            >${t(this.localize, "currency")}
            <select
              @change=${(e: Event) =>
                (this.currency = (e.target as HTMLSelectElement).value)}
            >
              ${CURRENCIES.map(
                (c) =>
                  html`<option value=${c} ?selected=${c === this.currency}>
                    ${c}
                  </option>`,
              )}
            </select></label
          >
        </div>
        <div class="pair even">
          <label
            >${t(this.localize, "costCode")}
            <input
              autocomplete="off"
              .value=${this.costCode}
              @input=${(e: Event) =>
                (this.costCode = (e.target as HTMLInputElement).value)}
          /></label>
          <label
            >${t(this.localize, "supplier")}
            <input
              autocomplete="organization"
              .value=${this.supplier}
              @input=${(e: Event) =>
                (this.supplier = (e.target as HTMLInputElement).value)}
          /></label>
        </div>`;
    if (this.kind === "leave")
      return html`<div class="pair even">
        <label
          >${t(this.localize, "fromDate")}
          <input
            type="date"
            .value=${this.from}
            @input=${(e: Event) =>
              (this.from = (e.target as HTMLInputElement).value)}
        /></label>
        <label
          >${t(this.localize, "toDate")}
          <input
            type="date"
            .value=${this.to}
            @input=${(e: Event) =>
              (this.to = (e.target as HTMLInputElement).value)}
        /></label>
      </div>`;
    return nothing;
  }

  private renderPicker(p: Picker) {
    const up = p.path.length ? p.path.slice(0, -1) : null;
    return html`<div class="pick">
      <h2 id="drive-title">
        ${t(this.localize, "chooseFromDrive")}${p.path.length
          ? html` · <span dir="auto">${p.path[p.path.length - 1]!.name}</span>`
          : nothing}
      </h2>
      <div class="where">
        <button
          type="button"
          class="button"
          aria-pressed=${p.where === "mine" ? "true" : "false"}
          @click=${() => this.openDrive("mine")}
        >
          ${t(this.localize, "driveMine")}
        </button>
        <button
          type="button"
          class="button"
          aria-pressed=${p.where === "recent" ? "true" : "false"}
          @click=${() => this.openDrive("recent")}
        >
          ${t(this.localize, "driveRecent")}
        </button>
      </div>
      ${p.items === null
        ? html`<p class="quiet" role="status">
            ${t(this.localize, "loading")}
          </p>`
        : p.items.length
          ? html`<ul aria-labelledby="drive-title">
              ${p.items.map((item) => {
                const folder = item.kind === "folder";
                const badge = fileBadge(item.name);
                return html`<li>
                  <button
                    type="button"
                    @click=${() =>
                      folder
                        ? this.openDrive("mine", [
                            ...(p.where === "mine" ? p.path : []),
                            { id: item.id, name: item.name },
                          ])
                        : this.pickFile(item)}
                  >
                    <span class="badge ${folder ? "" : badge.tone}"
                      >${folder ? t(this.localize, "folder") : badge.text}</span
                    >
                    <span dir="auto">${item.name}</span>
                  </button>
                </li>`;
              })}
            </ul>`
          : html`<p class="quiet">${t(this.localize, "driveEmpty")}</p>`}
      ${p.error ? html`<p class="error" role="alert">${p.error}</p>` : nothing}
      <div class="row">
        ${up && p.where === "mine"
          ? html`<button
              type="button"
              class="button"
              @click=${() => this.openDrive("mine", up)}
            >
              ${t(this.localize, "driveUp")}
            </button>`
          : nothing}
        <span class="grow"></span>
        <button type="button" class="button" @click=${() => this.closeDrive()}>
          ${t(this.localize, "cancel")}
        </button>
      </div>
    </div>`;
  }

  override render() {
    const kinds: [Kind, string][] = [
      ["invoice", t(this.localize, "kindInvoice")],
      ["leave", t(this.localize, "kindLeave")],
      ["purchase", t(this.localize, "kindPurchase")],
      ["other", t(this.localize, "kindOther")],
    ];
    const badge = this.file ? fileBadge(this.file.name) : null;
    return html`<dialog class="new" aria-labelledby="new-title">
        <form @submit=${(e: Event) => this.send(e)} novalidate>
          <h2 id="new-title">${t(this.localize, "newRequest")}</h2>
          <fieldset>
            <legend>${t(this.localize, "requestKind")}</legend>
            <div class="kinds">
              ${kinds.map(
                ([k, text]) =>
                  html`<label
                    ><input
                      type="radio"
                      name="kind"
                      value=${k}
                      .checked=${this.kind === k}
                      @change=${() => (this.kind = k)}
                    />${text}</label
                  >`,
              )}
            </div>
          </fieldset>
          <label
            >${t(this.localize, "title")}
            <input
              id="request-title"
              autocomplete="off"
              required
              .value=${this.heading}
              @input=${(e: Event) =>
                (this.heading = (e.target as HTMLInputElement).value)}
          /></label>
          ${this.kindFields()}
          <div class="label" role="group" aria-labelledby="attachment-label">
            <span id="attachment-label">${t(this.localize, "attachment")}</span>
            ${this.file && badge
              ? html`<div class="file">
                  <span class="badge ${badge.tone}" aria-hidden="true"
                    >${badge.text}</span
                  >
                  <span class="name" dir="auto">${this.file.name}</span>
                  <button
                    type="button"
                    class="button"
                    @click=${() => (this.file = null)}
                  >
                    ${t(this.localize, "removeAttachment")}
                  </button>
                </div>`
              : html`<div>
                  <button
                    type="button"
                    class="button"
                    @click=${() => this.openDrive("mine")}
                  >
                    ${t(this.localize, "chooseFromDrive")}
                  </button>
                </div>`}
          </div>
          <div class="label">
            <label for="approver">${t(this.localize, "approvers")}</label>
            ${this.people.length
              ? html`<ul
                  class="chips"
                  aria-label=${t(this.localize, "approvers")}
                >
                  ${this.people.map(
                    (p) =>
                      html`<li>
                        <span dir="auto">${p.name ?? p.email}</span
                        ><button
                          type="button"
                          aria-label=${t(this.localize, "removePerson", {
                            name: p.name ?? p.email,
                          })}
                          @click=${() =>
                            (this.people = this.people.filter(
                              (x) => x.email !== p.email,
                            ))}
                        >
                          ×
                        </button>
                      </li>`,
                  )}
                </ul>`
              : nothing}
            <input
              id="approver"
              type="email"
              autocomplete="off"
              aria-describedby="approver-hint"
              .value=${this.typing}
              @input=${(e: Event) => this.onApproverInput(e)}
              @keydown=${(e: KeyboardEvent) => this.onApproverKey(e)}
            />
            <p class="hint" id="approver-hint">
              ${t(this.localize, "approverHint")}
            </p>
            ${this.suggestions.length
              ? html`<ul
                  class="suggest"
                  aria-label=${t(this.localize, "suggestions")}
                >
                  ${this.suggestions.map(
                    (p) =>
                      html`<li>
                        <button type="button" @click=${() => this.addPerson(p)}>
                          <span dir="auto">${p.name ?? p.email}</span>
                          <small>${p.email}</small>
                        </button>
                      </li>`,
                  )}
                </ul>`
              : nothing}
          </div>
          <label
            >${t(this.localize, "noteOptional")}
            <textarea
              rows="3"
              .value=${this.note}
              @input=${(e: Event) =>
                (this.note = (e.target as HTMLTextAreaElement).value)}
            ></textarea>
          </label>
          ${this.error
            ? html`<p class="error" role="alert">${this.error}</p>`
            : nothing}
          <div class="row">
            <button type="button" class="button" @click=${() => this.close()}>
              ${t(this.localize, "cancel")}
            </button>
            <button class="button primary" ?disabled=${this.busy}>
              ${t(this.localize, "sendRequest")}
            </button>
          </div>
        </form>
      </dialog>
      <dialog
        class="picker"
        aria-labelledby="drive-title"
        @close=${() => (this.picker = null)}
      >
        ${this.picker ? this.renderPicker(this.picker) : nothing}
      </dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "ortus-approvals-new": OrtusApprovalsNew;
  }
}

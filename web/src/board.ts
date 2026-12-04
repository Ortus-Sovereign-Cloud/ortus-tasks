// Tasks (board WebTasks): a project's board in four columns, its list,
// a timeline by due time, and one's own tasks; a task opens in a dialog
// with its notes, who does it, when it is due, its labels, its checklist
// and its comments. Cards move by mouse, or on the board by keyboard:
// Space picks a card up, the arrows carry it, Space drops it, Escape
// puts it back; a live region says each step.
import { ApiError, LitElement, LocalizeController, call, controls, css, customElement, html, nothing, repeat, state, type TemplateResult } from "ortus-kit";
import { t } from "./i18n.js";
import type { TasksKey } from "./locales/en.js";

type Column = "todo" | "doing" | "waiting" | "done";
type View = "board" | "list" | "timeline" | "mine";
type DueFilter = "" | "week" | "overdue";

interface Label {
  id: string;
  name: string;
  colour: string;
}

interface Task {
  id: string;
  project: string;
  projectName?: string;
  title: string;
  notes: string;
  assignee: string | null;
  dueAt: number | null;
  state: Column;
  createdAt?: number;
  doneAt?: number | null;
  doneBy?: string | null;
  checked?: [number, number];
  checks?: { n: number; text: string; done: boolean }[];
  labels?: Label[];
  comments?: number;
  lastCommenter?: string | null;
  lastCommenterId?: string | null;
  people?: Record<string, { name: string; email: string }>;
  source?: string | null;
}

interface Comment {
  id: string;
  author: string;
  authorName: string | null;
  text: string;
  createdAt: number;
}

interface Project {
  id: string;
  name: string;
  owner: string;
  me: string;
  members: string[];
  labels: Label[];
  tasks: Task[];
  people: Record<string, { name: string; email: string }>;
}

/** The board's columns; "waiting" is shown as Review (the server's state stays). */
const COLUMNS: [Column, TasksKey][] = [
  ["todo", "todo"],
  ["doing", "doing"],
  ["waiting", "waiting"],
  ["done", "done"],
];

/** Label colours: the server's palette, each drawn by a class. */
const PALETTE: [string, TasksKey][] = [
  ["teal", "colourTeal"],
  ["orange", "colourOrange"],
  ["blue", "colourBlue"],
  ["lime", "colourLime"],
  ["red", "colourRed"],
  ["violet", "colourViolet"],
];

/** Done shows this many cards until "Show all". */
const DONE_SHOWN = 3;

function tone(text: string): number {
  let h = 0;
  for (const c of text) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % PALETTE.length;
}

function initials(name: string): string {
  const w = name.split(/[\s@.]+/).filter(Boolean);
  return ((w[0]?.[0] ?? "?") + (w.length > 1 ? (w[1]?.[0] ?? "") : "")).toUpperCase();
}

function firstName(name: string): string {
  return name.split(/[\s@]+/).filter(Boolean)[0] ?? name;
}

function lang(): string {
  return document.documentElement.lang || "en";
}

function dayStart(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** A day near now as a weekday ("Tue"), further off as a date ("4 Dec"). */
function dayWord(ms: number): string {
  const days = Math.abs(Math.round((dayStart(ms) - dayStart(Date.now())) / 86_400_000));
  return new Intl.DateTimeFormat(lang(), days < 7 ? { weekday: "short" } : { day: "numeric", month: "short" }).format(new Date(ms));
}

/** "Today", "Fri", "Overdue 1 day", a date further off; and how urgent it is. */
function dueText(localize: LocalizeController, due: number, done: boolean): { text: string; kind: "" | "soon" | "late" } {
  const days = Math.round((dayStart(due) - dayStart(Date.now())) / 86_400_000);
  if (!done && days < 0) return { text: t(localize, "overdue", { count: -days }), kind: "late" };
  if (days === 0) return { text: t(localize, "today"), kind: done ? "" : "soon" };
  if (days === 1) return { text: t(localize, "tomorrow"), kind: "" };
  if (days > 1 && days < 7) return { text: new Intl.DateTimeFormat(lang(), { weekday: "short" }).format(new Date(due)), kind: "" };
  return { text: new Intl.DateTimeFormat(lang(), { day: "numeric", month: "short" }).format(new Date(due)), kind: "" };
}

function toLocalInput(ms: number | null): string {
  if (!ms) return "";
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

/** Monday 00:00 of this week, and the Monday after. */
function thisWeek(): [number, number] {
  const today = dayStart(Date.now());
  const back = (new Date(today).getDay() + 6) % 7;
  const start = new Date(today);
  start.setDate(start.getDate() - back);
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  return [start.getTime(), end.getTime()];
}

@customElement("ortus-tasks-board")
export class OrtusTasksBoard extends LitElement {
  static override styles = [
    controls,
    css`
      :host {
        display: block;
        min-block-size: var(--ortus-screen, 100vh);
        color: var(--ortus-text);
        font-family: var(--ortus-font);
      }
      .page {
        display: flex;
        flex-direction: column;
        gap: 18px;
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
      .top h1 {
        margin: 0;
        font-size: 30px;
        font-weight: 600;
        letter-spacing: -0.02em;
        overflow-wrap: anywhere;
      }
      .top .open {
        font-size: 14px;
        color: var(--ortus-text-3);
      }
      .top .new {
        margin-inline-start: auto;
        block-size: 44px;
      }
      .bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 12px 16px;
      }
      .crumbs {
        display: flex;
        align-items: center;
        gap: 10px;
        font-size: 14px;
        color: var(--ortus-text-3);
      }
      .crumbs select {
        block-size: 40px;
        padding-inline-start: 10px;
        border-radius: 10px;
        border: 1px solid var(--ortus-line-input);
        background-color: var(--ortus-field);
        color: var(--ortus-text);
        font: inherit;
        font-weight: 600;
      }
      .tabs {
        display: flex;
        gap: 4px;
        padding: 4px;
        border-radius: 12px;
        border: 1px solid var(--ortus-line);
        background: var(--ortus-surface);
      }
      .tabs button {
        padding-block: 6px;
        padding-inline: 14px;
        border: 0;
        border-radius: 8px;
        background: none;
        color: var(--ortus-text-3);
        font: inherit;
        font-size: 14px;
        font-weight: 600;
        cursor: pointer;
      }
      .tabs button[aria-selected="true"] {
        background: var(--ortus-current);
        color: var(--ortus-text);
      }
      .tabs button:focus-visible {
        outline: 2px solid var(--ortus-accent);
      }
      .filters {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 10px;
        margin: 0;
        padding: 0;
        border: 0;
      }
      .filters label {
        display: flex;
        flex-direction: column;
        gap: 4px;
        margin: 0;
        font-size: 13px;
        font-weight: 400;
        color: var(--ortus-text-3);
      }
      .filters select,
      .pick-colour {
        block-size: 40px;
        padding-inline-start: 10px;
        border-radius: 10px;
        border: 1px solid var(--ortus-line-input);
        background-color: var(--ortus-field);
        color: var(--ortus-text);
        font: inherit;
        font-size: 14px;
      }
      .columns {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 14px;
        align-items: start;
      }
      .column {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 12px;
        border-radius: 14px;
        border: 1px solid var(--ortus-line);
        background: var(--ortus-field);
        min-inline-size: 0;
      }
      .column h2 {
        margin-block: 4px 2px;
        margin-inline: 4px;
        font-size: 13px;
        font-weight: 600;
        color: var(--ortus-text-2);
      }
      .card {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 12px;
        border-radius: 12px;
        border: 1px solid var(--ortus-line);
        background: var(--ortus-surface);
        color: inherit;
        font: inherit;
        text-align: start;
        cursor: pointer;
        transition:
          transform calc(120ms * var(--ortus-motion, 1)),
          box-shadow calc(120ms * var(--ortus-motion, 1));
      }
      .card:hover {
        border-color: var(--ortus-line-strong);
      }
      .card:focus-visible {
        outline: 2px solid var(--ortus-accent);
        outline-offset: 2px;
      }
      /* Being moved: raised, tilted, edged in the accent. */
      .card.moving {
        background: var(--ortus-current);
        border-color: var(--ortus-accent);
        transform: rotate(-2deg);
        box-shadow: 0 18px 40px rgb(0 0 0 / 0.5);
      }
      .card .title {
        font-size: 14px;
        font-weight: 500;
        overflow-wrap: anywhere;
      }
      .card.finished .title {
        text-decoration: line-through;
        text-decoration-color: var(--ortus-text-4);
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .chip {
        padding-block: 2px;
        padding-inline: 8px;
        border-radius: 6px;
        font-size: 13px;
        line-height: 1.35;
      }
      /* Label colours: a light tint of a token on 12% of it (violet has
         no token of its own). */
      .c-teal {
        color: color-mix(in srgb, var(--ortus-teal) 45%, white);
        background: color-mix(in srgb, var(--ortus-teal) 12%, transparent);
      }
      .c-orange {
        color: color-mix(in srgb, var(--ortus-orange) 45%, white);
        background: color-mix(in srgb, var(--ortus-orange) 12%, transparent);
      }
      .c-blue {
        color: var(--ortus-accent-text);
        background: color-mix(in srgb, var(--ortus-accent) 14%, transparent);
      }
      .c-lime {
        color: color-mix(in srgb, var(--ortus-lime) 55%, white);
        background: color-mix(in srgb, var(--ortus-lime) 12%, transparent);
      }
      .c-red {
        color: color-mix(in srgb, var(--ortus-red) 45%, white);
        background: color-mix(in srgb, var(--ortus-red) 12%, transparent);
      }
      .c-violet {
        color: #e3c8ff;
        background: rgb(190 140 255 / 0.14);
      }
      .meta {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        font-size: 13px;
        color: var(--ortus-text-3);
      }
      .meta .end {
        display: flex;
        gap: 8px;
        margin-inline-start: auto;
      }
      .avatar {
        display: grid;
        place-items: center;
        flex: none;
        inline-size: 24px;
        block-size: 24px;
        border-radius: 50%;
        font-size: 10px;
        font-weight: 600;
      }
      .t-0 {
        background: #16302d;
        color: #a6efe7;
      }
      .t-1 {
        background: #3a2a1c;
        color: #ffd2a8;
      }
      .t-2 {
        background: #2b3352;
        color: #dfe5ff;
      }
      .t-3 {
        background: #27301a;
        color: #e2f7b5;
      }
      .t-4 {
        background: #3a1f1d;
        color: #ffc2bb;
      }
      .t-5 {
        background: #2d1f3a;
        color: #e3c8ff;
      }
      .due {
        padding-block: 1px;
        padding-inline: 6px;
        border-radius: 6px;
        border: 1px solid var(--ortus-line-input);
      }
      .due.soon {
        color: var(--ortus-orange);
      }
      .due.late {
        border-color: color-mix(in srgb, var(--ortus-red) 35%, transparent);
        color: var(--ortus-red);
      }
      .done-by {
        font-size: 13px;
        color: var(--ortus-lime);
      }
      .drop {
        display: grid;
        place-items: center;
        min-block-size: 92px;
        border-radius: 12px;
        border: 2px dashed color-mix(in srgb, var(--ortus-accent) 40%, transparent);
        background: color-mix(in srgb, var(--ortus-accent) 6%, transparent);
        color: var(--ortus-text-3);
        font-size: 13px;
      }
      .more {
        align-self: flex-start;
        block-size: 36px;
        padding-inline: 10px;
        border: 0;
        border-radius: 8px;
        background: none;
        color: var(--ortus-accent);
        font: inherit;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
      }
      .more:focus-visible {
        outline: 2px solid var(--ortus-accent);
      }
      .hint {
        margin: 0;
        font-size: 13px;
        color: var(--ortus-text-3);
      }
      .sr {
        position: absolute;
        inline-size: 1px;
        block-size: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
      }
      .soon {
        color: var(--ortus-orange);
      }
      .late {
        color: var(--ortus-red);
      }
      table {
        inline-size: 100%;
        border-collapse: collapse;
        font-size: 14px;
      }
      th,
      td {
        padding-block: 12px;
        padding-inline: 12px;
        border-block-end: 1px solid var(--ortus-line);
        text-align: start;
      }
      th {
        color: var(--ortus-text-3);
        font-weight: 500;
      }
      button.link {
        border: 0;
        background: none;
        color: var(--ortus-text);
        font: inherit;
        font-weight: 600;
        cursor: pointer;
        padding: 0;
        text-align: start;
      }
      button.link:focus-visible {
        outline: 2px solid var(--ortus-accent);
      }
      .timeline {
        display: grid;
        gap: 8px;
      }
      .days,
      .lane {
        display: grid;
        grid-template-columns: 260px repeat(14, minmax(0, 1fr));
        align-items: center;
        gap: 2px;
        font-size: 13px;
      }
      .days span {
        color: var(--ortus-text-3);
        text-align: center;
      }
      .days span.now {
        color: var(--ortus-accent);
        font-weight: 600;
      }
      .lane > button {
        justify-self: start;
      }
      .bar-line {
        block-size: 26px;
        border-radius: 8px;
        background: color-mix(in srgb, var(--ortus-accent) 70%, transparent);
      }
      .bar-line.late {
        background: color-mix(in srgb, var(--ortus-red) 70%, transparent);
      }
      .bar-line.done {
        background: color-mix(in srgb, var(--ortus-teal) 60%, transparent);
      }
      .empty {
        display: grid;
        gap: 12px;
        justify-items: start;
        max-inline-size: 520px;
        margin: 64px;
      }
      .empty h1 {
        margin: 0;
        font-size: 24px;
      }
      .empty p {
        margin: 0;
        color: var(--ortus-text-3);
      }
      dialog {
        inline-size: min(560px, 94vw);
        padding: 0;
        border-radius: 22px;
        border: 1px solid var(--ortus-line-strong);
        background: var(--ortus-surface);
        color: var(--ortus-text);
      }
      dialog::backdrop {
        background: rgb(0 0 0 / 0.55);
      }
      dialog form {
        display: grid;
        gap: 14px;
        padding: 26px;
      }
      dialog h2 {
        margin: 0;
        font-size: 20px;
      }
      label.field {
        display: grid;
        gap: 6px;
        font-size: 13px;
        color: var(--ortus-text-2);
      }
      fieldset.field {
        display: grid;
        gap: 10px;
        margin: 0;
        padding-block: 10px 14px;
        padding-inline: 14px;
        border-radius: 12px;
        border: 1px solid var(--ortus-line);
        font-size: 13px;
        color: var(--ortus-text-2);
      }
      .pair {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
      }
      textarea {
        font: inherit;
      }
      textarea.input,
      select.input {
        box-sizing: border-box;
        inline-size: 100%;
        padding-block: 10px;
        padding-inline: 12px;
        border-radius: 10px;
        border: 1px solid var(--ortus-line-input);
        background-color: var(--ortus-field);
        color: var(--ortus-text);
        font-size: 15px;
      }
      select.input {
        block-size: 44px;
        padding-block: 0;
      }
      textarea.input:focus-visible,
      select.input:focus-visible,
      .filters select:focus-visible,
      .crumbs select:focus-visible,
      .pick-colour:focus-visible {
        outline: 2px solid var(--ortus-accent);
        outline-offset: 2px;
      }
      .new-label {
        min-inline-size: 10em;
      }
      .checks {
        display: grid;
        gap: 8px;
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .checks label {
        display: flex;
        gap: 10px;
        align-items: center;
        margin: 0;
        font-size: 14px;
      }
      .checks input[type="checkbox"] {
        flex: none;
        inline-size: 18px;
        block-size: 18px;
        margin: 0;
        padding: 0;
        accent-color: var(--ortus-accent);
      }
      .checks .done {
        text-decoration: line-through;
        color: var(--ortus-text-3);
      }
      .label-pick {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      .label-pick label {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        margin: 0;
        min-block-size: 32px;
        cursor: pointer;
      }
      .thread {
        display: grid;
        gap: 12px;
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .thread li {
        display: grid;
        gap: 2px;
      }
      .thread .who {
        font-size: 13px;
        font-weight: 600;
        color: var(--ortus-text);
      }
      .thread time {
        font-weight: 400;
        color: var(--ortus-text-3);
      }
      .thread p {
        margin: 0;
        font-size: 14px;
        color: var(--ortus-text);
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      .muted {
        margin: 0;
        color: var(--ortus-text-3);
      }
      .row {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
      }
      .row .grow {
        flex: 1;
        min-inline-size: 0;
      }
      .error {
        margin: 0;
        color: var(--ortus-red);
        font-size: 14px;
      }
      .from {
        font-size: 13px;
      }
      .from a {
        color: var(--ortus-accent);
      }
      .scroll {
        overflow-x: auto;
      }
      /* A phone-sized screen: the toolbar wraps, the board's columns scroll
         sideways one at a time, tables and the timeline scroll in their box. */
      @media (max-width: 720px) {
        .page {
          gap: 14px;
          padding-block: 16px 28px;
          padding-inline: 12px;
        }
        .top h1 {
          font-size: 24px;
        }
        .tabs {
          max-inline-size: 100%;
          overflow-x: auto;
        }
        .tabs button {
          flex: none;
          min-block-size: 44px;
        }
        .button,
        .crumbs select,
        .filters select,
        .pick-colour,
        .more {
          block-size: 44px;
        }
        .crumbs {
          max-inline-size: 100%;
        }
        .crumbs select {
          max-inline-size: 70vw;
        }
        .filters {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          inline-size: 100%;
        }
        .filters select {
          inline-size: 100%;
        }
        .columns {
          grid-template-columns: none;
          grid-auto-flow: column;
          grid-auto-columns: calc(100% - 40px);
          gap: 12px;
          overflow-x: auto;
          scroll-snap-type: inline mandatory;
        }
        .column {
          scroll-snap-align: start;
        }
        .card {
          min-block-size: 44px;
        }
        table {
          inline-size: max-content;
          min-inline-size: 100%;
        }
        td button.link {
          min-block-size: 44px;
        }
        .timeline {
          overflow-x: auto;
        }
        .days,
        .lane {
          grid-template-columns: 150px repeat(14, 28px);
        }
        .lane > button {
          min-block-size: 44px;
          overflow-wrap: anywhere;
        }
        .label-pick label {
          min-block-size: 44px;
        }
        .empty {
          margin: 24px;
        }
        dialog {
          max-inline-size: calc(100vw - 16px);
        }
        dialog form {
          padding: 18px;
        }
        dialog select {
          block-size: 44px;
        }
        .pair {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ];

  private readonly localize = new LocalizeController(this);
  @state() private projects: { id: string; name: string }[] = [];
  @state() private project: Project | null = null;
  @state() private mine: Task[] = [];
  @state() private openCount = 0;
  @state() private view: View = "board";
  @state() private editing: Task | null = null;
  @state() private creating = false;
  @state() private error = "";
  @state() private loaded = false;
  // Filters (client side) and the Done column opened in full.
  @state() private filterWho = "";
  @state() private filterLabel = "";
  @state() private filterDue: DueFilter = "";
  @state() private doneOpen = false;
  // A card on the move: by mouse (dragging) or by keyboard (lifted), and
  // where it would land (the dashed placeholder).
  @state() private dragging: string | null = null;
  @state() private lifted: { id: string; from: Column; col: Column; index: number } | null = null;
  @state() private target: { col: Column; before: string | null } | null = null;
  @state() private announcement = "";
  // The task dialog: the labels picked and the comments.
  @state() private chosen: { name: string; colour: string }[] = [];
  @state() private comments: Comment[] = [];

  override connectedCallback(): void {
    super.connectedCallback();
    void this.load();
  }

  private params(): URLSearchParams {
    return new URLSearchParams(location.search);
  }

  private async load(): Promise<void> {
    try {
      const r = await call<{ projects: { id: string; name: string }[]; mine: number }>("GET", "/tasks/projects");
      this.projects = r.projects;
      this.openCount = r.mine;
      const p = this.params();
      if (p.get("view") === "mine") this.view = "mine";
      const task = p.get("task");
      if (task) {
        const one = await call<Task>("GET", `/tasks/tasks/${encodeURIComponent(task)}`);
        await this.openProject(one.project);
        this.showTask(one);
      } else {
        const id = p.get("project") ?? r.projects[0]?.id;
        if (id) await this.openProject(id);
      }
      if (this.view === "mine") await this.loadMine();
    } catch (e) {
      this.error = e instanceof ApiError ? e.message : String(e);
    } finally {
      this.loaded = true;
    }
  }

  private async openProject(id: string): Promise<void> {
    const changed = this.project?.id !== id;
    this.project = await call<Project>("GET", `/tasks/projects/${encodeURIComponent(id)}`);
    if (changed) {
      this.filterWho = "";
      this.filterLabel = "";
      this.doneOpen = false;
    }
    const url = new URL(location.href);
    url.searchParams.set("project", id);
    url.searchParams.delete("task");
    history.replaceState(null, "", url);
  }

  private async loadMine(): Promise<void> {
    this.mine = (await call<{ tasks: Task[] }>("GET", "/tasks/mine")).tasks;
  }

  private async refresh(): Promise<void> {
    if (this.project) await this.openProject(this.project.id);
    const r = await call<{ projects: { id: string; name: string }[]; mine: number }>("GET", "/tasks/projects");
    this.projects = r.projects;
    this.openCount = r.mine;
    if (this.view === "mine") await this.loadMine();
  }

  private person(id: string | null | undefined): { name: string; email: string } | null {
    if (!id) return null;
    return this.project?.people[id] ?? this.editing?.people?.[id] ?? null;
  }

  private showTask(task: Task): void {
    this.editing = task;
    this.chosen = (task.labels ?? []).map((l) => ({ name: l.name, colour: l.colour }));
    this.comments = [];
    void this.loadComments(task.id);
  }

  private async open(task: Task): Promise<void> {
    this.error = "";
    this.showTask(await call<Task>("GET", `/tasks/tasks/${encodeURIComponent(task.id)}`));
  }

  private async loadComments(id: string): Promise<void> {
    try {
      const r = await call<{ comments: Comment[] }>("GET", `/tasks/tasks/${encodeURIComponent(id)}/comments`);
      if (this.editing?.id === id) this.comments = r.comments;
    } catch (e) {
      this.error = e instanceof ApiError ? e.message : String(e);
    }
  }

  private async move(id: string, to: Column, before?: string): Promise<boolean> {
    try {
      await call("PATCH", `/tasks/tasks/${encodeURIComponent(id)}`, { state: to, before });
      await this.refresh();
      return true;
    } catch (e) {
      this.error = e instanceof ApiError ? e.message : String(e);
      return false;
    }
  }

  private async createProject(e: Event): Promise<void> {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const name = (form.elements.namedItem("name") as HTMLInputElement).value;
    const members = (form.elements.namedItem("members") as HTMLInputElement).value.split(/[\s,;]+/).filter(Boolean);
    try {
      const made = await call<{ id: string }>("POST", "/tasks/projects", { name, members });
      this.renderRoot.querySelector<HTMLDialogElement>("dialog.project")?.close();
      form.reset();
      await this.openProject(made.id);
      await this.refresh();
      this.view = "board";
    } catch (err) {
      this.error = err instanceof ApiError ? err.message : String(err);
    }
  }

  private fields(form: HTMLFormElement): Record<string, unknown> {
    const v = (n: string) => (form.elements.namedItem(n) as HTMLInputElement | null)?.value ?? "";
    const due = v("due");
    return { title: v("title"), notes: v("notes"), assignee: v("assignee"), dueAt: due ? new Date(due).getTime() : null, state: v("state") };
  }

  private async save(e: Event): Promise<void> {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const f = this.fields(form);
    const labels = this.chosen.map((l) => ({ name: l.name, colour: l.colour }));
    try {
      if (this.creating) {
        const checklist = ((form.elements.namedItem("checklist") as HTMLTextAreaElement | null)?.value ?? "").split("\n").map((x) => x.trim()).filter(Boolean);
        await call("POST", "/tasks/tasks", { ...f, project: this.project?.id, assignee: f.assignee || undefined, dueAt: f.dueAt ?? undefined, checklist, labels });
      } else if (this.editing) {
        const changes: Record<string, unknown> = { title: f.title, notes: f.notes, assignee: f.assignee, dueAt: f.dueAt, labels };
        if (f.state !== this.editing.state) changes.state = f.state;
        await call("PATCH", `/tasks/tasks/${encodeURIComponent(this.editing.id)}`, changes);
      }
      this.close();
      await this.refresh();
    } catch (err) {
      this.error = err instanceof ApiError ? err.message : String(err);
    }
  }

  private async tick(n: number, done: boolean): Promise<void> {
    if (!this.editing) return;
    this.editing = await call<Task>("PATCH", `/tasks/tasks/${encodeURIComponent(this.editing.id)}/checks/${n}`, { done });
    await this.refresh();
  }

  private async addCheck(e: Event): Promise<void> {
    e.preventDefault();
    const input = this.renderRoot.querySelector<HTMLInputElement>("input.new-check");
    if (!this.editing || !input?.value.trim()) return;
    this.editing = await call<Task>("POST", `/tasks/tasks/${encodeURIComponent(this.editing.id)}/checks`, { text: input.value });
    input.value = "";
    await this.refresh();
  }

  private async postComment(): Promise<void> {
    const input = this.renderRoot.querySelector<HTMLTextAreaElement>("textarea.new-comment");
    const x = this.editing;
    if (!x || !input?.value.trim()) return;
    try {
      const r = await call<{ comments: Comment[] }>("POST", `/tasks/tasks/${encodeURIComponent(x.id)}/comments`, { text: input.value });
      input.value = "";
      this.comments = r.comments;
      await this.refresh();
    } catch (err) {
      this.error = err instanceof ApiError ? err.message : String(err);
    }
  }

  /** Ticks a label on or off for the task in the dialog. */
  private toggleLabel(name: string, colour: string, on: boolean): void {
    const rest = this.chosen.filter((l) => l.name.toLowerCase() !== name.toLowerCase());
    this.chosen = on ? [...rest, { name, colour }] : rest;
  }

  /** A label the project does not have yet, picked for the task (made on Save). */
  private addLabel(): void {
    const input = this.renderRoot.querySelector<HTMLInputElement>("input.new-label");
    const colour = this.renderRoot.querySelector<HTMLSelectElement>("select.pick-colour")?.value ?? "teal";
    const name = input?.value.trim() ?? "";
    if (!input || !name) return;
    const known = this.project?.labels.find((l) => l.name.toLowerCase() === name.toLowerCase());
    this.toggleLabel(known?.name ?? name, known?.colour ?? colour, true);
    input.value = "";
  }

  private async deleteTask(): Promise<void> {
    if (!this.editing) return;
    await call("DELETE", `/tasks/tasks/${encodeURIComponent(this.editing.id)}`);
    this.close();
    await this.refresh();
  }

  private close(): void {
    this.editing = null;
    this.creating = false;
    this.error = "";
    this.chosen = [];
    this.comments = [];
  }

  override updated(): void {
    const dialog = this.renderRoot.querySelector<HTMLDialogElement>("dialog.task");
    if (dialog && (this.editing || this.creating) && !dialog.open) dialog.showModal();
  }

  // --- Filters ---

  private passes(x: Task): boolean {
    if (this.filterWho === "-" ? x.assignee : this.filterWho && x.assignee !== this.filterWho) return false;
    if (this.filterLabel && !(x.labels ?? []).some((l) => l.id === this.filterLabel)) return false;
    // Overdue as the card says it: due on a day before today, not done.
    if (this.filterDue === "overdue" && !(x.dueAt && x.state !== "done" && dayStart(x.dueAt) < dayStart(Date.now()))) return false;
    if (this.filterDue === "week") {
      const [from, to] = thisWeek();
      if (!x.dueAt || x.dueAt < from || x.dueAt >= to) return false;
    }
    return true;
  }

  private filtered(tasks: Task[]): Task[] {
    return tasks.filter((x) => this.passes(x));
  }

  private filterBar(p: Project): TemplateResult {
    const members = [...new Set([...p.members, ...p.tasks.map((x) => x.assignee).filter((a): a is string => !!a)])]
      .map((id) => ({ id, name: p.people[id]?.name ?? "" }))
      .filter((m) => m.name)
      .sort((a, b) => a.name.localeCompare(b.name, lang()));
    return html`<fieldset class="filters">
      <legend class="sr">${t(this.localize, "filters")}</legend>
      <label>${t(this.localize, "assigneeFilter")}
        <select @change=${(e: Event) => (this.filterWho = (e.target as HTMLSelectElement).value)}>
          <option value="" ?selected=${this.filterWho === ""}>${t(this.localize, "anyone")}</option>
          ${members.map((m) => html`<option value=${m.id} ?selected=${this.filterWho === m.id}>${m.name}</option>`)}
          <option value="-" ?selected=${this.filterWho === "-"}>${t(this.localize, "nobody")}</option>
        </select>
      </label>
      <label>${t(this.localize, "labelFilter")}
        <select @change=${(e: Event) => (this.filterLabel = (e.target as HTMLSelectElement).value)}>
          <option value="" ?selected=${this.filterLabel === ""}>${t(this.localize, "allLabels")}</option>
          ${p.labels.map((l) => html`<option value=${l.id} ?selected=${this.filterLabel === l.id}>${l.name}</option>`)}
        </select>
      </label>
      <label>${t(this.localize, "due")}
        <select @change=${(e: Event) => (this.filterDue = (e.target as HTMLSelectElement).value as DueFilter)}>
          <option value="" ?selected=${this.filterDue === ""}>${t(this.localize, "anyTime")}</option>
          <option value="week" ?selected=${this.filterDue === "week"}>${t(this.localize, "thisWeek")}</option>
          <option value="overdue" ?selected=${this.filterDue === "overdue"}>${t(this.localize, "overdueFilter")}</option>
        </select>
      </label>
    </fieldset>`;
  }

  // --- The board's columns, and cards on the move ---

  /** A column's cards that pass the filters, and those it shows (Done folds). */
  private columnCards(col: Column): { all: Task[]; shown: Task[] } {
    const all = this.filtered(this.project?.tasks ?? []).filter((x) => x.state === col);
    const folded = col === "done" && !this.doneOpen && all.length > DONE_SHOWN;
    let shown = folded ? all.slice(0, DONE_SHOWN) : all;
    // A card being carried by keyboard stays on screen.
    const l = this.lifted;
    if (folded && l && l.from === col && !shown.some((x) => x.id === l.id)) shown = all.filter((x, i) => i < DONE_SHOWN || x.id === l.id);
    return { all, shown };
  }

  private columnName(col: Column): string {
    return t(this.localize, COLUMNS.find(([c]) => c === col)![1]);
  }

  /** A card coming into Done from another column: without a place, the server puts it at the top. */
  private entering(id: string, col: Column): boolean {
    return col === "done" && this.project?.tasks.find((x) => x.id === id)?.state !== "done";
  }

  /** The last slot a carried card can take in a column (Done's end is not one for a card coming in). */
  private room(id: string, col: Column): number {
    const seen = this.columnCards(col).shown.filter((x) => x.id !== id).length;
    return this.entering(id, col) ? Math.max(0, seen - 1) : seen;
  }

  /** Where a carried card would land: its column, the card it goes before. */
  private landing(id: string, col: Column, index: number): { before: string | null; position: number; count: number } {
    const { all, shown } = this.columnCards(col);
    const others = all.filter((x) => x.id !== id);
    const seen = shown.filter((x) => x.id !== id);
    const at = Math.max(0, Math.min(index, this.room(id, col)));
    const before = at < seen.length ? seen[at]!.id : (others[seen.length]?.id ?? null);
    const position = before ? others.findIndex((x) => x.id === before) + 1 : others.length + 1;
    return { before, position, count: others.length + 1 };
  }

  private say(text: string): void {
    // The same words twice are still said: the region empties first.
    this.announcement = "";
    void this.updateComplete.then(() => (this.announcement = text));
  }

  private pickUp(task: Task): void {
    const { shown } = this.columnCards(task.state);
    const index = shown.findIndex((x) => x.id === task.id);
    this.lifted = { id: task.id, from: task.state, col: task.state, index: Math.max(0, index) };
    const where = this.landing(task.id, task.state, Math.max(0, index));
    this.target = { col: task.state, before: where.before };
    this.say(t(this.localize, "pickedUp", { title: task.title, column: this.columnName(task.state), position: where.position, count: where.count }));
  }

  private carry(columns: number, rows: number): void {
    const l = this.lifted;
    if (!l) return;
    const order = COLUMNS.map(([c]) => c);
    const col = order[Math.max(0, Math.min(order.length - 1, order.indexOf(l.col) + columns))]!;
    const room = this.room(l.id, col);
    // Into Done: its top, where the newest finished go.
    const across = this.entering(l.id, col) ? 0 : Math.min(l.index, room);
    const index = Math.max(0, Math.min(room, col === l.col ? l.index + rows : across));
    if (col === l.col && index === l.index) return;
    this.lifted = { ...l, col, index };
    const where = this.landing(l.id, col, index);
    this.target = { col, before: where.before };
    this.say(t(this.localize, "movedTo", { column: this.columnName(col), position: where.position, count: where.count }));
    void this.updateComplete.then(() => this.refocus(l.id));
  }

  /** Focus back on a card (after a re-render moved or remade it). */
  private refocus(id: string): void {
    const card = this.renderRoot.querySelector<HTMLElement>(`.card[data-id="${CSS.escape(id)}"]`);
    if (card && this.shadowRoot?.activeElement !== card) card.focus();
  }

  private async putDown(): Promise<void> {
    const l = this.lifted;
    const task = this.project?.tasks.find((x) => x.id === l?.id);
    if (!l || !task) return;
    const where = this.landing(l.id, l.col, l.index);
    this.lifted = null;
    this.target = null;
    // Where it was: no call.
    const { all } = this.columnCards(l.from);
    const next = all[all.findIndex((x) => x.id === l.id) + 1]?.id ?? null;
    const moved = l.col === l.from && where.before === next ? true : await this.move(l.id, l.col, where.before ?? undefined);
    // A failed move says why (the error is an alert).
    if (moved) this.say(t(this.localize, "dropped", { title: task.title, column: this.columnName(l.col), position: where.position, count: where.count }));
    await this.updateComplete;
    // Landed under Done's fold: open it, so focus stays on the card.
    if (!this.renderRoot.querySelector(`.card[data-id="${CSS.escape(l.id)}"]`) && l.col === "done") {
      this.doneOpen = true;
      await this.updateComplete;
    }
    this.refocus(l.id);
  }

  private putBack(announce: boolean): void {
    const l = this.lifted;
    if (!l) return;
    const task = this.project?.tasks.find((x) => x.id === l.id);
    this.lifted = null;
    this.target = null;
    if (announce && task) this.say(t(this.localize, "moveCancelled", { title: task.title, column: this.columnName(l.from) }));
  }

  private cardKey(e: KeyboardEvent, task: Task): void {
    const l = this.lifted;
    if (e.key === " " || (l && e.key === "Enter")) {
      e.preventDefault();
      if (!l) this.pickUp(task);
      else if (l.id === task.id) void this.putDown();
      return;
    }
    if (!l || l.id !== task.id) return;
    // Left and right follow the page's direction (mirrored in Arabic).
    const rtl = getComputedStyle(this).direction === "rtl";
    const steps: Record<string, [number, number]> = {
      ArrowLeft: [rtl ? 1 : -1, 0],
      ArrowRight: [rtl ? -1 : 1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      this.putBack(true);
    } else if (steps[e.key]) {
      e.preventDefault();
      const [columns, rows] = steps[e.key]!;
      this.carry(columns, rows);
    }
  }

  private avatar(id: string | null): TemplateResult | typeof nothing {
    const p = this.person(id);
    if (!p) return nothing;
    return html`<span class="avatar t-${tone(p.name)}" role="img" aria-label=${p.name}>${initials(p.name)}</span>`;
  }

  private chip(l: { name: string; colour: string }): TemplateResult {
    return html`<span class="chip c-${PALETTE.some(([c]) => c === l.colour) ? l.colour : "blue"}">${l.name}</span>`;
  }

  private talk(task: Task): string {
    const n = task.comments ?? 0;
    if (!n) return "";
    if (task.lastCommenterId && task.lastCommenterId !== this.project?.me && task.lastCommenter) return t(this.localize, "commented", { name: firstName(task.lastCommenter) });
    return t(this.localize, "commentCount", { count: n });
  }

  private card(task: Task): TemplateResult {
    const finished = task.state === "done";
    const due = task.dueAt && !finished ? dueText(this.localize, task.dueAt, false) : null;
    const dueLabel = due?.kind === "late" ? t(this.localize, "overdueOn", { day: dayWord(task.dueAt!) }) : due?.text;
    const [done, all] = task.checked ?? [0, 0];
    const talk = this.talk(task);
    const by = this.person(task.doneBy);
    const labels = task.labels ?? [];
    const moving = this.lifted?.id === task.id || this.dragging === task.id;
    return html`<button
      class="card ${finished ? "finished" : ""} ${moving ? "moving" : ""}"
      data-id=${task.id}
      draggable="true"
      aria-describedby="keyboard-hint"
      @keydown=${(e: KeyboardEvent) => this.cardKey(e, task)}
      @keyup=${(e: KeyboardEvent) => e.key === " " && e.preventDefault()}
      @blur=${() =>
        // Focus gone elsewhere (not a re-render that gives it back): put it back.
        setTimeout(() => {
          if (this.lifted?.id === task.id && (this.shadowRoot?.activeElement as HTMLElement | null)?.dataset.id !== task.id) this.putBack(true);
        }, 0)}
      @dragstart=${(e: DragEvent) => {
        this.putBack(false);
        this.dragging = task.id;
        e.dataTransfer?.setData("text/plain", task.id);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
      }}
      @dragend=${() => {
        this.dragging = null;
        this.target = null;
      }}
      @dragover=${(e: DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (this.dragging && this.dragging !== task.id && (this.target?.col !== task.state || this.target.before !== task.id)) this.target = { col: task.state, before: task.id };
      }}
      @drop=${(e: DragEvent) => this.dropped(e, task.state)}
      @click=${() => {
        if (this.lifted) return;
        void this.open(task);
      }}
    >
      <span class="title">${task.title}</span>
      ${labels.length ? html`<span class="chips">${labels.map((l) => this.chip(l))}</span>` : nothing}
      ${finished
        ? html`<span class="meta">
            <span class="done-by">${task.doneAt ? (by ? t(this.localize, "doneBy", { day: dayWord(task.doneAt), name: firstName(by.name) }) : t(this.localize, "doneOn", { day: dayWord(task.doneAt) })) : t(this.localize, "done")}</span>
            ${all || talk
              ? html`<span class="end">
                  ${all ? html`<span>${t(this.localize, "checkedOf", { done, all })}</span>` : nothing}
                  ${talk ? html`<span>${talk}</span>` : nothing}
                </span>`
              : nothing}
          </span>`
        : html`<span class="meta">
            ${this.avatar(task.assignee)} ${due ? html`<span class="due ${due.kind}">${dueLabel}</span>` : nothing}
            ${all || talk
              ? html`<span class="end">
                  ${all ? html`<span>${t(this.localize, "checkedOf", { done, all })}</span>` : nothing}
                  ${talk ? html`<span>${talk}</span>` : nothing}
                </span>`
              : nothing}
          </span>`}
    </button>`;
  }

  /** A mouse drop: where the placeholder is (or the column's end). */
  private dropped(e: DragEvent, col: Column): void {
    e.preventDefault();
    e.stopPropagation();
    const id = this.dragging;
    const where = this.target?.col === col ? this.target : { col, before: null };
    this.dragging = null;
    this.target = null;
    if (id && id !== where.before) void this.move(id, col, where.before ?? undefined);
  }

  /** Up and down in its column without dragging (WCAG 2.5.7). */
  private order(x: Task): TemplateResult | typeof nothing {
    const cards = (this.project?.tasks ?? []).filter((c) => c.state === x.state);
    const at = cards.findIndex((c) => c.id === x.id);
    if (at < 0 || cards.length < 2) return nothing;
    const go = async (before: string | undefined): Promise<void> => {
      await this.move(x.id, x.state, before);
      await this.updateComplete;
      // At the top or the bottom its button turns off: focus stays in the group.
      const buttons = [...this.renderRoot.querySelectorAll<HTMLButtonElement>(".order button")];
      const focused = buttons.find((b) => b.matches(":focus"));
      if (!focused || focused.disabled) buttons.find((b) => !b.disabled)?.focus();
    };
    return html`<div class="row order" role="group" aria-label=${t(this.localize, "orderInColumn")}>
      <button type="button" class="button" ?disabled=${at === 0} @click=${() => go(cards[at - 1]!.id)}>${t(this.localize, "moveUp")}</button>
      <button type="button" class="button" ?disabled=${at === cards.length - 1} @click=${() => go(cards[at + 2]?.id)}>${t(this.localize, "moveDown")}</button>
    </div>`;
  }

  private board(): TemplateResult {
    const placeholder = html`<div class="drop" aria-hidden="true" @dragover=${(e: DragEvent) => e.preventDefault()} @drop=${(e: DragEvent) => this.dropped(e, this.target!.col)}>${t(this.localize, "dropHere")}</div>`;
    return html`<div class="columns">
      ${COLUMNS.map(([col, key]) => {
        const { all, shown } = this.columnCards(col);
        const here = this.target?.col === col ? this.target : null;
        const carried = this.lifted?.id ?? this.dragging;
        // Coming into Done without a place: its top.
        const top = here && !here.before && carried && this.entering(carried, col);
        const at = here?.before ? shown.findIndex((x) => x.id === here.before) : top ? 0 : -1;
        const items: (Task | null)[] = [...shown];
        if (here) items.splice(at < 0 ? items.length : at, 0, null);
        return html`<section
          class="column"
          aria-labelledby="col-${col}"
          @dragover=${(e: DragEvent) => {
            e.preventDefault();
            // Over the column itself (not a card): its end.
            if (this.dragging && (this.target?.col !== col || (e.target === e.currentTarget && this.target.before !== null))) this.target = { col, before: null };
          }}
          @drop=${(e: DragEvent) => this.dropped(e, col)}
        >
          <h2 id="col-${col}">${t(this.localize, key)} · ${all.length}</h2>
          ${repeat(
            items,
            (x) => x?.id ?? "drop-here",
            (x) => (x ? this.card(x) : placeholder),
          )}
          ${col === "done" && all.length > DONE_SHOWN
            ? html`<button class="more" type="button" aria-expanded=${this.doneOpen ? "true" : "false"} @click=${() => (this.doneOpen = !this.doneOpen)}>
                ${this.doneOpen ? t(this.localize, "showFewer") : t(this.localize, "showAll", { count: all.length })}
              </button>`
            : nothing}
        </section>`;
      })}
    </div>`;
  }

  private list(tasks: Task[], withProject = false): TemplateResult {
    return html`<div class="scroll"><table>
      <thead>
        <tr>
          <th>${t(this.localize, "task")}</th>
          ${withProject ? html`<th>${t(this.localize, "project")}</th>` : nothing}
          <th>${t(this.localize, "who")}</th>
          <th>${t(this.localize, "due")}</th>
          <th>${t(this.localize, "column")}</th>
        </tr>
      </thead>
      <tbody>
        ${tasks.map((x) => {
          const due = x.dueAt ? dueText(this.localize, x.dueAt, x.state === "done") : null;
          const col = COLUMNS.find(([c]) => c === x.state)!;
          return html`<tr>
            <td><button class="link" @click=${async () => (withProject ? (await this.openProject(x.project), this.open(x)) : this.open(x))}>${x.title}</button></td>
            ${withProject ? html`<td>${x.projectName ?? ""}</td>` : nothing}
            <td>${this.person(x.assignee)?.name ?? ""}</td>
            <td class=${due?.kind ?? ""}>${due?.text ?? ""}</td>
            <td>${t(this.localize, col[1])}</td>
          </tr>`;
        })}
      </tbody>
    </table></div>`;
  }

  private timeline(tasks: Task[]): TemplateResult {
    const start = dayStart(Date.now()) - 2 * 86_400_000;
    const days = Array.from({ length: 14 }, (_, i) => start + i * 86_400_000);
    const fmt = new Intl.DateTimeFormat(lang(), { weekday: "narrow", day: "numeric" });
    const dated = tasks.filter((x) => x.dueAt).sort((a, b) => a.dueAt! - b.dueAt!);
    return html`<div class="timeline" role="table" aria-label=${t(this.localize, "timeline")}>
      <div class="days" role="row"><span></span>${days.map((d) => html`<span class=${d === dayStart(Date.now()) ? "now" : ""}>${fmt.format(new Date(d))}</span>`)}</div>
      ${dated.map((x) => {
        const created = Math.max(start, dayStart(x.createdAt ?? Date.now()));
        const from = Math.max(0, Math.round((created - start) / 86_400_000));
        const to = Math.min(13, Math.max(from, Math.round((dayStart(x.dueAt!) - start) / 86_400_000)));
        const late = x.state !== "done" && x.dueAt! < Date.now();
        return html`<div class="lane" role="row">
          <button class="link" @click=${() => this.open(x)}>${x.title}</button>
          <span class="bar-line ${x.state === "done" ? "done" : late ? "late" : ""}" .style=${`grid-column: ${from + 2} / ${to + 3}`} title=${x.title}></span>
        </div>`;
      })}
      ${dated.length ? nothing : html`<p>${t(this.localize, "noDueTimes")}</p>`}
    </div>`;
  }

  private labelsField(): TemplateResult {
    const known = this.project?.labels ?? [];
    const extra = this.chosen.filter((c) => !known.some((l) => l.name.toLowerCase() === c.name.toLowerCase()));
    const all = [...known.map((l) => ({ name: l.name, colour: l.colour })), ...extra];
    const on = (name: string) => this.chosen.some((c) => c.name.toLowerCase() === name.toLowerCase());
    return html`<fieldset class="field">
      <legend>${t(this.localize, "labels")}</legend>
      ${all.length
        ? html`<div class="label-pick">
            ${all.map((l) => html`<label><input type="checkbox" .checked=${on(l.name)} @change=${(e: Event) => this.toggleLabel(l.name, l.colour, (e.target as HTMLInputElement).checked)} />${this.chip(l)}</label>`)}
          </div>`
        : nothing}
      <div class="row">
        <input class="input new-label grow" maxlength="40" aria-label=${t(this.localize, "newLabel")} placeholder=${t(this.localize, "newLabel")} @keydown=${(e: KeyboardEvent) => e.key === "Enter" && (e.preventDefault(), this.addLabel())} />
        <select class="pick-colour" aria-label=${t(this.localize, "labelColour")}>
          ${PALETTE.map(([c, key], i) => html`<option value=${c} ?selected=${i === known.length % PALETTE.length}>${t(this.localize, key)}</option>`)}
        </select>
        <button type="button" class="button" @click=${() => this.addLabel()}>${t(this.localize, "addLabel")}</button>
      </div>
    </fieldset>`;
  }

  private commentsField(): TemplateResult {
    const fmt = new Intl.DateTimeFormat(lang(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    return html`<fieldset class="field comments">
      <legend>${t(this.localize, "comments")}</legend>
      ${this.comments.length
        ? html`<ol class="thread">
            ${this.comments.map(
              (c) => html`<li>
                <span class="who">${c.authorName ?? ""} <time datetime=${new Date(c.createdAt).toISOString()}>${fmt.format(new Date(c.createdAt))}</time></span>
                <p>${c.text}</p>
              </li>`,
            )}
          </ol>`
        : html`<p class="muted">${t(this.localize, "noComments")}</p>`}
      <div class="row">
        <textarea class="input new-comment grow" rows="2" aria-label=${t(this.localize, "writeComment")} placeholder=${t(this.localize, "writeComment")}></textarea>
        <button type="button" class="button" @click=${() => this.postComment()}>${t(this.localize, "postComment")}</button>
      </div>
    </fieldset>`;
  }

  private dialog(): TemplateResult | typeof nothing {
    const x = this.editing;
    if (!x && !this.creating) return nothing;
    const who = x?.assignee ? (this.person(x.assignee)?.email ?? "") : "";
    return html`<dialog class="task" aria-label=${x ? x.title : t(this.localize, "newTask")} @close=${() => this.close()}>
      <form @submit=${this.save}>
        <h2>${x ? t(this.localize, "editTask") : t(this.localize, "newTask")}</h2>
        <label class="field">${t(this.localize, "title")}<input class="input" name="title" required .value=${x?.title ?? ""} /></label>
        <label class="field">${t(this.localize, "notes")}<textarea class="input" name="notes" rows="3" .value=${x?.notes ?? ""}></textarea></label>
        <div class="pair">
          <label class="field">${t(this.localize, "assignee")}<input class="input" name="assignee" type="email" .value=${who} placeholder=${t(this.localize, "address")} /></label>
          <label class="field">${t(this.localize, "dueAt")}<input class="input" name="due" type="datetime-local" .value=${toLocalInput(x?.dueAt ?? null)} /></label>
        </div>
        <label class="field">${t(this.localize, "column")}
          <select class="input" name="state" .value=${x?.state ?? "todo"}>
            ${COLUMNS.map(([c, key]) => html`<option value=${c} ?selected=${c === (x?.state ?? "todo")}>${t(this.localize, key)}</option>`)}
          </select>
        </label>
        ${x ? this.order(x) : nothing}
        ${this.labelsField()}
        ${x
          ? html`<fieldset class="field">
              <legend>${t(this.localize, "checklist")}</legend>
              <ul class="checks">
                ${(x.checks ?? []).map((c) => html`<li><label class=${c.done ? "done" : ""}><input type="checkbox" .checked=${c.done} @change=${(e: Event) => this.tick(c.n, (e.target as HTMLInputElement).checked)} />${c.text}</label></li>`)}
              </ul>
              <div class="row"><input class="input new-check grow" aria-label=${t(this.localize, "newItem")} placeholder=${t(this.localize, "newItem")} @keydown=${(e: KeyboardEvent) => e.key === "Enter" && this.addCheck(e)} /><button type="button" class="button" @click=${this.addCheck}>${t(this.localize, "add")}</button></div>
            </fieldset>`
          : html`<label class="field">${t(this.localize, "checklistLines")}<textarea class="input" name="checklist" rows="3"></textarea></label>`}
        ${x ? this.commentsField() : nothing}
        ${x?.source ? html`<p class="from"><a href=${x.source}>${t(this.localize, "whereFrom")}</a></p>` : nothing}
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        <div class="row">
          ${x ? html`<button type="button" class="button" @click=${this.deleteTask}>${t(this.localize, "delete")}</button>` : nothing}
          <span class="grow"></span>
          <button type="button" class="button" @click=${() => this.renderRoot.querySelector<HTMLDialogElement>("dialog.task")?.close()}>${t(this.localize, "cancel")}</button>
          <button class="button primary">${t(this.localize, "save")}</button>
        </div>
      </form>
    </dialog>`;
  }

  override render() {
    const p = this.project;
    const tabs: [View, string][] = [
      ["board", t(this.localize, "board")],
      ["list", t(this.localize, "list")],
      ["timeline", t(this.localize, "timeline")],
      ["mine", t(this.localize, "myTasks", { count: this.openCount })],
    ];
    const projectDialog = html`<dialog class="project" aria-label=${t(this.localize, "newProject")}>
      <form @submit=${this.createProject}>
        <h2>${t(this.localize, "newProject")}</h2>
        <label class="field">${t(this.localize, "projectName")}<input class="input" name="name" required /></label>
        <label class="field">${t(this.localize, "members")}<input class="input" name="members" placeholder=${t(this.localize, "addresses")} /></label>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        <div class="row"><span class="grow"></span><button type="button" class="button" @click=${() => this.renderRoot.querySelector<HTMLDialogElement>("dialog.project")?.close()}>${t(this.localize, "cancel")}</button><button class="button primary">${t(this.localize, "create")}</button></div>
      </form>
    </dialog>`;
    if (this.loaded && !p && this.view !== "mine") {
      return html`<div class="empty">
          <h1>${t(this.localize, "tasks")}</h1>
          <p>${t(this.localize, "emptyLead")}</p>
          <button class="button primary" @click=${() => this.renderRoot.querySelector<HTMLDialogElement>("dialog.project")?.showModal()}>${t(this.localize, "newProject")}</button>
        </div>
        ${projectDialog}`;
    }
    const mine = this.view === "mine";
    const open = mine ? this.openCount : (p?.tasks.filter((x) => x.state !== "done").length ?? 0);
    const tasks = p ? this.filtered(p.tasks) : [];
    return html`<div class="page">
        <div class="top">
          <h1>${mine ? t(this.localize, "todayOpenTasks") : (p?.name ?? t(this.localize, "tasks"))}</h1>
          <span class="open">${t(this.localize, "tasksOpen", { count: open })}</span>
          ${p ? html`<button class="button primary new" @click=${() => ((this.creating = true), (this.editing = null), (this.chosen = []))}>${t(this.localize, "newTask")}</button>` : nothing}
        </div>
        <div class="bar">
          <nav class="crumbs" aria-label=${t(this.localize, "where")}>
            ${t(this.localize, "tasks")} <span aria-hidden="true">/</span>
            <select aria-label=${t(this.localize, "project")} @change=${async (e: Event) => {
              const v = (e.target as HTMLSelectElement).value;
              if (v === "") this.renderRoot.querySelector<HTMLDialogElement>("dialog.project")?.showModal();
              else await this.openProject(v);
            }}>
              ${this.projects.map((x) => html`<option value=${x.id} ?selected=${x.id === p?.id}>${x.name}</option>`)}
              <option value="">${t(this.localize, "newProjectOption")}</option>
            </select>
          </nav>
          <div class="tabs" role="tablist">
            ${tabs.map(([v, label]) => html`<button role="tab" aria-selected=${this.view === v ? "true" : "false"} @click=${async () => ((this.view = v), this.putBack(false), v === "mine" ? await this.loadMine() : undefined)}>${label}</button>`)}
          </div>
        </div>
        ${p && !mine ? this.filterBar(p) : nothing}
        ${this.error && !this.editing && !this.creating ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        ${mine ? this.list(this.mine, true) : p ? (this.view === "board" ? this.board() : this.view === "list" ? this.list(tasks) : this.timeline(tasks)) : nothing}
        ${p && this.view === "board" ? html`<p class="hint" id="keyboard-hint">${t(this.localize, "keyboardHint")}</p>` : nothing}
        <p class="sr" role="status" aria-live="polite">${this.announcement}</p>
      </div>
      ${this.dialog()} ${projectDialog}`;
  }
}

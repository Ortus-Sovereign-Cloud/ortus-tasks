// What an approval route carries (ortus-docs' review JSON) and how its
// facts read: an amount in the person's language and currency, leave dates
// with the working days in them (Monday to Friday), times on a 24-hour
// clock.

export interface Step {
  n: number;
  user: string;
  name: string;
  title: string | null;
  dueAt: number | null;
  state: string;
  comment: string | null;
  decidedAt: number | null;
  kind: string;
}

export interface Facts {
  kind: "invoice" | "leave" | "purchase" | "other";
  amount?: number | null;
  currency?: string | null;
  cost_code?: string | null;
  supplier?: string | null;
  from?: number | null;
  to?: number | null;
  attachment?: string | null;
  attachment_name?: string | null;
}

export interface Review {
  id: string;
  doc: string;
  by: string;
  byId: string;
  state: string;
  steps: Step[];
  note: string | null;
  at: number;
  case?: string | null;
  signed?: boolean;
  record?: string | null;
  facts: Facts | null;
  name: string;
}

export function lang(): string {
  return document.documentElement.lang || "en";
}

/** Digits after the point in a currency (2 for EUR, 0 for JPY). */
export function minorDigits(currency: string): number {
  try {
    return (
      new Intl.NumberFormat("en", {
        style: "currency",
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2
    );
  } catch {
    return 2;
  }
}

/** An amount in minor units, in the person's language: "18.400,00 €". */
export function money(amount: number, currency: string): string {
  const digits = minorDigits(currency);
  try {
    return new Intl.NumberFormat(lang(), {
      style: "currency",
      currency,
    }).format(amount / 10 ** digits);
  } catch {
    return `${(amount / 10 ** digits).toFixed(digits)} ${currency}`;
  }
}

/** What a person typed ("18 400,50") in minor units, or null. */
export function parseAmount(text: string, currency: string): number | null {
  let s = text.replace(/[\s  ']/g, "");
  if (!s) return null;
  // The last "," or "." is the decimal point when two digits or fewer follow it.
  const last = Math.max(s.lastIndexOf(","), s.lastIndexOf("."));
  if (last >= 0 && s.length - last - 1 <= 2) {
    s = s.slice(0, last).replace(/[.,]/g, "") + "." + s.slice(last + 1);
  } else {
    s = s.replace(/[.,]/g, "");
  }
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 10 ** minorDigits(currency));
}

function dayStart(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Monday to Friday from one day to another, both counted. */
export function workingDays(from: number, to: number): number {
  let n = 0;
  const d = new Date(dayStart(from));
  const end = dayStart(to);
  for (let i = 0; d.getTime() <= end && i < 1000; i++) {
    const w = d.getDay();
    if (w !== 0 && w !== 6) n++;
    d.setDate(d.getDate() + 1);
  }
  return n;
}

/** "22–29 Dec", in the person's language. */
export function dateRange(from: number, to: number): string {
  const f = new Intl.DateTimeFormat(lang(), { day: "numeric", month: "short" });
  return f.formatRange(new Date(from), new Date(to));
}

export function longDate(ms: number): string {
  return new Intl.DateTimeFormat(lang(), {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(ms));
}

/** 14:00, always on a 24-hour clock. */
export function hm(ms: number): string {
  return new Intl.DateTimeFormat(lang(), {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(ms));
}

export function isToday(ms: number): boolean {
  return dayStart(ms) === dayStart(Date.now());
}

/** A day near now as a weekday ("Fri"), further off as a date ("4 Dec"). */
export function dayWord(ms: number): string {
  const days = Math.abs(
    Math.round((dayStart(ms) - dayStart(Date.now())) / 86_400_000),
  );
  return new Intl.DateTimeFormat(
    lang(),
    days < 7 ? { weekday: "short" } : { day: "numeric", month: "short" },
  ).format(new Date(ms));
}

/** A local date input's value ("2026-12-22") as that day's local midnight. */
export function fromDateInput(value: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
}

/** The step whose turn it is. */
export function currentStep(r: Review): Step | undefined {
  return r.steps.find((s) => s.state === "current");
}

/** A file's kind, for its badge: PDF, DOC, XLS, IMG or FILE. */
export function fileBadge(name: string): { text: string; tone: string } {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";
  if (ext === "pdf") return { text: "PDF", tone: "pdf" };
  if (["doc", "docx", "odt", "rtf", "txt", "md"].includes(ext))
    return { text: "DOC", tone: "doc" };
  if (["xls", "xlsx", "ods", "csv"].includes(ext))
    return { text: "XLS", tone: "sheet" };
  if (["png", "jpg", "jpeg", "gif", "webp", "svg", "heic"].includes(ext))
    return { text: "IMG", tone: "img" };
  return { text: ext ? ext.slice(0, 4).toUpperCase() : "FILE", tone: "" };
}

import { effect, toPaise, type Category, type Heard } from "./money.ts";
import type { Paper } from "./split.ts";

/** A saved entry. The day is fixed when it is logged. */
export interface Entry extends Omit<Heard, "days_ago"> {
  /** Given by the app that keeps the book, so a reply can say which entry it means. */
  id?: string;
  /** YYYY-MM-DD in the speaker's own time zone. */
  day: string;
  /** The bill it came from, so "the biryani was mine" makes sense tomorrow too. */
  paper?: Paper;
}

export interface Settings {
  /** Rupees the person had before the first entry. Below zero if later entries already explain more, null until they say. */
  opening: number | null;
  /** Rupees they want to keep each month. 0 when not set. */
  goal: number;
  /** What the monthly goal is for, when they said so. */
  aim?: Aim | null;
}

export interface Aim {
  title: string;
  /** Rupees. */
  amount: number;
  by: string;
}

const DAY = 86_400_000;
const utc = (day: string) => Date.parse(`${day}T00:00:00Z`);
export const addDays = (day: string, n: number) => new Date(utc(day) + n * DAY).toISOString().slice(0, 10);
/** A real day, so neither "2026-13-01" nor "2026-02-30". */
export const isDay = (v: unknown): v is string =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(utc(v)) && addDays(v, 0) === v;
export const weekday = (day: string) =>
  new Date(utc(day)).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
const monthStart = (day: string) => `${day.slice(0, 7)}-01`;
const daysInMonth = (day: string) => {
  const [y = 0, m = 0] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

export interface Total {
  spend: number;
  income: number;
  count: number;
  categories: Partial<Record<Category, number>>;
}

export function total(entries: Entry[]): Total {
  const t: Total = { spend: 0, income: 0, count: entries.length, categories: {} };
  for (const e of entries) {
    const x = effect({ ...e, days_ago: 0 });
    t.spend += x.spend;
    t.income += x.income;
    if (x.spend) t.categories[e.category] = (t.categories[e.category] ?? 0) + x.spend;
  }
  return t;
}

export const between = (entries: Entry[], from: string, to: string) =>
  entries.filter((e) => e.day >= from && e.day <= to);

/** Paise per person. Above zero: they owe me. Settled people are left out. */
export function balances(entries: Entry[]): Map<string, number> {
  const sums = new Map<string, { name: string; paise: number }>();
  for (const e of [...entries].sort((a, b) => a.day.localeCompare(b.day))) {
    for (const d of effect({ ...e, days_ago: 0 }).debts) {
      const id = d.name.toLowerCase();
      const s = sums.get(id) ?? { name: d.name, paise: 0 };
      // Paying back a loan the book never saw settles it. It doesn't start a debt the other way.
      const unseen = (e.kind === "got_back" && s.paise <= 0) || (e.kind === "paid_back" && s.paise >= 0);
      if (!unseen) s.paise += d.paise;
      sums.set(id, s);
    }
  }
  return new Map([...sums.values()].filter((s) => s.paise !== 0).map((s) => [s.name, s.paise]));
}

/** Paise in hand: what they started with, plus everything in, minus everything out. */
export function pocket(entries: Entry[], settings: Settings): number {
  return entries.reduce((sum, e) => {
    const x = effect({ ...e, days_ago: 0 });
    return sum + x.in - x.out;
  }, toPaise(settings.opening ?? 0));
}

/** The rupees before the first entry that make today's money in hand right. Entries keep counting from there. */
export const openingFor = (hand: number, entries: Entry[]): number =>
  (toPaise(hand) - pocket(entries, { opening: 0, goal: 0 })) / 100;

/** False for a new book, and below zero: nobody has less than nothing, so the book is missing some money. */
export const knowsMoney = (entries: Entry[], settings: Settings) =>
  pocket(entries, settings) >= 0 && (settings.opening !== null || entries.length > 0);

export interface Month {
  now: Total;
  /** The same days of last month, so the 10th is compared with the 10th. */
  before: Total;
  daysLeft: number;
  /** Paise per day so far, leaving out rent and bills that come once a month. */
  dailyPace: number;
}

export function month(entries: Entry[], today: string): Month {
  const start = monthStart(today);
  const lastStart = monthStart(addDays(start, -1));
  const dayOfMonth = Number(today.slice(8));
  const lastSame = addDays(lastStart, Math.min(dayOfMonth, daysInMonth(lastStart)) - 1);
  const now = total(between(entries, start, today));
  const fixed = (now.categories.rent ?? 0) + (now.categories.bills ?? 0);
  // A book begun this month has fewer days to go by, but one dear first day is not a habit either.
  // A debt from before moved no money, so its day doesn't show the book was in use then.
  const first = entries.reduce((min, e) => (e.day < min && e.kind !== "owes_me" && e.kind !== "i_owe" ? e.day : min), today);
  const known = Math.round((utc(today) - utc(first)) / DAY) + 1;
  const days = Math.min(dayOfMonth, Math.max(7, known));
  return {
    now,
    before: total(between(entries, lastStart, lastSame)),
    daysLeft: daysInMonth(today) - dayOfMonth,
    dailyPace: Math.round((now.spend - fixed) / days),
  };
}

/** How many months are left to save in, this one too. */
const monthsUntil = (by: string, today: string) => Math.max(1, Math.round((utc(by) - utc(today)) / DAY / 30.44));

/** Paise to keep each month to reach an aim in time, rounded up to a whole rupee. */
export const monthlyFor = (aim: Aim, today: string): number => Math.ceil(aim.amount / monthsUntil(aim.by, today)) * 100;

/** Paise a normal month brings in and takes out, from what the book has seen. */
export function usualMonth(entries: Entry[], today: string): { income: number; spend: number; keeps: number } {
  const start = monthStart(today);
  const last = total(between(entries, monthStart(addDays(start, -1)), addDays(start, -1)));
  const { now, dailyPace } = month(entries, today);
  const once = (c: Category) => Math.max(now.categories[c] ?? 0, last.categories[c] ?? 0);
  const income = Math.max(now.income, last.income);
  const spend = once("rent") + once("bills") + dailyPace * 30;
  return { income, spend, keeps: income - spend };
}

/** Further ahead than this, a guess from two months of spending means nothing. */
const MONTHS_AHEAD = 24;

/** The first month from the next one on that is enough, as YYYY-MM. null if none is in two years. */
function firstMonth(today: string, enough: (monthsOn: number) => boolean): string | null {
  const [y = 0, m = 0] = today.split("-").map(Number);
  for (let n = 1; n <= MONTHS_AHEAD; n++) {
    if (enough(n)) return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
  }
  return null;
}

/** When waiting makes it fit: with the goal kept every month until then, and with the goal paused. */
function waiting(entries: Entry[], { aim }: Settings, today: string, { left, price, goal }: { left: number; price: number; goal: number }) {
  if (left >= goal) return { from: null, sooner: null };
  const { keeps } = usualMonth(entries, today);
  // Saving for a trip in June ends in June. Any other goal goes on.
  const last = aim ? monthsUntil(aim.by, today) - 1 : Infinity;
  const spare = (n: number) => left + n * keeps - goal * (Math.min(n, last) + 1);
  const from = firstMonth(today, (n) => spare(n) >= 0 &&
    // Bought before that day, the rest of the saving still has to fit. Bought after it, the saving comes first.
    (last === Infinity || spare(last) + (n > last ? price : 0) >= 0));
  const sooner = left < 0 && goal > 0 ? firstMonth(today, (n) => left + n * keeps >= 0) : null;
  return { from, sooner: sooner === from ? null : sooner };
}

export interface Verdict {
  verdict: "yes" | "tight" | "no";
  price: number;
  inHand: number;
  /** Needed for the rest of the month at the present pace. */
  restOfMonth: number;
  goal: number;
  /** In hand at month end after buying it and living as now. */
  left: number;
  /** Days of normal spending this costs. null before there is any spending. */
  daysOfSpending: number | null;
  /** YYYY-MM from which it fits, the goal too. null if it fits now, or not in two years. */
  from: string | null;
  /** YYYY-MM from which it fits if they stop saving for the goal until then. null if that isn't any sooner. */
  sooner: string | null;
}

/** Can they buy it? "tight" means affordable, but it eats into the month's savings goal. */
export function canBuy(entries: Entry[], settings: Settings, today: string, rupees: number): Verdict {
  const { daysLeft, dailyPace } = month(entries, today);
  const price = toPaise(rupees);
  const goal = toPaise(settings.goal);
  const inHand = pocket(entries, settings);
  const restOfMonth = dailyPace * daysLeft;
  const left = inHand - price - restOfMonth;
  return {
    verdict: left < 0 ? "no" : left < goal ? "tight" : "yes",
    price, inHand, restOfMonth, goal, left,
    daysOfSpending: dailyPace > 0 ? Math.round(price / dailyPace) : null,
    ...waiting(entries, settings, today, { left, price, goal }),
  };
}

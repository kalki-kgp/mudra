import { addDays, balances, canBuy, knowsMoney, month, pocket, type Entry, type Settings } from "../../server/src/ledger.ts";
import { effect, toPaise, type Category, type Effect, type Kind } from "../../server/src/money.ts";
import { follow } from "../../server/src/split.ts";

export interface Line extends Entry {
  id: string;
}
export interface Book {
  entries: Line[];
  settings: Settings;
}

export const KIND_NAMES: Record<Kind, string> = {
  spent: "Spent", received: "Received", split: "I paid, others owe me", they_paid: "They paid, I owe",
  lent: "Lent", borrowed: "Borrowed", got_back: "Got back", paid_back: "Paid back",
  owes_me: "They owe me", i_owe: "I owe them",
};
/** Kinds that mean nothing without another person. */
export const needsPerson = (kind: Kind) => kind !== "spent" && kind !== "received";
export const categoryName = (c: Category) => (c[0] ?? "").toUpperCase() + c.slice(1);

export const effectOf = (e: Entry): Effect => effect({ ...e, days_ago: 0 });
/** The amount to show for an entry. A bill someone else paid shows my part. */
export function shownPaise(e: Entry): number {
  const x = effectOf(e);
  return x.in || x.out || x.spend || toPaise(e.amount);
}

export const line = (e: Entry): Line => ({
  id: crypto.randomUUID(), day: e.day, kind: e.kind, amount: e.amount, title: e.title, category: e.category,
  people: e.people, heads: e.heads, my_share: e.my_share, ...(e.paper && { paper: e.paper }),
});

/** An entry after a change. Its bill stays with it. */
export const withPaper = (old: Line | undefined, now: Line): Line =>
  (old?.paper && !now.paper ? { ...now, paper: follow(old.paper, now) } : now);

/** ₹1,250, with paise only when there are some, and a real minus sign. */
export function rupees(paise: number): string {
  const digits = paise % 100 === 0 ? 0 : 2;
  const text = new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR", minimumFractionDigits: digits, maximumFractionDigits: digits,
  }).format(Math.abs(paise) / 100);
  return paise < 0 ? `−${text}` : text;
}
/** ₹1,250, for estimates where paise would only be noise. */
export const about = (paise: number) => rupees(Math.round(paise / 100) * 100);

const pad = (n: number) => String(n).padStart(2, "0");
export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export const lastOfMonth = (monthText: string) => addDays(`${addDays(`${monthText}-01`, 31).slice(0, 7)}-01`, -1);

/** A day is a date and not a moment, so it is always formatted in UTC. */
export const dayText = (day: string, style: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { ...style, timeZone: "UTC" });
export function dayTitle(day: string): string {
  if (day === today()) return "Today";
  if (day === addDays(today(), -1)) return "Yesterday";
  return dayText(day, { weekday: "long", day: "numeric", month: "long" });
}

/** Why the parts of a shared bill don't fit it, or null. Counted in paise, because decimals don't add up exactly. */
export function partsProblem(e: Entry): string | null {
  const bill = toPaise(e.amount);
  const parts = e.people.reduce((sum, p) => sum + toPaise(p.share ?? 0), toPaise(e.my_share ?? 0));
  if (parts > bill) return "The parts add up to more than the bill.";
  const everyone = e.kind === "split" && e.my_share !== null && e.people.length > 0
    && e.people.every((p) => p.share !== null) && (e.heads ?? 0) <= e.people.length + 1;
  return everyone && parts < bill ? `The parts add up to ${rupees(parts)}. Leave one empty to give it the rest.` : null;
}

const list = (names: string[]) => new Intl.ListFormat("en-IN").format(names);

/** What an entry means for the people in it. */
export function detail(e: Entry): string | null {
  const x = effectOf(e);
  const names = list(x.debts.map((d) => d.name));
  if (!x.debts.length) return null;
  switch (e.kind) {
    case "split": {
      const first = x.debts[0]!.paise;
      if (x.debts.length === 1) return `${names} ${names === "Friends" ? "owe" : "owes"} you ${rupees(first)}`;
      return x.debts.every((d) => d.paise === first)
        ? `${names} owe you ${rupees(first)} each`
        : `${names} owe you ${rupees(x.debts.reduce((sum, d) => sum + d.paise, 0))} in all`;
    }
    case "they_paid": return `${names} paid, you owe ${rupees(x.spend)}`;
    case "lent": return `Lent to ${names}`;
    case "borrowed": return `Borrowed from ${names}`;
    case "got_back": return `${names} paid you back`;
    case "paid_back": return `Paid back to ${names}`;
    case "owes_me": return `${names} ${names === "Friends" ? "owe" : "owes"} you from before`;
    case "i_owe": return `You owe ${names} from before`;
    default: return null;
  }
}

export const peopleIn = (book: Book) =>
  [...balances(book.entries)].map(([name, paise]) => ({ name, paise }))
    .sort((a, b) => Math.abs(b.paise) - Math.abs(a.paise) || a.name.localeCompare(b.name));

/** Paise kept by the end of the month at the present pace. null before anything is earned. */
export function onPaceToKeep(book: Book, day: string): number | null {
  const m = month(book.entries, day);
  return m.now.income ? m.now.income - m.now.spend - m.dailyPace * m.daysLeft : null;
}

const KEY = "mudra.book";

export const emptyBook = (): Book => ({ entries: [], settings: { opening: null, goal: 0 } });

/** null when nothing is saved, or when a private window refuses storage. */
export function loadMine(): Book | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Book | null;
    return saved && Array.isArray(saved.entries) ? saved : null;
  } catch {
    return null;
  }
}

/** False when the browser refused, so the page can say so. */
export function saveMine(book: Book): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(book));
    return true;
  } catch {
    return false;
  }
}

/** Two made-up months up to today, so there is something to ask about. */
export function exampleBook(day: string): Book {
  const thisMonth = `${day.slice(0, 7)}-01`;
  const lastMonth = `${addDays(thisMonth, -1).slice(0, 7)}-01`;
  const entries: Line[] = [];
  const add = (on: string, title: string, amount: number, category: Category, kind: Kind = "spent", people: string[] = []) => {
    if (on > day) return;
    entries.push(line({
      day: on, kind, amount, title, category, people: people.map((name) => ({ name, share: null })), heads: null, my_share: null,
    }));
  };
  for (const start of [lastMonth, thisMonth]) {
    add(start, "Salary", 32_000, "salary", "received");
    add(start, "Rent", 11_000, "rent");
  }
  for (let d = 0, on = lastMonth; on <= day; d++, on = addDays(on, 1)) {
    if (d % 2 === 0) add(on, "Auto", 60 + ((d * 7) % 5) * 15, "transport");
    if (d % 3 === 1) add(on, "Swiggy", (on < thisMonth ? 190 : 320) + ((d * 11) % 7) * 20, "food");
    if (d % 4 === 1) add(on, "Tea", 40, "food");
    if (d % 7 === 2) add(on, "Groceries", 640 + ((d * 13) % 5) * 45, "groceries");
    if (d % 10 === 5) add(on, "Petrol", 500, "transport");
  }
  add(addDays(day, -3), "Dinner", 1800, "food", "split", ["Rahul", "Priya"]);
  add(addDays(day, -8), "Loan", 2500, "other", "lent", ["Amit"]);
  add(addDays(day, -12), "Movie", 600, "entertainment", "they_paid", ["Sagar"]);
  add(addDays(lastMonth, 12), "Shirt", 1400, "shopping");

  // Money in hand is set so that ₹3,000 shoes are affordable but miss the goal, on any date.
  const settings = { opening: 0, goal: 6_000 } satisfies Settings;
  const spare = canBuy(entries, settings, day, 3_000).left / 100 - settings.goal * 0.7;
  if (spare < 0) settings.opening = Math.ceil(-spare / 100) * 100;
  else if (spare >= 100) add(addDays(thisMonth, -1), "Phone", Math.floor(spare / 100) * 100, "shopping");
  entries.sort((a, b) => a.day.localeCompare(b.day));
  return { entries, settings };
}

export { knowsMoney, pocket };

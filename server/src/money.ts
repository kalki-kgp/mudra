// Every sum in the app is worked out here, in paise. The model only labels what
// was said; it never adds, splits or subtracts.

export const KINDS = [
  "spent", // I paid, only for me
  "received", // salary, refund, gift, any money that is mine
  "split", // I paid the whole bill, others owe me their part
  "they_paid", // someone else paid the bill, I owe my part
  "lent", // I gave money that will come back
  "borrowed", // I took money I must return
  "got_back", // someone returned money they owed me
  "paid_back", // I returned money I owed
  "owes_me", // someone owes me from before, no money moved now
  "i_owe", // I owe someone from before, no money moved now
] as const;
export type Kind = (typeof KINDS)[number];

export const CATEGORIES = [
  "food", "groceries", "transport", "shopping", "bills", "rent", "health",
  "entertainment", "travel", "education", "family", "salary", "other",
] as const;
export type Category = (typeof CATEGORIES)[number];

export interface Person {
  name: string;
  /** Rupees, only when the speaker said this person's part out loud. */
  share: number | null;
}

/** What the model heard. Amounts are rupees, exactly as spoken. */
export interface Heard {
  kind: Kind;
  amount: number;
  title: string;
  category: Category;
  people: Person[];
  /** How many people share the bill, me included, when that was said. */
  heads: number | null;
  /** Rupees, only when the speaker said their own part out loud. */
  my_share: number | null;
  days_ago: number;
}

export interface Debt {
  name: string;
  /** Paise. Above zero: they owe me. Below zero: I owe them. */
  paise: number;
}

export interface Effect {
  /** Paise that left my pocket. */
  out: number;
  /** Paise that came into my pocket. */
  in: number;
  /** Paise I actually consumed: my part of a split, not the whole bill. */
  spend: number;
  /** Paise earned. Borrowed or returned money is not income. */
  income: number;
  debts: Debt[];
}

/** Stands for the others when a bill was shared with people who weren't named. */
export const UNNAMED = "Friends";

export const toPaise = (rupees: number): number => Math.round(rupees * 100);

const debt = (name: string | undefined, paise: number): Debt[] =>
  paise === 0 ? [] : [{ name: name ?? UNNAMED, paise }];

/** Divides without losing a paisa: the first shares take the remainder. */
function divide(total: number, parts: number): number[] {
  const base = Math.floor(total / parts);
  const extra = total - base * parts;
  return Array.from({ length: parts }, (_, i) => base + (i < extra ? 1 : 0));
}

function shares(heard: Heard, total: number): { mine: number; others: Debt[] } {
  const theirs = heard.people.reduce((sum, p) => sum + (p.share === null ? 0 : toPaise(p.share)), 0);
  // Parts bigger than the bill were misheard, so the bill is shared equally instead.
  if (theirs + toPaise(heard.my_share ?? 0) > total) {
    return shares({ ...heard, my_share: null, people: heard.people.map((p) => ({ ...p, share: null })) }, total);
  }
  const named = heard.people;
  const said = theirs;
  const silent = named.filter((p) => p.share === null);
  const headsInBill = Math.max(heard.heads ?? 0, named.length + 1);
  const unnamed = headsInBill - named.length - 1;
  const mineSaid = heard.my_share === null ? null : toPaise(heard.my_share);

  // Whoever has no stated part shares equally in what is left.
  const waiting = silent.length + unnamed + (mineSaid === null ? 1 : 0);
  const left = total - said - (mineSaid ?? 0);
  const parts = waiting > 0 ? divide(left, waiting) : [];

  // I take the first (largest) part, so nobody is asked for a paisa too much.
  const mine = mineSaid ?? parts.shift() ?? 0;
  const others: Debt[] = named.map((p) => ({
    name: p.name,
    paise: p.share === null ? (parts.shift() ?? 0) : toPaise(p.share),
  }));
  const rest = parts.reduce((sum, p) => sum + p, 0);
  return { mine, others: [...others, ...debt(UNNAMED, rest)].filter((d) => d.paise > 0) };
}

export function effect(heard: Heard): Effect {
  const total = toPaise(heard.amount);
  const who = heard.people[0]?.name;
  const none: Effect = { out: 0, in: 0, spend: 0, income: 0, debts: [] };
  switch (heard.kind) {
    case "spent":
      return { ...none, out: total, spend: total };
    case "received":
      return { ...none, in: total, income: total };
    case "split": {
      const { others } = shares(heard, total);
      // Whatever nobody owes me is mine, so every paisa of the bill is somewhere.
      return { ...none, out: total, spend: total - others.reduce((sum, d) => sum + d.paise, 0), debts: others };
    }
    case "they_paid": {
      const { mine } = shares(heard, total);
      return { ...none, spend: mine, debts: debt(who, -mine) };
    }
    case "lent":
      return { ...none, out: total, debts: debt(who, total) };
    case "borrowed":
      return { ...none, in: total, debts: debt(who, -total) };
    case "got_back":
      return { ...none, in: total, debts: debt(who, -total) };
    case "paid_back":
      return { ...none, out: total, debts: debt(who, total) };
    case "owes_me":
      return { ...none, debts: debt(who, total) };
    case "i_owe":
      return { ...none, debts: debt(who, -total) };
  }
}

/** "Half is Rahul's" is an equal split, however the parts were written. Kept as one, it stays right when the bill is corrected. */
export function equalParts(heard: Heard): Heard {
  if (heard.kind !== "split" && heard.kind !== "they_paid") return heard;
  const equal = { ...heard, my_share: null, people: heard.people.map((p) => ({ ...p, share: null })) };
  return JSON.stringify(effect(equal)) === JSON.stringify(effect(heard)) ? equal : heard;
}

/** Kinds that are between me and one person. */
const ONE_TO_ONE: Kind[] = ["lent", "borrowed", "got_back", "paid_back", "owes_me", "i_owe"];

/** "Rahul and Priya paid me back" is two payments, because each settles their own debt. */
export function perPerson(heard: Heard): Heard[] {
  if (!ONE_TO_ONE.includes(heard.kind) || heard.people.length < 2) return [heard];
  const said = heard.people.reduce((sum, p) => sum + toPaise(p.share ?? 0), 0);
  const silent = heard.people.filter((p) => p.share === null).length;
  const parts = silent ? divide(Math.max(0, toPaise(heard.amount) - said), silent) : [];
  return heard.people.map((p) => ({
    ...heard, amount: p.share ?? (parts.shift() ?? 0) / 100, people: [{ name: p.name, share: null }],
  }));
}

/** What someone corrects in an entry. null means it was right. */
export interface Fix {
  amount: number | null;
  title: string | null;
  category: Category | null;
  kind: Kind | null;
  /** The other person who paid the bill. */
  payer: string | null;
  /** Everyone it was with, when that was wrong. A share only if it was said now. */
  people: Person[] | null;
  /** Any part said before no longer counts. */
  equally: boolean;
  heads: number | null;
  my_share: number | null;
  days_ago: number | null;
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The entry with only the corrected parts changed. */
export function corrected(was: Heard, fix: Fix): Heard {
  // "Rahul was there too" or "we were four" makes a payment of my own a shared bill.
  const joined = was.kind === "spent" && (fix.people?.length || fix.heads) ? "split" : was.kind;
  const kind = fix.payer ? "they_paid" : fix.kind ?? joined;
  const shared = kind === "split" || kind === "they_paid";
  // A part said earlier still counts, unless another one is said now.
  let people = (fix.people ?? was.people).map((p) => ({
    ...p, share: fix.equally ? null : p.share ?? was.people.find((old) => same(old.name, p.name))?.share ?? null,
  }));
  if (kind === "they_paid") {
    // Whoever paid comes first, because that is who the money is owed to.
    const payer = fix.payer ?? (was.kind === "they_paid" ? was.people[0]?.name : undefined);
    const first = people.find((p) => payer && same(p.name, payer)) ?? (fix.payer ? { name: fix.payer, share: null } : null);
    if (first) people = [first, ...people.filter((p) => !same(p.name, first.name))];
  }
  if (kind === "spent" || kind === "received") people = [];
  const amount = fix.amount ?? was.amount;
  let mine = shared && !fix.equally ? fix.my_share ?? was.my_share : null;
  // When every part is known, another total makes all of them larger or smaller. I take the rupees that are left over.
  const all = was.people.reduce((sum, p) => sum + toPaise(p.share ?? 0), toPaise(was.my_share ?? 0));
  if (shared && mine !== null && was.my_share !== null && fix.my_share === null && !fix.people && !fix.heads && amount !== was.amount && was.amount > 0
    && was.people.every((p) => p.share !== null) && all === toPaise(was.amount)) {
    people = people.map((p) => ({ ...p, share: Math.floor((p.share! * amount) / was.amount) }));
    mine = Math.round(amount * 100 - people.reduce((sum, p) => sum + toPaise(p.share!), 0)) / 100;
  }
  if (!shared) people = people.slice(0, 1).map((p) => ({ ...p, share: null }));
  const left = Math.max(0, was.people.length - people.length);
  return equalParts({
    kind, people,
    amount,
    title: fix.title ?? was.title,
    category: fix.category ?? was.category,
    heads: shared ? fix.heads ?? (was.heads === null ? null : was.heads - left) : null,
    my_share: mine,
    days_ago: fix.days_ago ?? was.days_ago,
  });
}

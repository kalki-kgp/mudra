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

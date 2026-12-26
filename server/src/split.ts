// A bill and who had what on it. Every sum is worked out here, in paise. No model comes near it.
import type { Entry } from "./ledger.ts";
import { effect, equalParts, toPaise, UNNAMED, type Category } from "./money.ts";

/** One thing on a bill. Rupees for all of them together, as printed. */
export interface BillLine {
  name: string;
  count: number;
  amount: number;
}
export interface Bill {
  shop: string;
  category: Category;
  /** The day on the bill, or today when it shows none. */
  day: string;
  lines: BillLine[];
  /** Rupees that were paid, with tax, charges and discount. */
  total: number;
  /** Rupees of tax and charges printed on it, below zero for a discount. null when that is not known. */
  charges: number | null;
}

export const sumOf = (lines: BillLine[]) => lines.reduce((all, l) => all + toPaise(l.amount), 0);

/** Paise of tax and charges on top of the things, or below zero for a discount. */
export const extras = (bill: Bill): number => (bill.lines.length ? toPaise(bill.total) - sumOf(bill.lines) : 0);

/** The bill of an entry after a change by hand. Another total, name or day is on the bill too. */
export function follow(paper: Paper, now: Entry): Paper {
  const { bill: was, split } = paper;
  const total = now.amount !== was.total;
  const bill = { ...was, shop: now.title, category: now.category, day: now.day, ...(total && { total: now.amount, charges: null }) };
  const says = entryFor(bill, split);
  const money = (e: Entry) => JSON.stringify(effect({ ...e, days_ago: 0 }));
  return { bill, split, ...((!says || money(says) !== money(now)) && { edited: true }) };
}

/** The things on the bill of an entry, so "the biryani" finds it. */
export const dishes = ({ paper }: Entry): string => (paper?.bill.lines.length ? ` (${paper.bill.lines.slice(0, 12).map((l) => l.name).join(", ")})` : "");

/** True when the rows and the printed tax give the total to the rupee. */
export const fitsExactly = (bill: Bill): boolean => bill.charges !== null && Math.abs(extras(bill) - toPaise(bill.charges)) <= 200;

/** False when tax or a discount can't explain the difference, so a row was misread or missed. */
export function addsUp(bill: Bill): boolean {
  const things = sumOf(bill.lines);
  // The tax may be in the prices already. Two rupees are for rounding.
  if (bill.charges !== null) return !things || [toPaise(bill.charges), 0].some((more) => Math.abs(extras(bill) - more) <= 200);
  return !things || (extras(bill) <= things * 0.35 && extras(bill) >= things * -0.6);
}

/** The user, among the people who share a bill. */
export const ME = "me";
/** "We shared it", before they say who "we" is. */
export const SOMEONE = "someone";

/** Someone who had a line. pieces only when it was said how many. */
export interface Eater {
  name: string;
  pieces: number | null;
}
/** What is known about who pays for what. */
export interface Split {
  /** For each line, in the order of the bill, whoever had it. A bill without lines counts as one line. */
  who: Eater[][];
  /** Whoever paid the shop, when it wasn't the user. */
  payer: string | null;
  /** Rupees said for a person, whatever they had. part is 0.6 for "60%", so it follows the total. */
  fixed: { name: string; amount: number; part?: number }[];
}
/** A bill together with who had what on it. An entry that came from a bill keeps both. */
export interface Paper {
  bill: Bill;
  split: Split;
  /** The entry was changed by hand since, so who had what no longer tells what each one pays. */
  edited?: boolean;
}

const lineCount = (bill: Bill) => Math.max(1, bill.lines.length);
export const nobody = (bill: Bill): Split => ({ who: Array.from({ length: lineCount(bill) }, () => []), payer: null, fixed: [] });
export const allMine = (bill: Bill): Split => ({ ...nobody(bill), who: Array.from({ length: lineCount(bill) }, () => [{ name: ME, pieces: null }]) });

export const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Pieces of a line nobody has claimed. All of them when nobody spoke of it. */
export function unclaimed(bill: Bill, split: Split, i: number): number {
  const who = split.who[i] ?? [];
  const count = bill.lines[i]?.count ?? 1;
  if (!who.length || who.some((e) => e.name === SOMEONE)) return count;
  // Whoever has no number shares what the others left.
  if (who.some((e) => e.pieces === null)) return 0;
  return Math.max(0, count - who.reduce((sum, e) => sum + e.pieces!, 0));
}

/** How much of a line each one had, as weights. */
function weights(who: Eater[], count: number): number[] {
  const said = who.reduce((sum, e) => sum + (e.pieces ?? 0), 0);
  const silent = who.filter((e) => e.pieces === null).length;
  const left = count - said;
  return who.map((e) => e.pieces ?? (left > 0 ? left / silent : 1));
}

export interface Portion {
  name: string;
  /** Paise to pay, with a part of the tax and charges. */
  paise: number;
  /** Lines of the bill this one had. */
  had: number[];
}

/**
 * What everyone pays. Tax, charges and discount follow what each one had.
 * Whole rupees, and whoever paid the shop takes the loose change, so all of it adds up to the bill.
 */
export function portions(bill: Bill, split: Split): Portion[] {
  const total = toPaise(bill.total);
  const found: { name: string; exact: number; had: number[]; fixed: boolean }[] = [];
  const at = (name: string) => {
    let one = found.find((f) => same(f.name, name));
    if (!one) found.push(one = { name, exact: 0, had: [], fixed: false });
    return one;
  };
  split.who.forEach((who, i) => {
    const line = bill.lines[i] ?? { count: 1, amount: bill.total };
    const each = weights(who, line.count);
    const all = each.reduce((sum, w) => sum + w, 0);
    who.forEach((eater, k) => {
      const one = at(eater.name);
      one.exact += (toPaise(line.amount) * each[k]!) / all;
      if (!one.had.includes(i)) one.had.push(i);
    });
  });
  for (const { name, amount } of split.fixed) Object.assign(at(name), { exact: toPaise(amount), fixed: true });

  const sum = (of: typeof found) => of.reduce((all, f) => all + f.exact, 0);
  const said = sum(found.filter((f) => f.fixed));
  const open = found.filter((f) => !f.fixed);
  const scale = sum(open) > 0 ? Math.max(0, total - said) / sum(open) : 0;
  // An even split is exact to the paisa, like any other shared bill in the book. Three friends without names are three.
  const heads = (f: (typeof found)[number]) => Math.max(1, ...split.who.map((who) => who.filter((e) => same(e.name, f.name)).length));
  const even = !split.fixed.length && found.every((f) => Math.abs(f.exact / heads(f) - found[0]!.exact / heads(found[0]!)) < 0.01);
  const unit = even ? 1 : 100;
  const paid = found.map((f) => ({ name: f.name, had: f.had, paise: f.fixed ? f.exact : Math.floor((f.exact * scale) / unit + 1e-6) * unit }));
  const loose = total - paid.reduce((all, p) => all + p.paise, 0);
  const shop = split.payer ?? ME;
  const takes = paid.find((p) => same(p.name, shop)) ?? [...paid].sort((a, b) => b.paise - a.paise)[0];
  if (takes) takes.paise += loose;
  return paid.sort((a, b) => Number(b.name === ME) - Number(a.name === ME));
}

/** Whole rupees nobody pays, when every person on the bill said an amount. "Rahul pays 1000 and I pay 1000", of ₹2,800. */
export function leftOver(bill: Bill, split: Split): number {
  const names = split.who.flat().map((e) => e.name);
  if (!split.fixed.length || !names.length || names.some((name) => !split.fixed.some((f) => same(f.name, name)))) return 0;
  return Math.max(0, Math.floor((toPaise(bill.total) - split.fixed.reduce((sum, f) => sum + toPaise(f.amount), 0)) / 100));
}

/** What is wrong with the amounts people said, or null. */
export function tooMuch(bill: Bill, { fixed }: Split): boolean {
  return fixed.reduce((sum, f) => sum + toPaise(f.amount), 0) > toPaise(bill.total);
}

/** The bill as one entry of the book. null while a line belongs to nobody, or when none of it is the user's money. */
export function entryFor(bill: Bill, split: Split): Entry | null {
  if (tooMuch(bill, split) || leftOver(bill, split) || split.who.some((_, i) => unclaimed(bill, split, i) > 0)) return null;
  const all = portions(bill, split);
  const mine = all.find((p) => p.name === ME)?.paise ?? 0;
  const others = all.filter((p) => p.name !== ME && p.paise > 0);
  if (split.payer && !mine) return null;
  const share = ({ name, paise }: Portion) => ({ name, share: paise / 100 });
  const payer = split.payer && (others.find((p) => same(p.name, split.payer!)) ?? { name: split.payer, paise: 0, had: [] });
  const { days_ago: _, ...entry } = equalParts({
    kind: payer ? "they_paid" : others.length ? "split" : "spent",
    amount: bill.total, title: bill.shop, category: bill.category,
    // Whoever paid comes first, because that is who the money is owed to.
    people: payer ? [payer, ...others.filter((p) => !same(p.name, payer.name))].map(share) : others.map(share),
    heads: null, my_share: payer || others.length ? mine / 100 : null, days_ago: 0,
  });
  return { ...entry, day: bill.day };
}

/** What Mudra still has to know before the bill can go in the book. */
export function stillOpen(bill: Bill, split: Split): string | null {
  if (tooMuch(bill, split)) return `That is more than the bill of ₹${bill.total.toLocaleString("en-IN")}. Say it again?`;
  const open = split.who.flatMap((_, i) => {
    const left = unclaimed(bill, split, i);
    const line = bill.lines[i];
    if (!left) return [];
    if (!line) return ["it"];
    return [left < line.count ? `the other ${left > 1 ? `${left} ` : ""}${line.name}` : line.name];
  });
  const short = leftOver(bill, split);
  if (!open.length) return short ? `Who pays the other ₹${short.toLocaleString("en-IN")}?` : null;
  if (split.who.every((who) => !who.length)) return "Who had what?";
  if (split.who.every((who, i) => !unclaimed(bill, split, i) || who.some((e) => e.name === SOMEONE) && who.some((e) => e.name === ME))) return "Who shared it with you, or how many were you?";
  const list = new Intl.ListFormat("en-IN").format(open.length > 4 ? [...open.slice(0, 3), `${open.length - 3} more`] : open);
  return `Who had ${list}?`;
}

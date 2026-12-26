import assert from "node:assert/strict";
import { test } from "node:test";
import { rewrite, together, type Done, type Shared } from "../src/listen.ts";
import { sorted, type Known } from "../src/sort.ts";
import { allMine, entryFor, follow, nobody, type Bill, type Split } from "../src/split.ts";
import type { Entry } from "../src/ledger.ts";

const bill = (shop: string, total: number): Bill => ({ shop, category: "food", day: "2026-12-25", total, charges: 0, lines: [{ name: "Tea", count: 1, amount: total / 2 }, { name: "Toast", count: 1, amount: total / 2 }] });
const [cafe, stall] = [bill("Cafe", 200), bill("Stall", 100)];
const bills: Known[] = [{ bill: cafe, split: nobody(cafe), id: null }, { bill: stall, split: allMine(stall), id: "s1" }];
type Part = [words: string, about: string, bill: number | null, more?: { thing?: string; names_bill?: string; price?: string; sign?: string }];
const cut = (said: string, ...parts: Part[]) => {
  const got = sorted({ parts: parts.map(([words, about, n, more]) => ({ words, about, bill: n, thing: null, names_bill: null, price: null, sign: null, ...more })) }, said, bills, true);
  return [...got.bills.map((b) => [b.bill.bill.shop, b.words]), got.others];
};

test("each part of a sentence goes to what it is about", () => {
  assert.deepEqual(cut("the tea was mine", ["the tea was mine", "bill", 1]), [["Cafe", "the tea was mine"], null]);
  assert.deepEqual(cut("tea 20", ["tea 20", "payment", null, { thing: "tea", price: "20" }]), ["tea 20"]);
  assert.deepEqual(cut("the Stall bill was 90", ["the Stall bill was 90", "bill", 2, { names_bill: "Stall bill", price: "90" }]), [["Stall", "the Stall bill was 90"], null]);
  assert.deepEqual(cut("Auto 80, and the tea was mine", ["Auto 80", "payment", null, { price: "80" }], ["the tea was mine", "bill", 1, { thing: "tea" }]), [["Cafe", "the tea was mine"], "Auto 80"]);
  assert.deepEqual(cut("delete the auto, and the tea was mine", ["delete the auto", "entry", null], ["the tea was mine", "bill", 1]), [["Cafe", "the tea was mine"], "delete the auto"]);
});

test("a thing and a price is a new payment, also when it is on the bill", () => {
  assert.deepEqual(cut("toast 28", ["toast 28", "bill", 1, { thing: "toast", price: "28" }]), ["toast 28"]);
  assert.deepEqual(cut("toast २८", ["toast २८", "bill", 1, { thing: "toast", price: "२८", sign: "२८" }]), ["toast २८"]);
  assert.deepEqual(cut("the toast was 28", ["the toast was 28", "bill", 1, { thing: "toast", price: "28", sign: "was" }]), [["Cafe", "the toast was 28"], null]);
  assert.deepEqual(cut("toast", ["toast", "bill", 1, { thing: "toast" }]), [["Cafe", "toast"], null]);
  assert.deepEqual(cut("toast forty", ["toast forty", "bill", 1, { thing: "toast", price: "forty" }]), ["toast forty"]);
  assert.deepEqual(cut("Dolo 650 papa", ["Dolo 650 papa", "bill", 1, { thing: "Dolo 650" }]), [["Cafe", "Dolo 650 papa"], null], "650 is part of the name");
  assert.deepEqual(cut("சோடா 40", ["\u0b9a\u0bc7\u0bbe\u0b9f\u0bbe 40", "bill", 1, { thing: "\u0b9a\u0bc7\u0bbe\u0b9f\u0bbe", price: "40" }]), ["சோடா 40"], "the same letters, stored in another way");
  assert.deepEqual(cut("प्रिया 340", ["प्रिया 340", "bill", 1, { price: "340", sign: "340" }]), [["Cafe", "प्रिया 340"], null], "a person and a price is a part of the bill");
});

test("without a price nothing new was bought", () => {
  assert.deepEqual(cut("Rahul paid", ["Rahul paid", "payment", null]), [["Cafe", "Rahul paid"], null]);
  assert.deepEqual(cut("no, the tea was mine too", ["no, the tea", "other", null, { thing: "tea" }], ["was mine too", "bill", 1]), [["Cafe", "no, the tea was mine too"], null]);
  assert.deepEqual(cut("Rahul paid me back, the Stall toast was mine", ["Rahul paid me back", "payment", null], ["the Stall toast was mine", "bill", 2]), [["Stall", "the Stall toast was mine"], "Rahul paid me back"]);
  const inBook = sorted({ parts: [{ words: "Rahul paid", about: "payment", bill: null }] }, "Rahul paid", bills.slice(1), true);
  assert.equal(inBook.others, "Rahul paid", "a bill in the book is paid already, so he pays his part back");
});

test("a word may be quoted without its ending, and what somebody had is no payment", () => {
  const said = "রিকশা ৪০, আর বিরিয়ানিটা অমিতের ছিল";
  assert.deepEqual(cut(said, ["রিকশা ৪০", "payment", null, { thing: "রিকশা", price: "৪০" }], ["আর বিরিয়ানিটা অমিতের ছিল", "bill", 1, { thing: "বিরিয়ানি", sign: "অমিতের" }]), [["Cafe", "আর বিরিয়ানিটা অমিতের ছিল"], "রিকশা ৪০"]);
  const inBook = sorted({ parts: [{ words: "Auto 90", about: "payment", bill: null, thing: "Auto", price: "90" }, { words: "Rahul drank the tea", about: "payment", bill: null, thing: "tea" }] }, "Auto 90, Rahul drank the tea", bills.slice(1), true);
  assert.deepEqual([inBook.bills.map((b) => b.words), inBook.others, inBook.after], [["Rahul drank the tea"], "Auto 90", undefined]);
  const asks = sorted({ parts: [{ words: "the tea was Rahul's", about: "bill", bill: 1, thing: "tea" }, { words: "so how much does he owe me", about: "question", bill: null }] }, "the tea was Rahul's, so how much does he owe me", bills, true);
  assert.equal(asks.after, true, "the answer needs the new book");
});

test("half of what was just bought is not half of the bill", () => {
  assert.deepEqual(cut("Auto 80, and the bill was 190", ["Auto 80", "payment", null, { thing: "Auto", price: "80" }], ["and the bill was 190", "bill", 1, { names_bill: "bill", price: "190" }]), [["Cafe", "and the bill was 190"], "Auto 80"]);
  assert.deepEqual(cut("Lunch 400 yesterday, half is Rahul's", ["Lunch 400 yesterday", "payment", null, { thing: "Lunch", price: "400" }], ["half is Rahul's", "bill", 1, { sign: "Rahul's" }]), ["Lunch 400 yesterday, half is Rahul's"]);
});

test("a cut that loses or changes words is not used", () => {
  const said = "Auto 80, and the tea was Rahul's and the toast was mine";
  assert.deepEqual(cut(said, ["Auto 80", "payment", null, { price: "80" }], ["the tea was mine", "bill", 1]), [said]);
  assert.deepEqual(cut(said, ["Auto 80", "payment", null, { price: "80" }], ["the tea was Rahul's", "bill", 1]), [said]);
  assert.deepEqual(cut("the tea was mine", ["tea mine", "bill", 1]), [["Cafe", "the tea was mine"], null], "one part is always the whole sentence");
  assert.deepEqual(cut("hello"), ["hello"]);
  assert.deepEqual(cut("the tea was mine", ["the tea was mine", "bill", 7]), [["Cafe", "the tea was mine"], null]);
});

const half: Split = { ...nobody(cafe), who: cafe.lines.map(() => [{ name: "me", pieces: null }, { name: "Rahul", pieces: null }]) };
const entry = { ...entryFor(cafe, half)!, id: "c1" } as Entry;

test("a bill follows its entry, and knows when somebody's part was changed by hand", () => {
  const paper = { bill: cafe, split: half };
  const named = follow(paper, { ...entry, title: "Lunch", day: "2026-12-24" });
  assert.deepEqual([named.bill.shop, named.bill.day, named.edited], ["Lunch", "2026-12-24", undefined]);
  const dearer = follow(paper, { ...entry, amount: 300 });
  assert.deepEqual([dearer.bill.total, dearer.bill.charges], [300, null]);
  const other = follow(paper, { ...entry, kind: "split", people: [{ name: "Rahul", share: 40 }], my_share: null, heads: null });
  assert.equal(other.edited, true);
  assert.equal(follow(other, entry).edited, undefined, "until the parts are right again");
});

test("another total is shared out by the bill, not rounded person by person", () => {
  const hotel: Bill = { ...cafe, total: 1281, charges: 61, lines: [{ name: "Tikka", count: 2, amount: 1130 }, { name: "Puranpoli", count: 1, amount: 90 }] };
  const split: Split = { ...nobody(hotel), who: [half.who[0]!, [{ name: "me", pieces: null }]] };
  const old = { ...entryFor(hotel, split)!, id: "h1", paper: { bill: hotel, split } } as Entry;
  const only = { amount: null, title: null, category: null, kind: null, payer: null, people: null, equally: false, heads: null, my_share: null, days_ago: null };
  const now = rewrite(old, { ...only, amount: 1300 }, "2026-12-26")!;
  assert.deepEqual(now.people, entryFor({ ...hotel, total: 1300, charges: null }, split)!.people);
  assert.deepEqual([now.amount, now.paper!.bill.total, now.paper!.edited], [1300, 1300, undefined]);
  assert.equal(rewrite(old, { ...only, people: [{ name: "Rahul", share: 100 }] }, "2026-12-26")!.paper!.edited, true, "a part that they say themselves is a change by hand");
});

test("a bill and other things in one sentence become one answer", () => {
  const nothing: Done = { type: "done", heard: "", added: [], changed: [], removed: [], hand: null, goal: null, question: null };
  const auto = { ...entry, title: "Auto" } as unknown as Done["added"][number];
  const shared: Shared = { type: "bill", heard: "both", id: null, bill: cafe, split: half, question: null, done: { ...nothing, added: [{ ...auto, title: "Cafe" }] }, also: null };
  const both = together(shared, { ...nothing, added: [auto], question: "How much was the tea?" });
  assert.deepEqual([both.done!.added.map((e) => e.title), both.also], [["Cafe", "Auto"], "How much was the tea?"]);
  const open = together({ ...shared, done: null, question: "Who had Tea?" }, { ...nothing, added: [auto] });
  assert.deepEqual([open.done!.added.length, open.question], [1, "Who had Tea?"]);
  assert.equal(together(shared, { type: "answer", heard: "", text: "₹80", language: "en-IN", verdict: null }).also, "₹80");
  const second = together(shared, { ...shared, bill: stall, done: null, question: "Who had Toast?" });
  assert.equal(second.also, "Stall: Who had Toast?");
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { facts, inOwnScript, invented, numbers } from "../src/assistant.ts";
import type { Entry } from "../src/ledger.ts";

const e = (day: string, over: Partial<Entry>): Entry => ({
  day, kind: "spent", amount: 100, title: "Tea", category: "food",
  people: [], heads: null, my_share: null, ...over,
});

test("numbers are read in any script and comma style", () => {
  assert.deepEqual(numbers("₹1,25,000 आणि ₹२,५०० and 3.5"), [125000, 2500, 3.5]);
  for (const text of ["₹১,২৯০", "₹੧,੨੯੦", "₹૧,૨૯૦", "₹୧,୨୯୦", "₹௧,௨௯௦", "₹౧,౨౯౦", "₹೧,೨೯೦", "₹൧,൨൯൦"]) {
    assert.deepEqual(numbers(text), [1290], text);
  }
});

test("a number that is not in the facts is caught", () => {
  assert.deepEqual(invented("तुम्ही ₹4,200 खर्च केले", "spent ₹4,200"), []);
  assert.deepEqual(invented("You spent ₹4,300", "spent ₹4,200"), [4300]);
  assert.deepEqual(invented("আপনি ₹৪,৩০০ খরচ করেছেন", "spent ₹4,200"), [4300]);
  assert.deepEqual(invented("2 more days", "nothing"), []);
});

test("a search only counts what matches", () => {
  const book = [e("2026-12-01", {}), e("2026-12-02", { title: "Petrol", category: "transport", amount: 500 })];
  const look = { from: "2026-12-01", to: "2026-12-31", category: null, person: null, words: "petrol" };
  const lines = facts({ looks: [look], buy: null }, book, { opening: 0, goal: 0 }, "2026-12-10");
  assert.match(lines.at(-1)!, /1 entries, spent ₹500/);
});

test("buying advice comes from the sums", () => {
  const book = [e("2026-12-01", { kind: "received", amount: 1000 })];
  const lines = facts({ looks: [], buy: 3000 }, book, { opening: 0, goal: 0 }, "2026-12-10");
  assert.match(lines.find((l) => l.startsWith("Buying"))!, /No, money would run out.*short by ₹2,000/);
});

test("no buying advice when the book doesn't know the money in hand", () => {
  const lines = facts({ looks: [], buy: 1500 }, [e("2026-12-01", {})], { opening: 0, goal: 0 }, "2026-12-10");
  assert.match(lines[0]!, /not known/);
  assert.match(lines.at(-1)!, /can't be judged yet/);
});

test("a new book that was never told the money in hand gives no advice, but ₹0 is an answer", () => {
  assert.match(facts({ looks: [], buy: 1500 }, [], { opening: null, goal: 0 }, "2026-12-10").at(-1)!, /can't be judged yet/);
  assert.match(facts({ looks: [], buy: 1500 }, [], { opening: 0, goal: 0 }, "2026-12-10").join("\n"), /No, money would run out/);
});

test("an answer is in the script of its language", () => {
  assert.ok(inOwnScript("हो, तू ₹3,000 चे shoes घेऊ शकतोस.", "mr-IN"));
  assert.ok(inOwnScript("You spent ₹400 on भाजी this month.", "en-IN"));
  assert.ok(!inOwnScript("Abhi nahi bol sakte.", "hi-IN"));
  assert.ok(!inOwnScript("अभी नहीं, budget कम है.", "en-IN"));
  assert.ok(!inOwnScript("₹400", "en-IN"));
});

test("a loan is never listed among the biggest expenses", () => {
  const book = [
    e("2026-12-01", { title: "Loan", kind: "lent", amount: 5000, people: [{ name: "Amit", share: null }] }),
    e("2026-12-02", { title: "Dinner", kind: "split", amount: 900, people: [{ name: "Riya", share: null }] }),
  ];
  const look = { from: "2026-12-01", to: "2026-12-31", category: null, person: null, words: null };
  const lines = facts({ looks: [look], buy: null }, book, { opening: 0, goal: 0 }, "2026-12-10");
  assert.match(lines.at(-1)!, /Biggest: Dinner ₹450 on 2026-12-02$/);
});

test("paying every month is judged against what a usual month keeps", () => {
  const book = [
    e("2026-12-01", { title: "Salary", kind: "received", category: "salary", amount: 30000 }),
    e("2026-12-01", { title: "Rent", category: "rent", amount: 15000 }),
    e("2026-12-02", { amount: 2000 }),
  ];
  // On the 20th that is ₹100 a day, so a usual month keeps ₹12,000.
  const says = (amount: number, months: number | null) =>
    facts({ looks: [], buy: null, monthly: { amount, months } }, book, { opening: 0, goal: 5000 }, "2026-12-20").at(-1)!;
  assert.match(says(3000, 12), /for 12 months, ₹36,000 in all: Yes, ₹9,000 would still be left/);
  assert.match(says(8000, null), /every month: They can pay it, but ₹4,000 would be left/);
  assert.match(says(15000, null), /No, they would be short by ₹3,000/);
});

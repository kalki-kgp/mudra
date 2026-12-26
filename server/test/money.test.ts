import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { corrected, effect, type Effect, type Fix, type Heard } from "../src/money.ts";

// The iPhone app runs the same file, so both always agree on who owes what.
const vectors = JSON.parse(
  readFileSync(new URL("../../shared/money-vectors.json", import.meta.url), "utf8"),
) as { name: string; heard: Partial<Heard>; effect: Effect }[];

const heard = (over: Partial<Heard>): Heard => ({
  kind: "spent", amount: 0, title: "x", category: "other",
  people: [], heads: null, my_share: null, days_ago: 0, ...over,
});

for (const v of vectors) test(v.name, () => assert.deepEqual(effect(heard(v.heard)), v.effect));

test("a split never loses a paisa", () => {
  for (let amount = 1; amount <= 50; amount++) {
    for (let heads = 2; heads <= 7; heads++) {
      const x = effect(heard({ kind: "split", amount: amount / 7, heads }));
      assert.equal(x.spend + x.debts.reduce((sum, d) => sum + d.paise, 0), x.out);
    }
  }
});

const nothing: Fix = { amount: null, title: null, category: null, kind: null, payer: null, people: null, equally: false, heads: null, my_share: null, days_ago: null };
const names = (...all: string[]) => all.map((name) => ({ name, share: null }));
const owes = (was: Partial<Heard>, fix: Partial<Fix>) =>
  effect(corrected(heard(was), { ...nothing, ...fix })).debts.map((d) => [d.name, d.paise / 100]);

test("a corrected bill is shared again, unless a part was said", () => {
  const half = { kind: "split", amount: 1200, people: names("Rahul") } as const;
  assert.deepEqual(owes(half, { amount: 800 }), [["Rahul", 400]]);
  assert.deepEqual(owes(half, { people: names("Rahul", "Priya") }), [["Rahul", 400], ["Priya", 400]]);
  // ₹600 was the old equal part. Said now, it is a part of its own.
  assert.deepEqual(owes(half, { amount: 1000, people: [{ name: "Rahul", share: 600 }] }), [["Rahul", 600]]);
  // "No, split it equally" is the only way to take a part back.
  assert.deepEqual(owes({ ...half, people: [{ name: "Rahul", share: 60 }], my_share: 1000 }, { equally: true }), [["Rahul", 600]]);
  // A part that was said before stays.
  assert.deepEqual(owes({ ...half, people: [{ name: "Rahul", share: 500 }] }, { amount: 1000, people: names("rahul", "Priya") }), [["rahul", 500], ["Priya", 250]]);
});

test("a correction can change who paid and who was there", () => {
  const five = { kind: "split", amount: 800, people: [{ name: "Rahul", share: 60 }, ...names("Priya", "Sagar")], heads: 5 } as const;
  const now = { ...five, people: [...five.people] };
  assert.deepEqual(owes(now, { payer: "priya" }), [["Priya", -185]]);
  // One of the five wasn't there, so four share it.
  assert.deepEqual(owes({ ...now, people: names("Rahul", "Priya", "Sagar") }, { people: names("Rahul", "Priya") }), [["Rahul", 200], ["Priya", 200], ["Friends", 200]]);
  const theirs = { kind: "they_paid", amount: 900, people: names("Sagar") } as const;
  assert.deepEqual(owes({ ...theirs, people: names("Sagar") }, { people: names("Amit", "Sagar") }), [["Sagar", -300]]);
  assert.deepEqual(owes({ ...theirs, people: names("Sagar") }, { kind: "split" }), [["Sagar", 450]]);
  assert.deepEqual(owes({ kind: "spent", amount: 120 }, { people: names("Rahul") }), [["Rahul", 60]]);
  assert.deepEqual(owes({ kind: "spent", amount: 120 }, { heads: 4 }), [["Friends", 90]]);
  assert.deepEqual(owes({ kind: "split", amount: 120, people: names("Rahul") }, { kind: "spent" }), []);
});

test("a correction leaves everything else as it was", () => {
  const was = heard({ kind: "split", amount: 1200, title: "Dinner", category: "food", people: [{ name: "Rahul", share: 500 }], heads: 3, my_share: 300, days_ago: 4 });
  assert.deepEqual(corrected(was, nothing), was);
  assert.deepEqual(corrected(was, { ...nothing, title: "Lunch" }), { ...was, title: "Lunch" });
});

test("another total for a bill whose parts are all known changes them in proportion", () => {
  const bill = { ...heard({ kind: "split", amount: 2800, people: [{ name: "Rahul", share: 1650 }] }), my_share: 1150 };
  assert.deepEqual(effect(corrected(bill, { ...nothing, amount: 2700 })).debts, [{ name: "Rahul", paise: 1591_00 }]);
  assert.deepEqual(effect(corrected(bill, { ...nothing, amount: 5600 })).debts, [{ name: "Rahul", paise: 3300_00 }]);
  // One part alone stays what it was.
  assert.deepEqual(effect(corrected({ ...bill, my_share: null }, { ...nothing, amount: 2700 })).debts, [{ name: "Rahul", paise: 1650_00 }]);
});

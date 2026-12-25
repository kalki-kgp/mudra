import assert from "node:assert/strict";
import { test } from "node:test";
import { detail, exampleBook, lastOfMonth, line, partsProblem, peopleIn, rupees } from "../../web/src/book.ts";
import { addDays, canBuy, type Entry } from "../src/ledger.ts";

const e = (over: Partial<Entry>): Entry => ({
  day: "2026-12-26", kind: "spent", amount: 900, title: "Dinner", category: "food",
  people: [], heads: null, my_share: null, ...over,
});
const people = (...names: string[]) => names.map((name) => ({ name, share: null }));

test("on any day of the year, the example's shoes are affordable but miss the goal", () => {
  for (let i = 0, day = "2026-12-26"; i < 400; i++, day = addDays(day, 1)) {
    const { entries, settings } = exampleBook(day);
    assert.equal(canBuy(entries, settings, day, 3_000).verdict, "tight", day);
    assert.ok(entries.every((x) => x.day <= day), day);
  }
});

test("parts of a bill are checked to the paisa", () => {
  const split = (amount: number, theirs: number | null, mine: number | null) =>
    partsProblem(e({ kind: "split", amount, my_share: mine, people: [{ name: "Rahul", share: theirs }] }));
  for (let bill = 2; bill <= 60_000; bill += 7) {
    for (const part of [1, Math.floor(bill / 3), Math.floor(bill / 2), bill - 1]) {
      const [amount, theirs, mine] = [bill / 100, part / 100, (bill - part) / 100];
      assert.equal(split(amount, theirs, mine), null, `${amount} = ${theirs} + ${mine}`);
      assert.match(split(amount, theirs, mine + 0.01)!, /more than the bill/);
      assert.match(split(amount, theirs, (bill - part - 1) / 100)!, /Leave one empty/);
    }
  }
  assert.equal(split(392.29, 187.34, 204.95), null);
  assert.equal(split(1200, 500, null), null);
});

test("the last day of a month", () => {
  assert.equal(lastOfMonth("2026-12"), "2026-12-31");
  assert.equal(lastOfMonth("2027-02"), "2027-02-28");
  assert.equal(lastOfMonth("2028-02"), "2028-02-29");
});

test("paise show only when there are some", () => {
  assert.equal(rupees(125_000), "₹1,250");
  assert.equal(rupees(3_334), "₹33.34");
});

test("each kind says what it means for the other person", () => {
  assert.equal(detail(e({})), null);
  assert.equal(detail(e({ kind: "split", people: people("Rahul") })), "Rahul owes you ₹450");
  assert.equal(detail(e({ kind: "split", people: people("Rahul", "Priya") })), "Rahul and Priya owe you ₹300 each");
  assert.equal(detail(e({ kind: "split", heads: 3 })), "Friends owe you ₹600");
  assert.equal(detail(e({ kind: "they_paid", people: people("Sagar") })), "Sagar paid, you owe ₹450");
  assert.equal(detail(e({ kind: "got_back", people: people("Amit") })), "Amit paid you back");
});

test("settling brings a person to zero", () => {
  const entries = [e({ kind: "split", people: people("Rahul") }), e({ kind: "got_back", amount: 450, people: people("rahul") })];
  assert.deepEqual(peopleIn({ entries: entries.map(line), settings: { opening: 0, goal: 0 } }), []);
});

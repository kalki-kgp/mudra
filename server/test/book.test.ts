import assert from "node:assert/strict";
import { test } from "node:test";
import { detail, exampleBook, lastOfMonth, line, peopleIn, rupees } from "../../web/src/book.ts";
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

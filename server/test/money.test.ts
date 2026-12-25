import assert from "node:assert/strict";
import { test } from "node:test";
import { effect, type Heard } from "../src/money.ts";

const heard = (over: Partial<Heard>): Heard => ({
  kind: "spent", amount: 100, title: "x", category: "other",
  people: [], heads: null, my_share: null, days_ago: 0, ...over,
});
const p = (name: string, share: number | null = null) => ({ name, share });

test("a plain spend leaves my pocket and counts as mine", () => {
  const e = effect(heard({ amount: 80 }));
  assert.deepEqual(e, { out: 8000, in: 0, spend: 8000, income: 0, debts: [] });
});

test("salary is income, borrowed money is not", () => {
  assert.equal(effect(heard({ kind: "received", amount: 5000 })).income, 500000);
  const b = effect(heard({ kind: "borrowed", amount: 5000, people: [p("Amit")] }));
  assert.equal(b.income, 0);
  assert.equal(b.in, 500000);
  assert.deepEqual(b.debts, [{ name: "Amit", paise: -500000 }]);
});

test("half each with one friend", () => {
  const e = effect(heard({ kind: "split", amount: 1250, people: [p("Rahul")] }));
  assert.equal(e.out, 125000);
  assert.equal(e.spend, 62500);
  assert.deepEqual(e.debts, [{ name: "Rahul", paise: 62500 }]);
});

test("an uneven split loses no paisa", () => {
  const e = effect(heard({ kind: "split", amount: 100, people: [p("A"), p("B")] }));
  const owed = e.debts.reduce((s, d) => s + d.paise, 0);
  assert.equal(e.spend + owed, 10000);
  assert.equal(e.spend, 3334);
});

test("a stated part is kept and the rest is mine", () => {
  const e = effect(heard({ kind: "split", amount: 900, people: [p("Riya", 200)] }));
  assert.equal(e.spend, 70000);
  assert.deepEqual(e.debts, [{ name: "Riya", paise: 20000 }]);
});

test("four people, one named: the others are kept as friends", () => {
  const e = effect(heard({ kind: "split", amount: 800, people: [p("Sam")], heads: 4 }));
  assert.equal(e.spend, 20000);
  assert.deepEqual(e.debts, [{ name: "Sam", paise: 20000 }, { name: "Friends", paise: 40000 }]);
});

test("paid entirely for someone else", () => {
  const e = effect(heard({ kind: "split", amount: 500, people: [p("Aai")], my_share: 0 }));
  assert.equal(e.spend, 0);
  assert.deepEqual(e.debts, [{ name: "Aai", paise: 50000 }]);
});

test("they paid: nothing leaves my pocket, I owe my part", () => {
  const e = effect(heard({ kind: "they_paid", amount: 900, people: [p("Rahul")], heads: 3 }));
  assert.equal(e.out, 0);
  assert.equal(e.spend, 30000);
  assert.deepEqual(e.debts, [{ name: "Rahul", paise: -30000 }]);
});

test("a loan returned in full settles to zero", () => {
  const lent = effect(heard({ kind: "lent", amount: 2500, people: [p("Amit")] }));
  const back = effect(heard({ kind: "got_back", amount: 2500, people: [p("Amit")] }));
  assert.equal(lent.debts[0]!.paise + back.debts[0]!.paise, 0);
  assert.equal(lent.spend + back.spend, 0);
});

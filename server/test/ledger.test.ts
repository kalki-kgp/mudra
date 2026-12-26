import assert from "node:assert/strict";
import { test } from "node:test";
import { balances, canBuy, month, monthlyFor, pocket, usualMonth, weekday, type Entry } from "../src/ledger.ts";

const e = (day: string, over: Partial<Entry>): Entry => ({
  day, kind: "spent", amount: 100, title: "x", category: "food",
  people: [], heads: null, my_share: null, ...over,
});
const amit = [{ name: "Amit", share: null }];
const none = { opening: 0, goal: 0 };

test("balances join one person across spellings of case and drop settled people", () => {
  const b = balances([
    e("2026-12-01", { kind: "lent", amount: 500, people: amit }),
    e("2026-12-02", { kind: "got_back", amount: 200, people: [{ name: "amit", share: null }] }),
    e("2026-12-02", { kind: "borrowed", amount: 50, people: [{ name: "Riya", share: null }] }),
    e("2026-12-03", { kind: "paid_back", amount: 50, people: [{ name: "Riya", share: null }] }),
  ]);
  assert.deepEqual([...b], [["Amit", 30000]]);
});

test("money in hand counts loans, spending counts only my part", () => {
  const list = [
    e("2026-12-01", { kind: "received", amount: 1000 }),
    e("2026-12-02", { kind: "split", amount: 400, people: amit }),
  ];
  assert.equal(pocket(list, { opening: 100, goal: 0 }), 70000);
  assert.equal(month(list, "2026-12-10").now.spend, 20000);
});

test("last month is compared up to the same day, also from a longer month", () => {
  const list = [e("2026-02-28", {}), e("2026-02-10", {}), e("2026-03-31", {})];
  assert.equal(month(list, "2026-03-10").before.count, 1);
  assert.equal(month(list, "2026-03-31").before.count, 2);
  assert.equal(month([e("2025-12-05", {})], "2026-01-05").before.count, 1);
});

test("rent does not make the daily pace look high", () => {
  const list = [e("2026-12-01", { amount: 14000, category: "rent" }), e("2026-12-05", { amount: 1000 })];
  assert.equal(month(list, "2026-12-10").dailyPace, 10000);
});

test("yes, tight and no", () => {
  const list = [e("2026-12-01", { kind: "received", amount: 10000 }), e("2026-12-05", { amount: 1000 })];
  // 9000 in hand on the 10th, 100 a day for 21 days = 2100 still needed.
  const ask = (price: number, goal: number) => canBuy(list, { ...none, goal }, "2026-12-10", price);
  assert.equal(ask(3000, 2000).verdict, "yes");
  assert.equal(ask(3000, 5000).verdict, "tight");
  assert.equal(ask(8000, 0).verdict, "no");
  assert.equal(ask(3000, 0).left, 390000);
  assert.equal(ask(3000, 0).daysOfSpending, 30);
});

test("paying back a loan the book never saw starts no debt the other way", () => {
  assert.equal(balances([e("2026-12-01", { kind: "got_back", people: amit })]).size, 0);
  assert.equal(balances([e("2026-12-01", { kind: "paid_back", people: amit })]).size, 0);
  // Told in any order, and rounding up still counts.
  const list = [e("2026-12-05", { kind: "got_back", amount: 500, people: amit }), e("2026-12-01", { kind: "lent", amount: 480, people: amit })];
  assert.deepEqual([...balances(list)], [["Amit", -2000]]);
});

test("a book begun today doesn't spread its first day over the whole month", () => {
  assert.equal(month([e("2026-12-26", { amount: 700 })], "2026-12-26").dailyPace, 10000);
  assert.equal(month([e("2026-12-17", { amount: 700 }), e("2026-12-26", { amount: 300 })], "2026-12-26").dailyPace, 10000);
});

test("an old debt doesn't make a new book look old", () => {
  const list = [e("2026-11-02", { kind: "owes_me", people: amit }), e("2026-12-26", { amount: 700 })];
  assert.equal(month(list, "2026-12-26").dailyPace, 10000);
});

const twoMonths = ["2026-11", "2026-12"].flatMap((m) => [
  e(`${m}-01`, { kind: "received", amount: 30000, category: "salary" }),
  e(`${m}-02`, { amount: 12000, category: "rent" }),
  e(`${m}-05`, { amount: 2000 }),
]);

test("waiting until a month in which it fits, the goal too", () => {
  // On the 20th: ₹100 a day, so ₹1,100 more this month. A usual month keeps 30,000 - 12,000 - 3,000.
  assert.equal(usualMonth(twoMonths, "2026-12-20").keeps, 15_000_00);
  const buy = (price: number, goal: number) => canBuy(twoMonths, { opening: 0, goal }, "2026-12-20", price).from;
  assert.equal(buy(1000, 10000), null, "fits now");
  assert.equal(buy(25000, 10000), "2027-01");
  // 32,000 in hand less 1,100 and 60,000 is 29,100 short, and 39,100 with the goal.
  // The goal has to be kept in every month of waiting too, so only 5,000 a month can go to the price.
  assert.equal(buy(60000, 10000), "2027-08");
  assert.equal(buy(60000, 0), "2027-02");
  assert.equal(buy(60000, 15000), null, "the goal takes all there is");
  assert.equal(buy(10_00_000, 0), null, "too far off to promise");
  const poor = twoMonths.map((x) => (x.kind === "received" ? { ...x, amount: 14000 } : x));
  assert.equal(canBuy(poor, { opening: 0, goal: 0 }, "2026-12-20", 50000).from, null, "waiting doesn't help when nothing is kept");
});

test("a second month, for when the goal is paused", () => {
  const buy = (price: number, goal: number, aim?: { amount: number; by: string }) => {
    const { from, sooner } = canBuy(twoMonths, { opening: 0, goal, aim: aim && { title: "Trip", ...aim } }, "2026-12-20", price);
    return [from, sooner];
  };
  // 29,100 short, and 15,000 kept in a usual month.
  assert.deepEqual(buy(60000, 10000), ["2027-08", "2027-02"]);
  assert.deepEqual(buy(60000, 15000), [null, "2027-02"], "never with the goal, soon without it");
  assert.deepEqual(buy(60000, 0), ["2027-02", null], "no goal to pause");
  assert.deepEqual(buy(25000, 10000), ["2027-01", null], "with the goal paused it fits today");
  assert.deepEqual(buy(1000, 10000), [null, null], "fits now");
  // A trip in March takes 10,000 in December, January and February. Then all 15,000 is free: 59,100 short by then.
  assert.deepEqual(buy(60000, 10000, { amount: 30000, by: "2027-03-20" }), ["2027-04", "2027-02"]);
  // The goal is met without the shoes, but not in time with them.
  assert.deepEqual(buy(60000, 20000, { amount: 60000, by: "2027-03-20" }), ["2027-06", "2027-02"]);
  assert.deepEqual(buy(60000, 30000, { amount: 90000, by: "2027-03-20" }), [null, "2027-02"], "the trip can't be paid for in time, bought or not");
});

test("a sum for a later day becomes an amount for each month", () => {
  const aim = (amount: number, by: string) => monthlyFor({ title: "Trip", amount, by }, "2026-12-26") / 100;
  assert.equal(aim(50000, "2027-06-30"), 8334);
  assert.equal(aim(60000, "2027-12-31"), 5000);
  assert.equal(aim(3000, "2026-12-31"), 3000);
});

test("weekday", () => assert.equal(weekday("2026-12-22"), "Tuesday"));

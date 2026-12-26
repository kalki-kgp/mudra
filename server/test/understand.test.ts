import assert from "node:assert/strict";
import { test } from "node:test";
import { clean as check, daysAgo } from "../src/understand.ts";

const clean = (raw: unknown) => check(raw, "2026-12-26");

const heard = (kind: string) => ({ intent: "log", entries: [{ kind, amount: 500, title: "Loan", people: [{ name: "Amit", share: null }], day: { ago: 1 } }] });

test("an open debt is dated today, because its \"कल\" is tomorrow", () => {
  assert.equal(clean(heard("i_owe")).entries[0]!.days_ago, 0);
  assert.equal(clean(heard("owes_me")).entries[0]!.days_ago, 0);
  assert.equal(clean(heard("lent")).entries[0]!.days_ago, 1);
});

const split = (amount: number, theirs: number | null, mine: number | null) => clean({
  intent: "log", entries: [{ kind: "split", amount, title: "Dinner", people: [{ name: "Rahul", share: theirs }], my_share: mine }],
}).entries[0]!;

test("half of a bill is kept as an equal part, so a corrected bill is shared again", () => {
  for (const e of [split(1200, 600, 600), split(1200, 600, null), split(1200, null, 600)]) {
    assert.deepEqual([e.people[0]!.share, e.my_share], [null, null]);
  }
  // Parts that are not equal were said for a reason.
  assert.equal(split(1200, 500, null).people[0]!.share, 500);
});

test("code counts the days back to the day that was named", () => {
  // 26 December 2026 is a Saturday.
  const ago = (day: unknown) => daysAgo(day, "2026-12-26");
  assert.deepEqual([null, {}, { ago: null, weekday: "Someday" }, { date: 0 }].map(ago), [null, null, null, null]);
  assert.deepEqual([{ ago: 0 }, { ago: 2 }, { ago: 1e9 }].map(ago), [0, 2, 3650]);
  assert.deepEqual([{ weekday: "Friday" }, { weekday: "Sunday" }, { weekday: "Saturday" }].map(ago), [1, 6, 7]);
  // Both said: "today, Saturday", "yesterday, Friday" and "Monday last week".
  assert.deepEqual([{ ago: 0, weekday: "Saturday" }, { ago: 1, weekday: "Friday" }, { ago: 7, weekday: "Monday" }].map(ago), [0, 1, 12]);
  assert.deepEqual([{ date: 12 }, { date: 26 }, { date: 27 }, { date: 31 }].map(ago), [14, 0, 29, 56]);
  assert.deepEqual([{ date: 5, month: 11 }, { date: 29, month: 2 }, { date: 30, month: 2 }].map(ago), [51, 1031, 301]);
  assert.deepEqual([{ month: 11 }, { month: 12 }].map(ago), [26, 0]);
});

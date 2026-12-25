import assert from "node:assert/strict";
import { test } from "node:test";
import { dayInIndia, price, refusal } from "../src/budget.ts";

const limits = { day: 100, visitor: 40 };

test("the day's credits run out for everyone", () => {
  assert.equal(refusal(9_990, 0, 10, limits), null);
  assert.equal(refusal(9_991, 0, 10, limits), "used_up_today");
});

test("one visitor cannot take the whole day", () => {
  assert.equal(refusal(5_000, 3_990, 10, limits), null);
  assert.equal(refusal(5_000, 3_991, 10, limits), "your_share_is_used");
});

test("a long recording costs no more than Saaras's 30 seconds", () => {
  assert.equal(price.speech(6_000_000), 24.5);
  assert.ok(price.speech(20_000) < 5);
});

test("a day starts at midnight in India", () => {
  assert.equal(dayInIndia(Date.parse("2026-12-26T18:29:59Z")), "2026-12-26");
  assert.equal(dayInIndia(Date.parse("2026-12-26T18:30:00Z")), "2026-12-27");
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { clean } from "../src/understand.ts";

const heard = (kind: string) => ({ intent: "log", entries: [{ kind, amount: 500, title: "Loan", people: [{ name: "Amit", share: null }], days_ago: 1 }] });

test("an open debt is dated today, because its \"कल\" is tomorrow", () => {
  assert.equal(clean(heard("i_owe")).entries[0]!.days_ago, 0);
  assert.equal(clean(heard("owes_me")).entries[0]!.days_ago, 0);
  assert.equal(clean(heard("lent")).entries[0]!.days_ago, 1);
});

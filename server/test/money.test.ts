import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { effect, type Effect, type Heard } from "../src/money.ts";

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

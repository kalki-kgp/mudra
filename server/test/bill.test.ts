import assert from "node:assert/strict";
import { test } from "node:test";
import { allMine, entryFor, nobody, stillOpen, type Bill } from "../src/split.ts";

const today = "2026-12-26";
const dinner: Bill = {
  shop: "Mudra Bhojanalay", category: "food", day: "2026-12-25", total: 1281, charges: 61,
  lines: [
    { name: "Paneer Tikka", count: 2, amount: 560 }, { name: "Veg Biryani", count: 1, amount: 260 },
    { name: "Butter Roti", count: 4, amount: 160 }, { name: "Puranpoli", count: 1, amount: 90 }, { name: "Masala Taak", count: 3, amount: 150 },
  ],
};

test("a bill without lines, and one that is all mine", () => {
  const petrol: Bill = { shop: "HP Petrol", category: "transport", day: today, lines: [], total: 500, charges: 0 };
  assert.equal(stillOpen(petrol, nobody(petrol)), "Who had what?");
  assert.deepEqual(entryFor(petrol, allMine(petrol)), { kind: "spent", amount: 500, title: "HP Petrol", category: "transport", people: [], heads: null, my_share: null, day: today });
  assert.equal(entryFor(dinner, allMine(dinner))?.kind, "spent");
});

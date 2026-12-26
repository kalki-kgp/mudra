import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanFound as check, numbered } from "../src/correct.ts";
import type { Entry } from "../src/ledger.ts";

const cleanFound = (raw: unknown, shown: Entry[]) => check(raw, shown, "2026-12-26");
const entry = (id: string, title = id): Entry => ({
  id, day: "2026-12-20", kind: "spent", amount: 100, title, category: "food", people: [], heads: null, my_share: null,
});
const book = [entry("rent"), entry("tea"), entry("auto")];

test("the newest entry is number one", () => {
  const { shown, lines } = numbered(book);
  assert.deepEqual(shown.map((e) => e.id), ["auto", "tea", "rent"]);
  assert.match(lines, /^#1 \| Sunday, 20 December 2026 \| auto \| 100 \| spent\n#2/);
});

test("a very long book is cut at its oldest end", () => {
  const { shown, lines } = numbered(Array.from({ length: 5000 }, (_, i) => entry(String(i), "x".repeat(80))));
  assert.equal(shown[0]!.id, "4999");
  assert.ok(lines.length <= 12_000 && shown.length > 50);
});

test("only entries in the list are changed, and only by what was said", () => {
  const { shown } = numbered(book);
  const found = (raw: object) => cleanFound(raw, shown);
  assert.deepEqual(found({ remove: [1, 1, 3, 9, 0, "x"] }).remove.map((e) => e.id), ["auto", "rent"]);
  const [change] = found({ changes: [{ number: 3, amount: 12000 }] }).changes;
  assert.deepEqual([change!.entry.id, change!.fix!.amount, change!.fix!.title], ["rent", 12000, null]);
  assert.deepEqual(found({ changes: [{ number: 0, amount: 5 }, { number: 9, amount: 5 }, {}, null] }).changes, []);
  // Wrong, but they didn't say what is right.
  assert.equal(found({ changes: [{ number: 1, amount: 0, equally: false }] }).changes[0]!.fix, null);
  assert.equal(found({ changes: [{ number: 1, equally: true }] }).changes[0]!.fix!.equally, true);
  // "Rahul paid me back" is a new payment, and the loan stays what it was.
  assert.deepEqual(found({ changes: [{ number: 1, kind: "got_back" }] }).changes, []);
  // What has to go isn't changed as well.
  assert.deepEqual(found({ remove: [1], changes: [{ number: 1, amount: 5 }] }).changes, []);
  for (const raw of [null, {}, { changes: "all", remove: "all" }]) assert.deepEqual(cleanFound(raw, shown), { named: null, month: null, changes: [], remove: [] });
});

test("an entry in another month than they said is left alone", () => {
  const { shown } = numbered(book);
  assert.deepEqual(cleanFound({ month: 11, remove: [1], changes: [{ number: 2, amount: 900 }] }, shown), { named: null, month: 11, changes: [], remove: [] });
  assert.equal(cleanFound({ month: 12, remove: [1] }, shown).remove.length, 1);
  // "That was in November" gives the day it should have.
  assert.equal(cleanFound({ month: 11, changes: [{ number: 2, day: { ago: 30 } }] }, shown).changes.length, 1);
  // "The December one was 900" doesn't move it to another day, and "on the 5th" stays in its month.
  const moved = (day: object) => cleanFound({ month: 12, changes: [{ number: 1, amount: 900, day }] }, shown).changes[0]?.fix?.days_ago;
  assert.deepEqual([moved({ month: 12 }), moved({}), moved({ date: 5 })], [null, null, moved({ date: 5, month: 12 })]);
});

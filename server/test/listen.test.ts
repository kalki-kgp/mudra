import assert from "node:assert/strict";
import { test } from "node:test";
import { BadRequest, isAnother, readRequest } from "../src/listen.ts";

const form = (meta: object) => {
  const f = new FormData();
  f.set("text", "tea 20");
  f.set("meta", JSON.stringify(meta));
  return f;
};
const tea = { kind: "spent", amount: 20, title: "Tea", category: "food", people: [], heads: null, my_share: null };

test("a day that doesn't exist is refused, not crashed on", async () => {
  for (const today of ["2026-13-01", "2026-02-30", "2026-00-10", "9999-99-99", "today", null]) {
    await assert.rejects(readRequest(form({ today })), BadRequest, String(today));
  }
  assert.equal((await readRequest(form({ today: "2028-02-29" }))).today, "2028-02-29");
});

test("an entry on a day that doesn't exist is left out", async () => {
  const r = await readRequest(form({ today: "2026-12-26", entries: [{ ...tea, day: "2026-02-31" }, { ...tea, day: "2026-12-25" }] }));
  assert.deepEqual(r.entries.map((e) => e.day), ["2026-12-25"]);
});

test("money in hand can be zero, below zero or not told", async () => {
  const opening = async (settings: object) => (await readRequest(form({ today: "2026-12-26", settings }))).settings.opening;
  assert.equal(await opening({ opening: 0 }), 0);
  assert.equal(await opening({ opening: -250.5 }), -250.5);
  assert.equal(await opening({ opening: null }), null);
  assert.equal(await opening({}), null);
});

test("ids come along, so a reply can point at an entry", async () => {
  const r = await readRequest(form({ today: "2026-12-26", entries: [{ ...tea, day: "2026-12-25", id: "a1" }, { ...tea, day: "2026-12-25", id: 7 }] }));
  assert.deepEqual(r.entries.map((e) => e.id), ["a1", undefined]);
});

test("only the last few turns are kept, and broken ones are left out", async () => {
  const talk = async (raw: unknown) => (await readRequest(form({ today: "2026-12-26", talk: raw }))).talk;
  assert.deepEqual(await talk([{ said: "tea 20", reply: "Written" }, { said: "x" }, null, 5]), [{ said: "tea 20", reply: "Written" }]);
  assert.equal((await talk(Array.from({ length: 9 }, (_, i) => ({ said: `s${i}`, reply: "r" })))).at(0)?.said, "s5");
  assert.equal((await talk([{ said: "a".repeat(5000), reply: "r" }]))[0]?.said.length, 300);
  for (const raw of [undefined, null, "talk", {}]) assert.deepEqual(await talk(raw), []);
});

test("a savings aim is kept only when it is whole", async () => {
  const aim = async (raw: unknown) => (await readRequest(form({ today: "2026-12-26", settings: { aim: raw } }))).settings.aim;
  assert.deepEqual(await aim({ title: "Trip", amount: 50000, by: "2027-06-30" }), { title: "Trip", amount: 50000, by: "2027-06-30" });
  for (const raw of [null, {}, { title: "Trip", amount: 0, by: "2027-06-30" }, { title: "Trip", amount: 5, by: "June" }, { amount: 5, by: "2027-06-30" }]) {
    assert.equal(await aim(raw), null, JSON.stringify(raw));
  }
});

test("another person or another day makes it another payment", () => {
  const entry = { id: "a", day: "2026-12-25", kind: "split" as const, amount: 1200, title: "Dinner", category: "food" as const, people: [{ name: "Rahul", share: null }], heads: null, my_share: null };
  const said = (on: number | null, ...names: string[]) =>
    isAnother({ ...entry, amount: 900, days_ago: on ?? 0, on, people: names.map((name) => ({ name, share: null })) }, entry, "2026-12-26");
  assert.deepEqual([said(null), said(1), said(null, "rahul"), said(null, "Rahul", "Neha")], [false, false, false, false]);
  assert.deepEqual([said(0), said(null, "Neha"), said(1, "Neha")], [true, true, true]);
});

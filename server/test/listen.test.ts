import assert from "node:assert/strict";
import { test } from "node:test";
import { type Entry } from "../src/ledger.ts";
import { BadRequest, isAnother, paidInFull, readPhoto, readRequest } from "../src/listen.ts";
import { type Heard } from "../src/money.ts";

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

test("only a JPEG or PNG is read", async () => {
  const send = (bytes: number[], today: string | null = "2026-12-26") => {
    const f = new FormData();
    f.set("photo", new File([new Uint8Array(bytes)], "bill.jpg", { type: "image/jpeg" }));
    if (today) f.set("today", today);
    return readPhoto(f);
  };
  assert.equal((await send([0xff, 0xd8, 0xff, 0xe0, 1])).photo.type, "image/jpeg");
  assert.equal((await send([0x89, 0x50, 0x4e, 0x47, 1])).photo.type, "image/png", "whatever the page called it");
  await assert.rejects(send([0x25, 0x50, 0x44, 0x46, 1]), BadRequest, "a PDF");
  await assert.rejects(send([]), BadRequest);
  await assert.rejects(send([0xff, 0xd8, 0xff], null), BadRequest);
  await assert.rejects(readPhoto(new FormData()), BadRequest);
});

const back = (title: string, kind = "got_back", name = "Rahul") => ({ kind, amount: 0, title, category: "other", days_ago: 0, people: [{ name, share: null }], heads: null, my_share: null }) as Heard;
const shared = (title: string, amount: number, day: string, kind = "split") => ({ kind, amount, title, category: "food", day, id: title, people: [{ name: "Rahul", share: null }], heads: null, my_share: null }) as Entry;

test("'his share of the dinner' is only that dinner, and 'he paid me back' is everything", () => {
  const book = [shared("Movie", 1400, "2026-12-20"), shared("The Blue Door Kitchen", 3300, "2026-12-24")];
  const amount = (title: string, entries = book, kind?: string) => paidInFull(back(title, kind), entries)?.amount ?? null;
  assert.equal(amount("Blue Door share"), 1650);
  assert.equal(amount("Movie share"), 700);
  for (const all of ["Rahul repayment", "Repayment from Rahul", "Loan returned", "His share"]) assert.equal(amount(all), 2350, all);
  assert.equal(amount("Movie share", [...book, { ...shared("Rahul repayment", 2000, "2026-12-25"), kind: "got_back" }]), 350, "never more than he still owes");
  assert.equal(amount("Movie share", book, "paid_back"), null, "I owe him nothing");
  assert.equal(amount("Movie share", [shared("Movie", 600, "2026-12-20", "they_paid")], "paid_back"), 300);
});

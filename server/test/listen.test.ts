import assert from "node:assert/strict";
import { test } from "node:test";
import { numbered } from "../src/correct.ts";
import { type Entry } from "../src/ledger.ts";
import { BadRequest, copiedFrom, isAnother, paidInFull, readPhoto, readRequest, sharing } from "../src/listen.ts";
import { type Heard } from "../src/money.ts";
import { allMine, entryFor, nobody, type Bill, type Split } from "../src/split.ts";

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

const now = (split: Split) => ({ bill: lunch, split });
const lunch: Bill = { shop: "Cafe", category: "food", day: "2026-12-25", total: 210, charges: 10, lines: [{ name: "Tea", count: 2, amount: 40 }, { name: "Toast", count: 1, amount: 160 }] };

test("the bill on the screen comes along, and is checked like any input", async () => {
  const paper = async (bill: unknown) => (await readRequest(form({ today: "2026-12-26", entries: [{ ...tea, day: "2026-12-25", id: "a1" }], bill }))).paper;
  const split = { who: [[{ name: "me", pieces: 1 }, { name: "Rahul", pieces: 1 }], []], payer: null, fixed: [] };
  assert.deepEqual(await paper({ bill: lunch, split, id: "a1" }), { bill: lunch, split, id: "a1" });
  assert.equal((await paper({ bill: lunch, split, id: "gone" }))?.id, null, "its entry was deleted");
  assert.deepEqual((await paper({ bill: lunch }))?.split, nobody(lunch));
  for (const bad of [undefined, null, 5, "x", {}, { bill: {} }, { bill: { total: -5 } }]) assert.equal(await paper(bad), null);
});

test("a sentence that changes nothing on the bill says so", () => {
  const settled = sharing("the total is wrong", { bill: lunch, split: allMine(lunch), id: "b1" }, now(allMine(lunch)));
  assert.deepEqual([settled.done, settled.question], [null, "That changes nothing on this bill. If something is wrong, say it in other words."]);
  const two = sharing("Rahul paid 1000", { bill: lunch, split: allMine(lunch), id: "b1" }, { ...now(allMine(lunch)), ask: "Who paid?" });
  assert.deepEqual([two.done, two.question, two.id], [null, "Who paid?", "b1"]);
  const me = sharing("I did", { bill: lunch, split: nobody(lunch), id: null }, { ...now(nobody(lunch)), paid: true });
  assert.doesNotMatch(me.question!, /didn't get/);
  assert.equal(sharing("hmm", { bill: lunch, split: nobody(lunch), id: null }, now(nobody(lunch))).question, "I didn't get that. Who had what?");
});

test("a bill goes in the book once, and changes there after that", () => {
  const open = sharing("the tea was mine", { bill: lunch, split: nobody(lunch), id: null }, now({ ...nobody(lunch), who: [[{ name: "me", pieces: null }], []] }));
  assert.deepEqual([open.done, open.question], [null, "Who had Toast?"]);
  const first = sharing("all mine", { bill: lunch, split: nobody(lunch), id: null }, now(allMine(lunch)));
  assert.equal(first.done?.added[0]?.amount, 210);
  const both = { ...nobody(lunch), who: lunch.lines.map(() => [{ name: "me", pieces: null }, { name: "Rahul", pieces: null }]) };
  const again = sharing("no, half is Rahul's", { bill: lunch, split: allMine(lunch), id: "b1" }, now(both));
  assert.deepEqual([again.done?.added.length, again.done?.changed[0]?.id, again.done?.changed[0]?.effect.debts], [0, "b1", [{ name: "Rahul", paise: 10500 }]]);
  const theirs = { ...both, who: lunch.lines.map(() => [{ name: "Rahul", pieces: null }]), payer: "Rahul" };
  assert.deepEqual(sharing("it was all Rahul's and Rahul paid", { bill: lunch, split: both, id: "b1" }, now(theirs)).done?.removed, ["b1"]);
  assert.equal(sharing("it was all Rahul's and Rahul paid", { bill: lunch, split: both, id: null }, now(theirs)).done, null);
  const dear = sharing("the total was 300", { bill: lunch, split: both, id: "b1" }, { bill: { ...lunch, total: 300 }, split: both });
  assert.deepEqual([dear.bill.total, dear.done?.changed[0]?.amount, dear.done?.changed[0]?.id], [300, 300, "b1"]);
});

test("an entry keeps the bill it came from", async () => {
  const [entry] = (await readRequest(form({ today: "2026-12-26", entries: [{ ...tea, day: "2026-12-25", id: "a1", paper: { bill: lunch, split: allMine(lunch) } }] }))).entries;
  assert.deepEqual(entry!.paper, { bill: lunch, split: allMine(lunch) });
  assert.match(numbered([entry!]).lines, /\(Tea, Toast\)/);
  const [plain] = (await readRequest(form({ today: "2026-12-26", entries: [{ ...tea, day: "2026-12-25", id: "a1", paper: { bill: { total: -1 } } }] }))).entries;
  assert.equal(plain!.paper, undefined);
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

test("a payment without an amount doesn't copy a bill that is in the book", () => {
  const split: Split = { ...allMine(lunch), who: lunch.lines.map(() => [{ name: "me", pieces: null }, { name: "Priya", pieces: null }]) };
  const entry = { ...entryFor(lunch, split)!, day: lunch.day, id: "b1", paper: { bill: lunch, split } } as Entry;
  const bills = [{ bill: lunch, split, id: "b1" }];
  const heard = (amount: number, kind = "they_paid") => [{ ...shared("Lunch", amount, lunch.day, kind), id: undefined }] as Entry[];
  const meant = (said: string, added: Entry[]) => copiedFrom(added, said, bills, [entry])?.id ?? null;
  assert.equal(meant("Priya paid for yesterday's lunch", heard(210)), "b1");
  assert.equal(meant("Priya paid for yesterday's lunch", heard(105)), "b1", "only my part of it was copied");
  assert.equal(meant("Priya paid 210 for lunch", heard(210)), null, "they said the amount");
  assert.equal(meant("प्रियाने २१० दिले", heard(210)), null);
  assert.equal(meant("lunch was forty", heard(40)), null);
  assert.equal(meant("Priya gave me her share", heard(105, "got_back")), null, "a repayment is no purchase");
  assert.equal(meant("Priya paid for both", [...heard(210), ...heard(210)]), null);
});

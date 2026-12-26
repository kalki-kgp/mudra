import assert from "node:assert/strict";
import { test } from "node:test";
import { clean as check, cleanEntry, daysAgo } from "../src/understand.ts";

/** A reply as the model gives it, with the words that say each amount. */
const clean = (raw: { entries?: object[] } & Record<string, unknown>, said = "") =>
  check({ ...raw, entries: raw.entries?.map((e) => ({ amount_words: "said", ...e })) }, "2026-12-26", said);

test("sharing what is in the book already changes that entry", () => {
  const movie = { ...entry, title: "Movie", amount: 600, day: "2026-12-26", heads: null, my_share: null } as never;
  const talk = [{ said: "Movie 600", reply: "Written in the book: Movie ₹600" }];
  const say = (people: object[], said: string) => check({ intent: "log", entries: [{ ...entry, title: "Movie", kind: people.length ? "split" : "spent", amount: 600, amount_words: null, people }] }, "2026-12-26", said, talk, [movie]);
  const shared = say([{ name: "Rahul", share: null }], "split the movie with Rahul");
  assert.deepEqual([shared.corrects, shared.entries.length], [true, 0]);
  const again = say([], "movie again");
  assert.deepEqual([again.corrects, again.entries.length], [false, 1], "a second one at the same price");
});

test("an amount that nobody said is asked for", () => {
  const reply = (amount: number, amount_words: string | null = null) => ({ intent: "log", entries: [{ ...entry, amount, amount_words }] });
  const talk = [{ said: "Rahul paid 800 and I paid the rest", reply: "Written in the book: Dinner ₹1,281" }];
  const got = check(reply(400), "2026-12-26", "Rahul paid", talk);
  assert.deepEqual([got.entries, got.missing.map((e) => e.title)], [[], ["Dinner"]], "half of 800 is a guess");
  assert.equal(check(reply(1281), "2026-12-26", "I paid for it", talk).entries[0]!.amount, 1281, "the price just talked about");
  assert.equal(check(reply(50, "पन्नास"), "2026-12-26", "चहा पन्नास").entries[0]!.amount, 50);
  assert.equal(check(reply(90), "2026-12-26", "Auto ९०").entries[0]!.amount, 90);
});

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

const entry = { kind: "spent", amount: 800, title: "Dinner", category: "food", people: [], day: null };

test("one sentence can do more than one thing", () => {
  const settings = { hand: 40000, goal: null, aim: null };
  const got = clean({ intent: "log", entries: [entry], settings });
  assert.deepEqual([got.entries.length, got.hand], [1, 40000]);
  // What has to be corrected is looked for later, in the whole book. New payments in the same sentence come along.
  assert.deepEqual(clean({ intent: "fix", entries: [{ ...entry, title: "Tea" }] }).entries.map((e) => e.title), ["Tea"]);
  assert.equal(clean({ intent: "remove", entries: [] }).intent, "remove");
  // A question changes nothing, whatever else the model filled in.
  const asked = clean({ intent: "ask", entries: [entry, { ...entry, corrects: true }], settings });
  assert.deepEqual([asked.intent, asked.corrects, asked.entries, asked.again, asked.hand], ["ask", false, [], [], null]);
});

test("what other people do with their own money is not in this book", () => {
  const got = clean({ intent: "log", entries: [{ ...entry, kind: "they_paid", my_money: false }] });
  assert.deepEqual([got.intent, got.because], ["talk", "not_mine"]);
  assert.equal(clean({ intent: "log", entries: [{ ...entry, still_to_come: true }] }).because, "not_yet");
});

test("a correction needs words that say something is wrong", () => {
  // "Auto 90", right after an auto for 80.
  assert.deepEqual(["fix", "log"].map((intent) => clean({ correcting_word: null, intent, entries: [entry] }, "Auto 90").intent), ["log", "log"]);
  assert.equal(clean({ correcting_word: "No, it was", intent: "fix", entries: [entry] }, "no it was 800 — dinner").intent, "fix");
  assert.equal(clean({ correcting_word: "नाही, आठशे", intent: "fix", entries: [entry] }, "नाही आठशे होते").intent, "fix");
  assert.equal(clean({ correcting_word: null, intent: "fix", entries: [] }).intent, "fix");
  // The amount itself, said in words, is no sign of a correction either.
  const ninety = (correcting_word: string, said: string) =>
    clean({ correcting_word, intent: "fix", entries: [{ ...entry, amount_words: said.slice(4), corrects: true }] }, said).intent;
  assert.deepEqual([ninety("नव्वद", "ऑटो नव्वद रुपये"), ninety("होता", "ऑटो नव्वद होता")], ["log", "fix"]);
  // The answer to "How much was the auto?", when the auto was wrong.
  for (const said of ["₹90", "ninety", "नब्बे रुपये"]) {
    assert.equal(clean({ correcting_word: null, intent: "fix", entries: [{ ...entry, amount_words: said, corrects: true }] }, said).intent, "fix", said);
  }
  // "Not" can stand on the other side of the amount.
  assert.equal(clean({ correcting_word: "was not", intent: "fix", entries: [] }, "The auto was 90, not 80").intent, "fix");
  // "की" only ties the amount to the tea. "थी" says it is about one in the book.
  const tea = (word: string, said: string) => clean({ correcting_word: word, intent: "fix", entries: [{ ...entry, corrects: true }] }, said).intent;
  assert.deepEqual([tea("की", "चाय 15 की ली"), tea("की थी", "चाय 15 की थी")], ["log", "fix"]);
  assert.deepEqual([tea("ના", "ના, 800 હતા"), tea("the", "chai ke 15 the")], ["fix", "fix"]);
  // These words are from the sentence before, and these are nobody's.
  for (const correcting_word of ["auto ke 80 diye", "auto 80, not 90", "90", "rupees", "di"]) {
    const got = clean({ correcting_word, intent: "fix", entries: [{ ...entry, corrects: true }] }, "Auto ke 90 rupees diye");
    assert.deepEqual([got.intent, got.corrects, got.entries.length], ["log", false, 1]);
  }
});

test("a correction can hide in a sentence about a new payment", () => {
  // "Cab was 900" may be a new payment. "Change the cab to 900" is not.
  const cab = (word: string) => clean({ correcting_word: word, intent: "fix", entries: [{ ...entry, title: "Cab", corrects: true }] }, `Cab ${word} 900`);
  assert.deepEqual([cab("was").again.length, cab("change").again.length], [1, 0]);
  const on = (day: object) => clean({ correcting_word: "was", intent: "fix", entries: [{ ...entry, corrects: true, day }] }, "Rent was 900").again[0]!.on;
  assert.deepEqual([{ month: 11 }, { ago: 7 }, {}, { ago: 0 }, { weekday: "Friday" }, { date: 5 }].map(on), [null, null, null, 0, 1, 21]);
  const got = clean({ correcting_word: "thi", intent: "log", entries: [entry, { ...entry, title: "Tea", corrects: true }] }, "Dinner 800, aur chai 25 ki thi");
  assert.deepEqual([got.corrects, got.entries.map((e) => e.title), got.again.map((e) => e.title)], [true, ["Dinner"], ["Tea"]]);
});

test("two people who paid back are two payments", () => {
  const back = (amount: number) => clean({
    intent: "log", entries: [{ ...entry, kind: "got_back", amount, people: [{ name: "Rahul", share: null }, { name: "Priya", share: null }] }],
  });
  assert.deepEqual(back(501).entries.map((e) => [e.people[0]!.name, e.amount]), [["Rahul", 250.5], ["Priya", 250.5]]);
  assert.deepEqual(back(0).missing.map((e) => e.people.map((p) => p.name)), [["Rahul"], ["Priya"]]);
});

test("whoever paid the bill comes first, because the money is owed to them", () => {
  const e = cleanEntry({ ...entry, kind: "they_paid", payer: "priya", people: [{ name: "Rahul", share: 60 }, { name: "Priya", share: null }] });
  assert.deepEqual(e!.people.map((p) => p.name), ["Priya", "Rahul"]);
  assert.deepEqual(cleanEntry({ ...entry, kind: "they_paid", payer: "Sagar", people: [] })!.people, [{ name: "Sagar", share: null }]);
});

test("a bill for six is shared, even when the model calls it spent", () => {
  assert.equal(cleanEntry({ ...entry, amount: 2400, heads: 6 })!.kind, "split");
  assert.equal(cleanEntry({ ...entry, heads: 1 })!.kind, "spent");
});

test("names and titles can't grow without end", () => {
  const e = cleanEntry({ ...entry, title: "x".repeat(5000), people: Array.from({ length: 500 }, (_, i) => ({ name: `${i}`.repeat(200), share: null })) });
  assert.deepEqual([e!.title.length, e!.people.length, Math.max(...e!.people.map((p) => p.name.length))], [80, 30, 40]);
});

test("a payment without an amount is asked about, not written down as ₹0", () => {
  const got = clean({ intent: "log", entries: [entry, { ...entry, amount: 0, title: "Haircut" }] });
  assert.deepEqual([got.entries.map((e) => e.title), got.missing.map((e) => e.title)], [["Dinner"], ["Haircut"]]);
});

test("money that is still to come is not written down", () => {
  const got = clean({ intent: "log", entries: [{ ...entry, still_to_come: true }, { ...entry, title: "Tea", still_to_come: false }] });
  assert.deepEqual(got.entries.map((e) => e.title), ["Tea"]);
  assert.equal(clean({ intent: "log", entries: [{ ...entry, still_to_come: true }] }).intent, "talk");
  // "I have to give Amit 500 tomorrow" is a debt today.
  assert.equal(clean({ intent: "log", entries: [{ ...entry, kind: "i_owe", still_to_come: true }] }).entries.length, 1);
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

test("code finds the last day for a goal, and asks when nobody said it", () => {
  const by = (when: object) => clean({ intent: "set", settings: { aim: { title: "Trip", amount: 50000, ...when } } }).aim?.by;
  assert.equal(by({ month: 6 }), "2027-06-30");
  // Said on the 26th of December.
  assert.equal(by({ month: 12 }), "2027-12-31");
  assert.equal(by({ month: 12, year: 2026 }), "2026-12-31");
  assert.equal(by({ month: 12, in_months: 0 }), "2026-12-31");
  assert.equal(by({ in_months: 0 }), "2026-12-31");
  assert.equal(by({ month: 6, in_months: 0 }), "2027-06-30");
  assert.equal(by({ month: 1, year: 2030 }), "2030-01-31");
  assert.equal(by({ in_months: 6 }), "2027-06-30");
  assert.equal(by({ in_months: 14 }), "2028-02-29");
  for (const when of [{}, { month: 13 }, { month: 6, year: 2025 }, { year: 2030 }, { in_months: 100000 }]) assert.equal(by(when), null, JSON.stringify(when));
});

test("no money and no goal are real answers", () => {
  const set = (settings: object) => clean({ intent: "set", settings: { hand: null, goal: null, aim: null, ...settings } });
  assert.equal(set({}).intent, "talk");
  assert.deepEqual([set({ hand: 0 }).hand, set({ goal: 0 }).goal, set({ goal: 5000.5 }).goal], [0, 0, 5001]);
});

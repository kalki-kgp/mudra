import assert from "node:assert/strict";
import { test } from "node:test";
import { better, billDay, cleanBill, fromPhoto } from "../src/bill.ts";
import { effect } from "../src/money.ts";
import { mend, merge, readSplit, understood } from "../src/share.ts";
import { addsUp, allMine, entryFor, extras, leftOver, ME, nobody, SOMEONE, portions, stillOpen, type Bill, type Split } from "../src/split.ts";

const today = "2026-12-26";
const dinner: Bill = {
  shop: "Mudra Bhojanalay", category: "food", day: "2026-12-25", total: 1281, charges: 61,
  lines: [
    { name: "Paneer Tikka", count: 2, amount: 560 }, { name: "Veg Biryani", count: 1, amount: 260 },
    { name: "Butter Roti", count: 4, amount: 160 }, { name: "Puranpoli", count: 1, amount: 90 }, { name: "Masala Taak", count: 3, amount: 150 },
  ],
};

test("the day on an Indian bill has the day first", () => {
  const cases: [string | null, string | null][] = [
    ["25/12/26", "2026-12-25"], ["05/12/2026", "2026-12-05"], ["दि. २५/१२/२६", "2026-12-25"], ["23.12.2026", "2026-12-23"], ["25-12-2026 11:07", "2026-12-25"],
    ["2026-12-24", "2026-12-24"], ["26 December 2026, 5:14 pm", "2026-12-26"], ["24-Dec-26", "2026-12-24"], ["Dec 24, 2026", "2026-12-24"], ["26/12", "2026-12-26"],
    ["21:10 24/12/2026", "2026-12-24"], ["24/12/2026 21:10:33", "2026-12-24"], ["9.40 PM 24-12-26", "2026-12-24"], ["24th December 2026", "2026-12-24"], ["24 Dec '26", "2026-12-24"], ["24Dec2026", "2026-12-24"], ["24122026", "2026-12-24"], ["२४ डिसेंबर २०२६", "2026-12-24"], ["24 டிசம்பர் 2026", "2026-12-24"], ["২৪ ডিসেম্বর, ২০২৬", "2026-12-24"],
    ["12/25/26", "2026-12-25"], ["25/12/2019", "2026-12-25"], ["২৮/১২/২০২৩", "2025-12-28"], ["31/12", "2025-12-31"], ["Bill 4471 dt 24/12/26", "2026-12-24"],
    ["31/12/2026", null], ["31/02/2026", null], ["4471", null], ["", null], [null, null],
  ];
  for (const [printed, day] of cases) assert.equal(billDay(printed, today), day, String(printed));
});

test("what was read is checked", () => {
  const raw = { shop: "Cafe", category: "food", date: "24/12/2026", total: 105, lines: [{ name: "Tea", count: 2, amount: 40 }, { name: "Toast", count: 1, amount: 60 }, { name: "CGST 2.5%", count: 1, amount: 2.5 }, { name: "Round Off", count: 1, amount: 0 }, null, { name: "Free water", amount: 0 }] };
  const bill = cleanBill(raw, today)!;
  assert.deepEqual(bill.lines.map((l) => l.name), ["Tea", "Toast"]);
  assert.equal(extras(bill), 500);
  assert.deepEqual(cleanBill({ ...bill, date: bill.day }, today), bill, "checked twice, it stays the same");
  assert.equal(cleanBill({ total: null, lines: [] }, today), null);
  assert.equal(cleanBill("nonsense", today), null);
  assert.equal(cleanBill({ total: 500, lines: [] }, today)?.day, today);
  const kilos = cleanBill({ total: 100, lines: [{ name: "Onion", count: 1.245, amount: 100 }] }, today)!;
  assert.equal(kilos.lines[0]!.count, 1);
  const rates = { shows: "bill", currency: "Rs.", total: 262.5, lines: [{ name: "Naan", count: 4, amount: 40 }, { name: "Dal", count: 1, amount: 90 }], charges: [{ name: "CGST", amount: 6.25 }, { name: "SGST", amount: 6.25 }] };
  const once = fromPhoto(rates, today) as Bill;
  assert.equal(once.lines[0]!.amount, 160, "a rate for one is multiplied");
  assert.equal(addsUp(once), true);
  assert.equal(addsUp({ ...once, total: 2600 }), false);
  const less = fromPhoto({ ...rates, total: 200, charges: [{ name: "Discount 20%", amount: 50 }] }, today) as Bill;
  assert.equal(less.lines[0]!.amount, 160, "with a discount too");
  // The top of the bill is missing in the photo, or a row was misread. Nothing is made up to fit.
  const cut = fromPhoto({ total: 2800, lines: [{ name: "Biryani", count: 2, amount: 840 }, { name: "Soda", count: 3, amount: 360 }, { name: "Gulab Jamun", count: 2, amount: 220 }], charges: [{ name: "GST", amount: 127 }] }, today) as Bill;
  assert.deepEqual([cut.lines.map((l) => l.amount), addsUp(cut)], [[840, 360, 220], false]);
  assert.equal((fromPhoto({ total: 900, lines: [{ name: "Thali", count: 2, amount: 300 }, { name: "Buttermilk", count: 2, amount: 60 }, { name: "Sweet", count: 1, amount: 50 }], charges: [] }, today) as Bill).lines[0]!.amount, 300);
  assert.equal(fromPhoto({ ...rates, shows: "menu or price list" }, today), "no bill");
  for (const sign of ["$", "USD", "AED ", "€", "US$"]) assert.equal(fromPhoto({ ...rates, currency: sign }, today), "not rupees", sign);
  for (const sign of ["₹", "Rs", "INR", "रु.", "MRP", null, 5]) assert.equal(typeof fromPhoto({ ...rates, currency: sign }, today), "object", String(sign));
  assert.equal(fromPhoto({ total: null, lines: [] }, today), "no bill");
  // In a bill with Kannada digits every row was misread, but not the tax and the total.
  const odd = fromPhoto({ total: 761, lines: [{ name: "Dosa", count: 1, amount: 210 }, { name: "Idli", count: 2, amount: 60 }, { name: "Bath", count: 1, amount: 290 }, { name: "Coffee", count: 2, amount: 65 }], charges: [{ name: "Tax", amount: 36 }] }, today) as Bill;
  assert.equal(addsUp(odd), false, "a tax of 22% is not what was printed");
  const right = { ...odd, lines: [{ name: "Dosa", count: 2, amount: 725 }] };
  assert.equal(better(odd, right), right);
  assert.equal(better(odd, { ...odd, total: 382, lines: [{ name: "Dosa", count: 1, amount: 346 }] }), odd, "made up, though it fits");
  assert.equal(better(odd, "no bill"), odd);
  const before = { ...odd, total: 625 };
  assert.equal(better(before, { ...odd, total: 661 }).total, 661, "the first one took the total before tax");
  assert.equal(better({ ...odd, total: 661 }, { ...odd, total: 625 }).total, 661);
  assert.equal(addsUp({ ...odd, lines: odd.lines.slice(0, 1), total: 210 }), true, "the tax can be in the prices");
  const loud = (shop: string) => (fromPhoto({ ...rates, shop }, today) as Bill).shop;
  assert.deepEqual(["THE BLUE DOOR KITCHEN", "HP PETROL PUMP", "McDonald's", "मुद्रा भोजनालय", "MSEDCL"].map(loud), ["The Blue Door Kitchen", "HP Petrol Pump", "McDonald's", "मुद्रा भोजनालय", "MSEDCL"]);
});

const say = (said: object, was: Split = nobody(dinner)) => merge({ about_bill: true, payer: null, lines: [], rest: null, rest_shared: false, whole_bill: false, heads: null, amounts: [], ...said }, dinner, was);
const who = (...names: string[]) => names.map((name) => ({ name, pieces: null }));

test("tax follows what everyone had, and all of it adds up", () => {
  const split = say({ lines: [{ line: 1, who: who("me") }, { line: 2, who: who("Rahul") }], rest: ["me", "Rahul", "Priya"] })!;
  assert.equal(stillOpen(dinner, split), null);
  // 1,220 of things and 61 of tax, so 5% on each: 560 + 400/3 of mine, 260 + 400/3 of Rahul's, and 400/3 of Priya's.
  assert.deepEqual(portions(dinner, split), [
    { name: "me", paise: 728_00, had: [0, 2, 3, 4] }, { name: "Rahul", paise: 413_00, had: [1, 2, 3, 4] }, { name: "Priya", paise: 140_00, had: [2, 3, 4] },
  ]);
  const entry = entryFor(dinner, split)!;
  assert.deepEqual([entry.kind, entry.amount, entry.title, entry.day, entry.my_share], ["split", 1281, "Mudra Bhojanalay", "2026-12-25", 728]);
  const x = effect({ ...entry, days_ago: 0 });
  assert.equal(x.spend + x.debts.reduce((sum, d) => sum + d.paise, 0), 1281_00);
});

test("pieces, and the ones nobody has claimed", () => {
  const some = say({ lines: [{ line: 3, who: [{ name: "me", pieces: 1 }] }], rest: null })!;
  assert.equal(stillOpen(dinner, some), "Who had Paneer Tikka, Veg Biryani, the other 3 Butter Roti and 2 more?");
  const more = say({ lines: [{ line: 3, who: [{ name: "me", pieces: 1 }, { name: "Rahul", pieces: 3 }] }], rest: ["me"] }, some)!;
  assert.equal(stillOpen(dinner, more), null);
  assert.equal(portions(dinner, more).find((p) => p.name === "Rahul")?.paise, 126_00);
  // One is mine and the others share the three that are left.
  const left = say({ lines: [{ line: 3, who: [{ name: "me", pieces: 1 }, ...who("Rahul", "Priya")] }], rest: ["me"] })!;
  assert.deepEqual(portions(dinner, left).slice(1).map((p) => p.paise), [63_00, 63_00]);
});

test("a second sentence fills in or corrects, and 'all of it' starts over", () => {
  const first = say({ lines: [{ line: 1, who: who("me") }] })!;
  assert.equal(entryFor(dinner, first), null);
  const rest = say({ rest: ["Rahul"] , lines: [{ line: 2, who: who("Rahul") }] }, first)!;
  assert.deepEqual(rest.who.map((w) => w[0]!.name), ["me", "Rahul", "Rahul", "Rahul", "Rahul"]);
  assert.deepEqual(say({ rest: ["Priya"] }, first)!.who.map((w) => w[0]!.name), ["me", "Priya", "Priya", "Priya", "Priya"], "the rest is what nobody had");
  assert.deepEqual(say({ rest: ["me"], heads: 2 }, say({ lines: [{ line: 1, who: who("me") }, { line: 2, who: who("Rahul") }] })!)!.who[4], who("me", "Rahul"), "the two of us");
  const equal = say({ rest: ["me", "Rahul"], whole_bill: true }, rest)!;
  assert.deepEqual(equal.who, Array.from({ length: 5 }, () => who("me", "Rahul")));
});

test("an even split stays even when the bill is corrected", () => {
  const entry = entryFor(dinner, say({ rest: ["me", "Rahul"] })!)!;
  assert.deepEqual(entry.people, [{ name: "Rahul", share: null }]);
  assert.equal(entry.my_share, null);
  const four = say({ heads: 4 })!;
  assert.deepEqual(effect({ ...entryFor(dinner, four)!, days_ago: 0 }).debts, [{ name: "Friends", paise: 960_75 }]);
});

test("someone else paid, or none of it was mine", () => {
  const split = say({ payer: "Priya", lines: [{ line: 2, who: who("me") }], rest: ["Priya", "Rahul"] })!;
  const entry = entryFor(dinner, split)!;
  assert.equal(entry.kind, "they_paid");
  assert.equal(entry.people[0]!.name, "Priya");
  assert.deepEqual(effect({ ...entry, days_ago: 0 }).debts, [{ name: "Priya", paise: -273_00 }]);
  assert.equal(entryFor(dinner, say({ payer: "Priya", rest: ["Priya", "Rahul"] })!), null, "nothing of mine in it");
  const treat = entryFor(dinner, say({ rest: ["Rahul", "Priya"] })!)!;
  assert.equal(effect({ ...treat, days_ago: 0 }).spend, 0, "I paid, but had nothing");
  assert.equal(say({ payer: "me" }, split)!.payer, null);
});

test("we, before they say who that is", () => {
  const we = say({ lines: [{ line: 1, who: who("me") }], rest: ["me"], rest_shared: true })!;
  assert.deepEqual(we.who[4], who("me", "someone"));
  assert.deepEqual(say({ rest: null, rest_shared: true }, say({ lines: [{ line: 1, who: who("Rahul") }] })!)!.who[4], who("me", "Rahul"), "Rahul is on the bill");
  assert.deepEqual(say({ rest: ["me", "someone"], heads: 3 })!.who[0], who("me", "Friends", "Friends"));
  assert.equal(stillOpen(dinner, we), "Who shared it with you, or how many were you?");
  assert.equal(entryFor(dinner, we), null);
  assert.deepEqual(say({ rest: ["Rahul"] }, we)!.who[4], who("me", "Rahul"), "a bare name");
  const named = say({ rest: ["me", "Rahul"] }, we)!;
  assert.deepEqual([named.who[0], named.who[4], stillOpen(dinner, named)], [who("me"), who("me", "Rahul"), null]);
});

test("an amount said in rupees counts as it is", () => {
  const split = say({ amounts: [{ name: "Rahul", rupees: 500 }], rest: ["me"] })!;
  assert.deepEqual(portions(dinner, split).map((p) => [p.name, p.paise]), [["me", 781_00], ["Rahul", 500_00]]);
  assert.equal(portions(dinner, say({ amounts: [{ name: "Rahul", rupees: 500 }] })!)[0]!.paise, 781_00, "what is left is mine");
  const over = say({ amounts: [{ name: "Rahul", rupees: 5000 }], rest: ["me"] })!;
  assert.equal(entryFor(dinner, over), null);
  assert.match(stillOpen(dinner, over)!, /more than the bill/);
});

test("percentages and other parts of the whole", () => {
  const paise = (split: Split) => portions(dinner, split).map((p) => [p.name, p.paise]);
  const both = say({ parts: [{ name: "Rahul", line: null, part: 60, of: 100 }, { name: "me", line: null, part: 40, of: 100 }] })!;
  assert.deepEqual([paise(both), stillOpen(dinner, both)], [[["me", 512_00], ["Rahul", 769_00]], null]);
  assert.deepEqual(paise(say({ parts: [{ name: "Rahul", line: null, part: 2, of: 3 }] })!), [["me", 427_00], ["Rahul", 854_00]], "the rest is mine");
  const mine = say({ parts: [{ name: "me", line: null, part: 30, of: 100 }] })!;
  assert.match(stillOpen(dinner, mine)!, /^Who shared/);
  assert.deepEqual(paise(say({ rest: ["Priya"] }, mine)!), [["me", 384_00], ["Priya", 897_00]]);
  const less = say({ parts: [{ name: "me", line: null, part: 40, of: 100 }, { name: "Rahul", line: null, part: 40, of: 100 }] })!;
  assert.match(stillOpen(dinner, less)!, /^Who pays the other ₹257\?$/);
  const roti = say({ parts: [{ name: "Rahul", line: 3, part: 75, of: 100 }], rest: ["me"] })!;
  assert.deepEqual(paise(roti), [["me", 1155_00], ["Rahul", 126_00]]);
});

test("amounts that don't reach the total", () => {
  const short = say({ amounts: [{ name: "Rahul", rupees: 500 }, { name: "me", rupees: 500 }], rest: ["me", "Rahul"] })!;
  assert.equal(leftOver(dinner, short), 281);
  assert.equal(entryFor(dinner, short), null);
  assert.equal(stillOpen(dinner, short), "Who pays the other ₹281?");
  const split = say({ rest: ["Rahul"] }, short)!;
  assert.deepEqual([stillOpen(dinner, split), portions(dinner, split).map((p) => p.paise)], [null, [500_00, 781_00]]);
  assert.deepEqual(portions(dinner, say({ amounts: [{ name: "Rahul", rupees: 281 }] }, short)!).map((p) => p.paise), [500_00, 781_00], "on top of his 500");
  assert.deepEqual(portions(dinner, say({ rest: ["me", "Rahul"], rest_shared: true }, short)!).map((p) => p.paise).sort(), [640_00, 641_00]);
});

test("numbers are copied from the bill, and code reads them", () => {
  const read = (total: string, lines: string[][], charges: string[][] = []) => fromPhoto({
    shows: "bill", total, lines: lines.map(([name, count, amount]) => ({ name, count, amount })), charges: charges.map(([name, amount]) => ({ name, amount })),
  }, today) as Bill;
  const dosa = read("೩೭೦.೦೦", [["Dosa", "೨", "೧೬೦.೦೦"], ["Coffee", "೩", "₹೨೧೦.೦೦"]]);
  assert.deepEqual([dosa.total, dosa.lines[0], dosa.lines[1]!.amount], [370, { name: "Dosa", count: 2, amount: 160 }, 210]);
  const kilo = read("Rs.1,23,456.50", [["Rice", "1.245 kg", "Rs. 450/-"], ["Gold", "2 Nos", "1,23,006.50"]]);
  assert.deepEqual([kilo.total, kilo.lines.map((l) => [l.count, l.amount])], [123456.5, [[1, 450], [2, 123006.5]]]);
  for (const off of ["-50.00", "− ₹50", "(50.00)", "-Rs.50"]) assert.equal(read("150", [["Tea", "1", "200"]], [["Adjustment", off]]).charges, -50, off);
  assert.equal(read("250", [["Tea", "1", "200"]], [["GST", "50.00"]]).charges, 50);
});

test("who was there too, what is left out, and names with numbers", () => {
  const hear = (said: string, reply: object, was: Split, bill = dinner, whole = said) => understood({ about_bill: true, ...reply }, said, bill, was, today, whole);
  const all = (...names: string[]): Split => ({ ...nobody(dinner), who: dinner.lines.map(() => who(...names)) });
  const rahul = { people: [{ name: "Rahul", word: "Rahul" }], joins: ["Rahul"] };
  assert.deepEqual(hear("Rahul was there too", rahul, all("me", "Priya"))!.split.who, dinner.lines.map(() => who("me", "Priya", "Rahul")));
  const four = all("me", "Friends", "Friends", "Friends");
  assert.deepEqual(hear("one of them was Rahul", rahul, four)!.split.who[0]!.map((e) => e.name).sort(), ["Friends", "Friends", "Rahul", "me"], "still four");
  const some = { ...all("me", "Priya"), who: all("me", "Priya").who.map((w, i) => (i ? w : who("me"))) };
  assert.deepEqual(hear("Rahul was there too", rahul, some)!.split.who.slice(0, 2), [who("me"), who("me", "Priya", "Rahul")], "what was only mine stays mine");
  assert.deepEqual(hear("Rahul was there too", rahul, all("me"))!.split.who[0], who("me", "Rahul"));
  const open = hear("everything was mine except the first", { rest: ["me"], except: [1], my_word: "mine" }, nobody(dinner))!;
  assert.deepEqual(open.split.who.slice(0, 2), [[], who("me")]);
  const dolo: Bill = { ...dinner, lines: [{ name: "Dolo 650", count: 1, amount: 55 }, { name: "Syrup", count: 1, amount: 100 }], total: 155, charges: 0 };
  assert.ok(hear("Dolo 650 was Rahul's", { ...rahul, joins: [], lines: [{ line: 1, who: who("Rahul"), heads: null }] }, nobody(dolo), dolo), "650 is no money");
  assert.deepEqual(hear("that was his too", { ...rahul, joins: [], lines: [{ line: 1, who: who("Rahul"), heads: null }] }, all("me"), dinner, "Rahul paid 500 back and that was his too")!.split.who[0], who("Rahul"));
});

test("half of a line is the other one's, and the rest of it mine", () => {
  const was: Split = { ...nobody(dinner), who: dinner.lines.map(() => who("me")) };
  const read = understood({ about_bill: true, people: [{ name: "Karan", word: "Karan's" }], lines: [{ line: 1, who: who("Karan"), heads: 2 }] }, "half of the first is Karan's", dinner, was, today)!;
  assert.deepEqual(read.split.who[0]!.map((e) => e.name).sort(), ["Karan", "me"]);
});

test("'my brother Sagar' is one person", () => {
  const hear = (said: string, people: { name: string; word: string }[], ...rest: string[]) =>
    understood({ about_bill: true, people, rest, rest_shared: true, my_word: "me" }, said, dinner, nobody(dinner), today)!.split.who[0]!.map((e) => e.name);
  const [bro, sagar, aai, priya] = [{ name: "Brother", word: "brother" }, { name: "Sagar", word: "Sagar" }, { name: "Aai", word: "aai" }, { name: "Priya", word: "Priya" }];
  assert.deepEqual(hear("my brother Sagar and me", [bro, sagar], "me", "Brother", "Sagar"), ["me", "Sagar"]);
  assert.deepEqual(hear("my brother Sagar and me", [bro, sagar], "me", "Brother"), ["me", "Sagar"], "the name wins");
  assert.deepEqual(hear("me, my brother, Sagar", [bro, sagar], "me", "Brother", "Sagar"), ["me", "Brother", "Sagar"], "a comma makes two");
  assert.deepEqual(hear("my brother and Sagar and me", [bro, sagar], "me", "Brother", "Sagar"), ["me", "Brother", "Sagar"]);
  assert.deepEqual(hear("aai Priya and me", [aai, priya], "me", "Aai", "Priya"), ["me", "Aai", "Priya"]);
  assert.deepEqual(hear("my wife Neha's and me", [{ name: "Wife", word: "wife" }, { name: "Neha", word: "Neha's" }], "me", "Wife", "Neha"), ["me", "Neha"]);
});

test("'Priya had some too' puts her next to whoever had it", () => {
  const was: Split = { ...nobody(dinner), who: dinner.lines.map((_, i) => who(...(i ? ["me"] : ["Rahul"]))) };
  const hear = (line: number, as_well: boolean) =>
    understood({ about_bill: true, people: [{ name: "Priya", word: "Priya" }], lines: [{ line, who: who("Priya"), as_well, heads: null }] }, "Priya had some of it too", dinner, was, today)!.split.who[line - 1]!.map((e) => e.name).sort();
  assert.deepEqual(hear(1, true), ["Priya", "Rahul"]);
  assert.deepEqual(hear(2, true), ["Priya", "me"]);
  assert.deepEqual(hear(2, false), ["Priya"]);
});

test("half and half with nobody named asks who it was, once", () => {
  const hear = (was: Split, more: object = {}) => understood({ about_bill: true, rest: ["me"], rest_shared: true, heads: 2, ...more }, "half and half", dinner, was, today)!;
  const first = hear(nobody(dinner));
  assert.match(stillOpen(first.bill, first.split)!, /Who shared it/);
  const again = hear(first.split);
  assert.equal(stillOpen(again.bill, again.split), null, "they said two, so it is a friend");
});

test("a friend without a name can get one", () => {
  const hear = (said: string, reply: object, was: Split) => understood({ about_bill: true, ...reply }, said, dinner, was, today)?.split.who[0]?.map((e) => e.name);
  const all = (...names: string[]): Split => ({ ...nobody(dinner), who: dinner.lines.map(() => who(...names)) });
  const sagar = { people: [{ name: "Sagar", word: "Sagar" }] };
  assert.deepEqual(hear("the friend was Sagar", sagar, all("me", "Rahul", "Friends")), ["me", "Rahul", "Sagar"]);
  assert.deepEqual(hear("the friend was Sagar", { people: [{ name: "Friends", word: "friend" }, ...sagar.people] }, all("me", "Friends", "Friends")), ["me", "Sagar", "Friends"], "one of the two");
  assert.deepEqual(hear("it was Sagar I mean", sagar, all("me", SOMEONE)), ["me", "Sagar"]);
  assert.deepEqual(hear("the friend was Rahul", { people: [{ name: "Rahul", word: "Rahul" }] }, all("me", "Rahul", "Friends")), ["me", "Rahul", "Friends"], "Rahul is there already");
});

test("the only thing on a bill costs what the bill costs", () => {
  const pump: Bill = { shop: "HP", category: "transport", day: today, total: 500, charges: 0, lines: [] };
  assert.equal(mend({ total: null, lines: [{ line: 1, name: null, count: null, rupees: 600, remove: false }] }, pump, allMine(pump), today).bill.total, 600);
  const taxi: Bill = { ...pump, total: 420, charges: 20, lines: [{ name: "Trip", count: 1, amount: 400 }] };
  const now = mend({ total: null, lines: [{ line: 1, rupees: 450 }] }, taxi, allMine(taxi), today).bill;
  assert.deepEqual([now.total, now.lines[0]!.amount], [470, 450]);
});

test("how many there were can change, and may be about one line only", () => {
  const four = say({ heads: 4 })!;
  assert.deepEqual(say({ heads: 3 }, four)!.who[4], who("me", "Friends", "Friends"));
  const two = say({ rest: ["me", "Rahul"] })!;
  assert.deepEqual(say({ heads: 3 }, two)!.who[0], who("me", "Rahul", "Friends"));
  assert.deepEqual(say({ heads: 4 }, say({ lines: [{ line: 1, who: who("me") }] })!)!.who.slice(0, 2), [who("me"), who("me", "Friends", "Friends", "Friends")], "only what is open");
  const table = say({ heads: 3, lines: [{ line: 2, who: who("Priya") }], rest: ["me", "Rahul"], rest_shared: true })!;
  assert.deepEqual([table.who[0], table.who[1]], [who("me", "Rahul"), who("Priya")]);
  const friend = say({ heads: 4, rest: ["me", "Rahul", "Priya", "Friends"], rest_shared: true })!;
  assert.deepEqual([friend.who[0], stillOpen(dinner, friend)], [who("me", "Rahul", "Priya", "Friends"), null], "a friend without a name is one of the four");
  const drinks = say({ lines: [{ line: 5, who: who("me"), heads: 2 }] })!;
  assert.deepEqual([drinks.who[4], drinks.who[0]], [who("me", "Friends"), []]);
  assert.deepEqual(say({ lines: [{ line: 5, who: who("me") }], heads: 2 })!.who[0], [], "the number belongs to that line");
  const some = say({ lines: [{ line: 3, who: [{ name: "me", pieces: 1 }] }], rest: ["Rahul"] })!;
  assert.deepEqual([some.who[2], stillOpen(dinner, some)], [[{ name: "me", pieces: 1 }, { name: "Rahul", pieces: null }], null]);
  const both = say({ lines: [{ line: 3, who: [{ name: "me", pieces: 2 }] }], rest: ["me", "Rahul"] })!;
  assert.deepEqual(both.who[2], [{ name: "me", pieces: 3 }, { name: "Rahul", pieces: 1 }]);
});

test("the wrong person, and some pieces of a line that was settled", () => {
  const was = say({ lines: [{ line: 1, who: who("me") }], rest: ["me", "Rahul"], payer: "Rahul" })!;
  const amit = say({ instead: [{ was: "Rahul", now: "Amit" }] }, was)!;
  assert.deepEqual([amit.who[0], amit.who[4], amit.payer], [who("me"), who("me", "Amit"), "Amit"]);
  const soda = say({ instead: [{ was: "me", now: "Priya" }], lines: [{ line: 5, who: who("Priya") }] }, allMine(dinner))!;
  assert.deepEqual([soda.who[4], soda.who[0]], [who("Priya"), who("me")], "only the line they named");
  assert.deepEqual(say({ amounts: [{ name: "Rahul", rupees: 200 }], rest: ["Rahul"] })!.who[0], who("me", "Rahul"), "what is left is mine");
  const alone = say({ instead: [{ was: "Rahul", now: null }] }, was)!;
  assert.deepEqual([alone.who[4], alone.payer], [who("me"), null]);
  const two = say({ lines: [{ line: 3, who: [{ name: "Rahul", pieces: 2 }] }] }, allMine(dinner))!;
  assert.deepEqual([two.who[2], stillOpen(dinner, two)], [[{ name: "Rahul", pieces: 2 }, { name: "me", pieces: null }], null], "the others are still mine");
});

test("only names and numbers that were said", () => {
  const reply = { about_bill: true, people: [], payer: null, instead: [], lines: [], rest: null, rest_shared: false, whole_bill: false, heads: null, amounts: [], parts: [], fix: null };
  const hear = (said: string, r: object, was = nobody(dinner)) => understood({ ...reply, ...r }, said, dinner, was, today);
  const friends = ["Sagar", "Amit", "Rahul"].map((name) => ({ name, word: "friends" }));
  const treat = hear("I had the biryani, my friends had the rest", { people: friends, lines: [{ line: 2, who: who("me") }], rest: ["Sagar", "Amit", "Rahul"] })!;
  assert.deepEqual(treat.split.who[0], who("someone"), "a word can't name three people");
  assert.deepEqual(hear("आधे राहुल के", { people: [{ name: "Rahul", word: "राहुल" }], rest: ["me", "Rahul"] })!.split.who[0], who("me", "Rahul"));
  assert.deepEqual(hear("half is his", { people: [{ name: "Rahul", word: "Rahul" }], rest: ["me", "Rahul"] })!.split.who[0], who("me"), "nobody said Rahul");
  assert.equal(hear("কাল dinner-এ ১২০০ দিয়েছি, অর্ধেক রাহুলের", { people: [{ name: "Rahul", word: "রাহুলের" }], rest: ["me", "Rahul"], whole_bill: true }), null, "1200 is not on this bill");
  const fix = { total: 1181, shop: null, category: null, day: {}, lines: [] };
  assert.equal(hear("There was a 100 discount, so the total was 1181", { fix })!.bill.total, 1181, "the 100 explains the total");
  assert.ok(hear("1000 by card and 281 in cash, half is Rahul's", { people: [{ name: "Rahul", word: "Rahul" }], rest: ["me", "Rahul"] }));
  assert.ok(hear("we went at 8:45 pm, half is Rahul's", { people: [{ name: "Rahul", word: "Rahul" }], rest: ["me", "Rahul"] }));
  assert.match(hear("Rahul paid 500 and I paid the rest", { paid: [{ name: "Rahul", rupees: 500 }, { name: "me", rupees: null }] })!.ask!, /two people/);
  const both = hear("Rahul paid 500 and I paid the rest, split it equally", { people: [{ name: "Rahul", word: "Rahul" }], paid: [{ name: "Rahul", rupees: 500 }, { name: "me", rupees: null }], amounts: [{ name: "Rahul", rupees: 500 }], rest: ["me", "Rahul"], rest_shared: true })!;
  assert.deepEqual([both.split.who[0], both.split.fixed, both.split.payer], [who("me", "Rahul"), [], null], "who had what still counts");
  assert.equal(hear("I did", { payer: "me" })!.paid, true);
  const open = { ...nobody(dinner), who: dinner.lines.map((_, i) => (i > 1 ? who("me", SOMEONE) : who(i ? "Rahul" : "me"))) };
  const told = understood({ about_bill: true, people: [{ name: "Rahul", word: "Rahul" }], rest: ["me", "Rahul"], rest_shared: true, whole_bill: true, heads: 2 }, "Rahul", dinner, open, today)!.split;
  assert.deepEqual([told.who[0], told.who[1], told.who[2]], [who("me"), who("Rahul"), who("me", "Rahul")], "a name answers the question, what was settled stays");
  const only = hear("the starter was only Rahul's", { people: [{ name: "Rahul", word: "Rahul" }], instead: [{ was: "me", now: null }], lines: [{ line: 1, who: who("Rahul") }] }, allMine(dinner))!.split;
  assert.deepEqual([only.who[0], only.who[1]], [who("Rahul"), who("me")], "nobody leaves the rest of the bill");
  const his = say({ lines: [{ line: 2, who: who("Rahul") }], rest: ["me"] })!;
  const joins = { people: [{ name: "Priya", word: "Priya" }], lines: [{ line: 2, who: who("me", "Rahul", "Priya") }] };
  assert.deepEqual(hear("Priya had some of the biryani too", { ...joins, my_word: null }, his)!.split.who[1], who("Rahul", "Priya"), "the user is only on it when they say so");
  assert.deepEqual(hear("Priya and I had some of it too", { ...joins, my_word: "I" }, his)!.split.who[1], who("me", "Rahul", "Priya"));
  const pays = { ...nobody(dinner), who: dinner.lines.map(() => who("me", "Rahul")), fixed: [{ name: "Rahul", amount: 500 }, { name: "me", amount: 500 }] };
  assert.deepEqual(hear("Priya will pay", { people: [{ name: "Priya", word: "Priya" }] }, pays)!.split.fixed.at(-1), { name: "Priya", amount: 281 });
  const he = { people: [{ name: "Rahul", word: "Rahul" }], payer: "Rahul" };
  assert.equal(hear("Rahul paid", he, open)!.split.payer, "Rahul");
  assert.equal(hear("Rahul paid 1281", { ...he, payer: null, paid: [{ name: "Rahul", rupees: 1281 }] })!.split.payer, "Rahul");
  assert.deepEqual(hear("not Rahul", { ...he, payer: null, instead: [{ was: "Rahul", now: null }] }, open)!.split.who[1], []);
  const three = hear("Rahul paid, split equally between me, Rahul and Priya", { ...he, people: [...he.people, { name: "Priya", word: "Priya" }], rest: ["me", "Rahul", "Priya"], rest_shared: true, whole_bill: true, heads: 3 })!.split;
  assert.deepEqual([three.payer, three.who[0]], ["Rahul", who("me", "Rahul", "Priya")]);
  assert.deepEqual(hear("the biryani was my wife's", { lines: [{ line: 2, who: who("wife") }] })!.split.who[1], who("Wife"));
  assert.ok(hear("split the 1,281 with Rahul", { people: [{ name: "Rahul", word: "Rahul" }], rest: ["me", "Rahul"] }));
  assert.deepEqual(hear("Rahul had 60%", { people: [{ name: "Rahul", word: "Rahul" }], rest: ["me", "Rahul"] })!.split, nobody(dinner), "not half");
});

test("the bill itself can be wrong", () => {
  const was = say({ lines: [{ line: 1, who: who("me") }], rest: ["me", "Rahul"] })!;
  const day = { ago: 2, weekday: null, date: null, month: null };
  const { bill, split } = mend({ total: 1300, shop: "Team dinner", category: "entertainment", day, lines: [{ line: 3, name: null, count: 5, rupees: null, remove: false }, { line: 4, remove: true }, { line: null, name: "Papad", count: 1, rupees: 40, remove: false }] }, dinner, was, today);
  assert.deepEqual([bill.total, bill.shop, bill.category, bill.day], [1300, "Team dinner", "entertainment", "2026-12-24"]);
  assert.deepEqual(bill.lines.map((l) => [l.name, l.count, l.amount]), [["Paneer Tikka", 2, 560], ["Veg Biryani", 1, 260], ["Butter Roti", 5, 160], ["Masala Taak", 3, 150], ["Papad", 1, 40]]);
  assert.deepEqual([split.who[0], split.who[3], split.who[4]], [who("me"), who("me", "Rahul"), []]);
  assert.equal(stillOpen(bill, split), "Who had Papad?");
  const part = say({ parts: [{ name: "Rahul", line: null, part: 60, of: 100 }] })!;
  assert.deepEqual(readSplit(part, dinner), part);
  assert.equal(portions(...Object.values(mend({ total: 2000, lines: [] }, dinner, part, today)) as [Bill, Split])[1]!.paise, 1200_00, "60% of the new total");
  assert.deepEqual(mend(null, dinner, was, today), { bill: dinner, split: was });
  const fixed = mend({ lines: [{ line: 1, name: null, count: null, rupees: 500, remove: false }] }, { ...dinner, lines: dinner.lines.map((l, i) => (i ? l : { ...l, amount: 50 })), total: 1221 }, was, today).bill;
  assert.equal(addsUp(fixed), true, "a row that was misread is right now");
});

test("a bill without lines, and one that is all mine", () => {
  const petrol: Bill = { shop: "HP Petrol", category: "transport", day: today, lines: [], total: 500, charges: 0 };
  assert.equal(stillOpen(petrol, nobody(petrol)), "Who had what?");
  assert.deepEqual(entryFor(petrol, allMine(petrol)), { kind: "spent", amount: 500, title: "HP Petrol", category: "transport", people: [], heads: null, my_share: null, day: today });
  assert.equal(entryFor(dinner, allMine(dinner))?.kind, "spent");
});

test("a sentence about something else, and broken replies", () => {
  assert.equal(say({ about_bill: false, rest: ["me"] }), null);
  assert.equal(say({}), null);
  assert.equal(merge(null, dinner, nobody(dinner)), null);
  assert.equal(say({ lines: [{ line: 9, who: who("me") }, { line: 0, who: who("me") }, { line: 1, who: [] }] }), null);
  const split = say({ lines: [{ line: 1, who: who("I", "Rahul", "rahul") }] })!;
  assert.deepEqual(split.who[0], who(ME, "Rahul"));
  assert.deepEqual(readSplit(split, dinner), split);
  assert.deepEqual(readSplit({ who: "x", payer: 5, fixed: [null] }, dinner), nobody(dinner));
});

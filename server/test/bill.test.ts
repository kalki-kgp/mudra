import assert from "node:assert/strict";
import { test } from "node:test";
import { better, billDay, cleanBill, fromPhoto } from "../src/bill.ts";
import { addsUp, allMine, entryFor, extras, nobody, stillOpen, type Bill } from "../src/split.ts";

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

test("a bill without lines, and one that is all mine", () => {
  const petrol: Bill = { shop: "HP Petrol", category: "transport", day: today, lines: [], total: 500, charges: 0 };
  assert.equal(stillOpen(petrol, nobody(petrol)), "Who had what?");
  assert.deepEqual(entryFor(petrol, allMine(petrol)), { kind: "spent", amount: 500, title: "HP Petrol", category: "transport", people: [], heads: null, my_share: null, day: today });
  assert.equal(entryFor(dinner, allMine(dinner))?.kind, "spent");
});

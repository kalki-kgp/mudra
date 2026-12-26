// With bills in the book: which bill is a sentence about, or is it a new payment? "naan 40" is a new naan, "the naan was mine" is not.
// SARVAM_API_KEY=… node evals/about.ts [words in the sentences to run]
import type { Entry } from "../src/ledger.ts";
import type { Category } from "../src/money.ts";
import { sort, type Known } from "../src/sort.ts";
import { allMine, nobody, type Bill } from "../src/split.ts";
import type { Turn } from "../src/talk.ts";
import { hotel } from "./paper.ts";
import "./patient.ts";

const key = process.env.SARVAM_API_KEY;
if (!key) throw new Error("Set SARVAM_API_KEY");
const only = process.argv.slice(2).join(" ").toLowerCase();

const paper = (shop: string, category: Category, day: string, total: number, charges: number, lines: [string, number, number][]): Bill =>
  ({ shop, category, day, total, charges, lines: lines.map(([name, count, amount]) => ({ name, count, amount })) });
const blue = paper("The Blue Door Kitchen", "food", "2026-12-24", 2800, 260, [
  ["Dal Makhani", 1, 345], ["Butter Naan", 6, 390], ["Paneer Lababdar", 1, 385], ["Chicken Biryani", 2, 840], ["Fresh Lime Soda", 3, 360], ["Gulab Jamun", 2, 220]]);
const dmart = paper("DMart", "groceries", "2026-12-26", 1012, -74, [
  ["Aashirvaad Atta 5kg", 1, 275], ["Amul Butter 500g", 1, 285], ["Tata Salt", 2, 56], ["Surf Excel 1kg", 1, 240], ["Onion", 1, 62], ["Maggi 12 Pack", 1, 168]]);
const who = (...names: string[]) => names.map((name) => ({ name, pieces: null }));
/** Bills that are in the book, and the same ones when nobody has said yet who had what. */
const cafe: Known = { bill: blue, split: { who: [who("me", "Rahul"), who("me", "Rahul"), who("me"), who("Rahul"), who("me", "Rahul"), who("me", "Rahul")], payer: null, fixed: [] }, id: "cafe" };
const inn: Known = { bill: hotel, split: { who: [who("me"), who("Rahul"), who("me", "Rahul"), who("me", "Rahul"), who("me", "Rahul")], payer: null, fixed: [] }, id: "inn" };
const shop: Known = { bill: dmart, split: allMine(dmart), id: "shop" };
const open: Known = { bill: blue, split: nobody(blue), id: null };
const openInn: Known = { bill: hotel, split: nobody(hotel), id: null };

const spent = (title: string, amount: number, day: string): Entry => ({ day, kind: "spent", amount, title, category: "transport", people: [], heads: null, my_share: null });
const wrote: Turn[] = [{ said: "Rahul and I shared it, the paneer was mine", reply: "Written in the book: The Blue Door Kitchen ₹2,800. Rahul owes you ₹1,650" }];
const book = [spent("Petrol", 500, "2026-12-24"), spent("Auto", 105, "2026-12-26")];

/** The bill on the screen comes first. want is the bill they mean, and whether they said something else too. */
const CASES: { say: string; bills: Known[]; want: Known | null; more?: boolean; talk?: Turn[] }[] = [
  // Buying the same thing again
  ...["biryani 180", "had biryani for 180", "बिरयानी ली 180 की", "naan 40"].map((say) => ({ say, bills: [cafe], want: null })),
  ...["रोटी 30", "भाजी 120", "वडापाव 25"].map((say) => ({ say, bills: [inn], want: null })),
  ...["Maggi 28", "butter 60", "नमक 25"].map((say) => ({ say, bills: [shop], want: null })),
  { say: "soda 40", bills: [open], want: null },
  // Correcting what is on it
  ...["the maggi was 150", "Maggi was Rahul's"].map((say) => ({ say, bills: [shop], want: shop })),
  ...["the biryani was 900, not 840", "Total 2700", "Actually Rahul paid it", "The biryani was mine and the bill was 2700, not 2800"].map((say) => ({ say, bills: [cafe], want: cafe })),
  ...["No, 2700", "no, three"].map((say) => ({ say, bills: [cafe], talk: wrote, want: cafe })),
  // Another bill than the one on the screen
  ...["the Mudra Bhojanalay bill was 1300", "Mudra Bhojanalay was 1300", "the puranpoli was Priya's", "पुरनपोली प्रिया की थी"].map((say) => ({ say, bills: [cafe, inn], want: inn })),
  ...["Blue Door चं बिल 2700 होतं", "the naan was only Rahul's", "the soda was Amit's", "Thursday's bill was 2700"].map((say) => ({ say, bills: [inn, cafe], want: cafe })),
  { say: "the Blue Door bill was 2700", bills: [openInn, cafe], want: cafe },
  ...["the petrol was 600", "delete the auto"].map((say) => ({ say, bills: [cafe], want: null })),
  // A second photo, after the first bill was shared. What names no bill is about the new one.
  ...["split it equally with Priya", "all mine", "Priya had half", "we were three", "the rest is mine", "बाकी सगळं माझं", "Rahul paid", "आधा प्रिया का", "Me and Priya", "the paneer was mine, Priya had the rest"]
    .map((say) => ({ say, bills: [openInn, cafe], talk: wrote, want: openInn })),
  ...["the naan was only Rahul's", "the biryani at Blue Door was Amit's"].map((say) => ({ say, bills: [openInn, cafe], talk: wrote, want: cafe })),
  // Two things in one sentence
  ...["Auto 80 and the biryani was Amit's", "chai 10, and the soda was only mine", "the naan was Rahul's and Rahul gave me 500", "Auto 80, and the bill was 2700", "the naan was only Rahul's, and I took an auto for 90"]
    .map((say) => ({ say, bills: [cafe], want: cafe, more: true })),
  // Money between people
  ...["राहुल ने 200 दिए", "Rahul paid 200", "Amit owes me 200", "Rahul gave me 100", "Rahul paid his part", "Rahul paid me back 500"].map((say) => ({ say, bills: [cafe], want: null })),
  { say: "Rahul gave me 500", bills: [open], want: null },
  // Who had what
  ...["Rahul will give me 1000, the rest is mine", "Rahul paid 800 and I paid the rest, split it equally", "We had one more lime soda, 120", "The biryani was mine, Rahul had the rest", "Rahul", "four", "अमितचे 200",
    "Rahul 1000, rest mine", "Dal Makhani and the naan were mine", "बिर्याणी राहुलची, बाकी आम्ही दोघांनी share केलं", "we were four, me, Rahul, Priya and a friend, split it equally",
    "Me and my wife shared the paneer and the naan, my brother had the biryani, and the rest was mine"].map((say) => ({ say, bills: [open], want: open })),
  // Questions
  ...["how much was the biryani?", "how much does Rahul owe me for the dinner?", "बिर्याणी कितीची होती?"].map((say) => ({ say, bills: [cafe], want: null })),
];

const cases = CASES.filter((c) => c.say.toLowerCase().includes(only));
const waiting = [...cases];
const begun = performance.now();
let [done, right] = [0, 0];
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let c = waiting.shift(); c; c = waiting.shift()) {
    const got = await sort(key, c.say, c.bills, true, book, "2026-12-26", c.talk ?? []).catch((e: unknown) => String(e).slice(0, 200));
    const good = typeof got === "object" && got.bills.length === (c.want ? 1 : 0) && got.bills[0]?.bill === (c.want ?? undefined) && !!got.others === (!c.want || !!c.more);
    done++;
    if (good) right++;
    const s = (performance.now() - begun) / 1000;
    console.log(`${done}/${cases.length} ${s.toFixed(0)}s eta ${((s / done) * (cases.length - done)).toFixed(0)}s ${good ? "right" : "WRONG"}\n    ${c.say}`
      + (good ? "" : `\n    ${typeof got === "string" ? got : JSON.stringify({ bills: got.bills.map((b) => [b.bill.bill.shop, b.words]), others: got.others })}`));
  }
}));
console.log(`${right} of ${done} right`);

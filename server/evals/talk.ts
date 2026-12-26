// Grades whole conversations: corrections, removals, goals, follow-ups and small talk.
// SARVAM_API_KEY=… node evals/talk.ts [words in the sentences to run]
import type { Language } from "../src/assistant.ts";
import { openingFor, type Entry, type Settings } from "../src/ledger.ts";
import { listen, type Reply } from "../src/listen.ts";
import type { Turn } from "../src/talk.ts";
import "./patient.ts";

const key = process.env.SARVAM_API_KEY;
if (!key) throw new Error("Set SARVAM_API_KEY");
const only = process.argv.slice(2).join(" ").toLowerCase();

const today = "2026-12-22";
const e = (id: string, day: string, title: string, amount: number, more: Partial<Entry> = {}): Entry => ({
  id, day, kind: "spent", amount, title, category: "food", people: [], heads: null, my_share: null, ...more,
});
const people = (...all: (string | [string, number])[]) => all.map((p) => (typeof p === "string" ? { name: p, share: null } : { name: p[0], share: p[1] }));
// Two months, oldest first, the way the page sends them. "dinner" is the last one written, and rent is far back.
const book: Entry[] = [
  ...["2026-11", "2026-12"].flatMap((m) => [
    e(`salary${m}`, `${m}-01`, "Salary", 32000, { kind: "received", category: "salary" }),
    e(`rent${m}`, `${m}-01`, "Rent", 11000, { category: "rent" }),
    e(`food${m}`, `${m}-06`, "Swiggy", m === "2026-11" ? 1900 : 2600),
    e(`petrol${m}`, `${m}-11`, "Petrol", 1500, { category: "transport" }),
  ]),
  e("shirt", "2026-11-13", "Shirt", 1400, { category: "shopping" }),
  ...Array.from({ length: 21 }, (_, i) => e(`tea${i}`, `2026-12-${String(i + 1).padStart(2, "0")}`, i % 3 ? "Tea" : "Bus", 20 + (i % 3) * 5)),
  e("loan", "2026-12-14", "Loan", 2500, { kind: "lent", category: "other", people: people("Amit") }),
  e("movie", "2026-12-18", "Movie", 600, { kind: "they_paid", category: "entertainment", people: people("Sagar") }),
  e("vegetables", "2026-12-21", "Vegetables", 120, { category: "groceries" }),
  e("milk", "2026-12-22", "Milk", 60, { category: "groceries" }),
  e("auto", "2026-12-22", "Auto", 80, { category: "transport" }),
  e("dinner", "2026-12-21", "Dinner", 1200, { kind: "split", people: people("Rahul") }),
];
/** Puts 14,000 in hand, so shoes for 3,000 miss the goal. */
const settings: Settings = { opening: openingFor(14000, book), goal: 10000 };
const swap = (id: string, more: Partial<Entry>) => book.map((x) => (x.id === id ? { ...x, ...more } : x));

const wrote: Turn[] = [{ said: "काल dinner चे 1200 दिले, अर्धे राहुलचे", reply: "Written in the book: Dinner ₹1,200, Rahul owes you ₹600" }];
const shoes: Turn[] = [{ said: "Should I buy shoes for 3,000?", reply: "You can pay for them, but you'll miss your savings goal this month." }];
const joote: Turn[] = [{ said: "3000 के shoes ले लूँ क्या?", reply: "ले सकते हो, लेकिन इस महीने का savings goal पूरा नहीं होगा।" }];
const phone: Turn[] = [{ said: "Should I buy a phone for 40,000?", reply: "No, money would run out before the month ends." }];
const both: Turn[] = [{ said: "Auto 80 and milk 60", reply: "Written in the book: Auto ₹80; Milk ₹60" }];

type Check = (r: Reply) => string | null;
type Money = [kind: string, amount: number, ...names: string[]];
interface Want {
  added?: Money[];
  /** What must be different in an entry. debts are rupees per person, whichever way the parts were written down. */
  changed?: Record<string, Partial<Entry> & { debts?: Record<string, number> }>;
  removed?: string[];
  hand?: number;
  goal?: number;
  aim?: { amount: number; by: string };
  question?: RegExp;
}
/** One new payment, today or not, and nothing older touched. */
const onlyNew = (amount: number, ...names: string[]): Check => (r) =>
  (r.type === "done" && r.added.length === 1 && r.added[0]!.amount === amount && r.added[0]!.people.map((p) => p.name).join() === names.join()
    && !r.changed.length && !r.removed.length && !r.question ? null : show(r));
/** Everything the sentence did, and nothing else. */
const does = (want: Want, from: Entry[] = book): Check => (r) => {
  if (r.type !== "done") return r.type === "answer" ? `answer: ${r.text}` : r.type;
  const added = r.added.map((x) => [x.kind, x.amount, ...x.people.map((p) => p.name).sort()].join(" ")).sort();
  const wanted = (want.added ?? []).map(([kind, amount, ...names]) => [kind, amount, ...names.sort()].join(" ")).sort();
  if (added.join("; ") !== wanted.join("; ")) return `added ${added.join("; ") || "nothing"}`;
  if (r.removed.sort().join() !== (want.removed ?? []).sort().join()) return `removed ${r.removed.join() || "nothing"}`;
  if (r.changed.map((x) => x.id).sort().join() !== Object.keys(want.changed ?? {}).sort().join()) return `changed ${r.changed.map((x) => x.id).join() || "nothing"}`;
  for (const x of r.changed) {
    const { debts, ...more } = want.changed![x.id!]!;
    const plain = ({ kind, amount, day, title }: Entry) => JSON.stringify([kind, amount, day, title.toLowerCase()]);
    const now = { ...from.find((y) => y.id === x.id)!, ...more };
    if (plain(x) !== plain(debts && !more.kind ? { ...now, kind: x.kind } : now)) return plain(x);
    const owes = Object.fromEntries(x.effect.debts.map((d) => [d.name, d.paise / 100]));
    const sorted = (o: object) => JSON.stringify(Object.entries(o).sort());
    if (debts && sorted(owes) !== sorted(debts)) return JSON.stringify(owes);
  }
  if (r.hand !== (want.hand ?? null)) return `hand ${r.hand}`;
  if ((r.goal?.amount ?? null) !== (want.goal ?? null)) return `goal ${r.goal?.amount}`;
  if ((r.goal?.aim?.amount ?? null) !== (want.aim?.amount ?? null) || (r.goal?.aim?.by ?? null) !== (want.aim?.by ?? null)) return JSON.stringify(r.goal);
  return want.question ? (want.question.test(r.question ?? "") ? null : `question ${r.question}`) : r.question && `question ${r.question}`;
};
const answers = (language: Language, price?: number | null, words?: RegExp): Check => (r) => {
  if (r.type !== "answer") return `${r.type} ${show(r)}`;
  if (r.language !== language) return `in ${r.language}: ${r.text}`;
  if (price !== undefined && (r.verdict?.price ?? null) !== (price === null ? null : price * 100)) return `price ${r.verdict?.price}: ${r.text}`;
  // The answer can't do anything, so it must not say that it did.
  if (/\b(corrected|changed|updated|removed|deleted|saved it|written)\b/i.test(r.text) && price === undefined) return r.text;
  return words && !words.test(r.text) ? r.text : null;
};

const CASES: { say: string; talk?: Turn[]; book?: Entry[]; want: Check }[] = [
  // Corrections
  { say: "No, it was 800, not 1200", talk: wrote, want: does({ changed: { dinner: { amount: 800, debts: { Rahul: 400 } } } }) },
  { say: "नाही, नऊशे होते", talk: wrote, want: does({ changed: { dinner: { amount: 900, debts: { Rahul: 450 } } } }) },
  { say: "नहीं, वो परसों का था", talk: wrote, want: does({ changed: { dinner: { day: "2026-12-20" } } }) },
  { say: "Call it Team dinner", talk: wrote, want: does({ changed: { dinner: { title: "Team dinner", debts: { Rahul: 600 } } } }) },
  { say: "Put it under entertainment", talk: wrote, want: does({ changed: { dinner: { category: "entertainment" } } }) },
  { say: "Put the petrol under other", want: does({ changed: { "petrol2026-12": { category: "other" } } }) },
  { say: "ऑटो को shopping में डालो", want: does({ changed: { auto: { category: "shopping" } } }) },
  { say: "Petrol 500, put it under transport", want: onlyNew(500) },
  { say: "Priya was there too", talk: wrote, want: does({ changed: { dinner: { debts: { Rahul: 400, Priya: 400 } } } }) },
  { say: "it was with Rohan, not Rahul", talk: wrote, want: does({ changed: { dinner: { debts: { Rohan: 600 } } } }) },
  { say: "No, the bill was 1000 and Rahul's part is 600", talk: wrote, want: does({ changed: { dinner: { amount: 1000, debts: { Rahul: 600 } } } }) },
  { say: "Actually Rahul paid for the dinner, not me", talk: wrote, want: does({ changed: { dinner: { kind: "they_paid", debts: { Rahul: -600 } } } }) },
  { say: "The auto was 90", want: does({ changed: { auto: { amount: 90 } } }) },
  { say: "वो सब्ज़ी वाला एक सौ पचास का था", want: does({ changed: { vegetables: { amount: 150 } } }) },
  { say: "அது 1000 ரூபாய், 1200 இல்ல", talk: wrote, want: does({ changed: { dinner: { amount: 1000, debts: { Rahul: 500 } } } }) },
  { say: "Rahul came along for the vegetables too", want: does({ changed: { vegetables: { kind: "split", debts: { Rahul: 60 } } } }) },
  {
    say: "Actually Priya paid the bill, not me", talk: wrote, book: swap("dinner", { amount: 800, people: people(["Rahul", 60], "Priya", "Sagar"), heads: 5 }),
    want: does({ changed: { dinner: { amount: 800, kind: "they_paid", debts: { Priya: -185 } } } }),
  },
  // Far back in the book, or two at once
  { say: "Change the rent to 12000", want: does({ changed: { "rent2026-12": { amount: 12000 } } }) },
  { say: "Change the rent to 12000", talk: [{ said: "Ok, I bought them", reply: "Written in the book: Shoes ₹3,000" }], want: does({ changed: { "rent2026-12": { amount: 12000 } } }) },
  { say: "भाडं बारा हजार होतं, अकरा नाही", want: does({ changed: { "rent2026-12": { amount: 12000 } } }) },
  { say: "Remove the shirt", want: does({ removed: ["shirt"] }) },
  { say: "Delete the salary from last month", want: does({ removed: ["salary2026-11"] }) },
  { say: "पिछले महीने का petrol 1700 का था", want: does({ changed: { "petrol2026-11": { amount: 1700 } } }) },
  { say: "The auto was 90 and the milk was 50", talk: both, want: does({ changed: { auto: { amount: 90 }, milk: { amount: 50 } } }) },
  { say: "The auto was 90 and the milk was 50", want: does({ changed: { auto: { amount: 90 }, milk: { amount: 50 } } }) },
  { say: "The November rent was 10500", want: does({ changed: { "rent2026-11": { amount: 10500 } } }) },
  { say: "The November auto was 900", want: answers("en-IN", null, /press|list/i) },
  { say: "Amit ne paise wapas kar diye, aur milk 65 ka tha", want: does({ added: [["got_back", 2500, "Amit"]], changed: { milk: { amount: 65 } } }) },
  { say: "Amit paid me back, and the auto was 90, not 80", want: does({ added: [["got_back", 2500, "Amit"]], changed: { auto: { amount: 90 } } }) },
  { say: "The auto was 90, and another auto for 90 after that", want: does({ changed: { auto: { amount: 90 } }, added: [["spent", 90]] }) },
  { say: "No, split it equally", talk: wrote, book: swap("dinner", { amount: 800, people: people(["Rahul", 60]) }), want: does({ changed: { dinner: { amount: 800, debts: { Rahul: 400 } } } }) },
  { say: "The auto wasn't 80", want: answers("en-IN", null, /how much|what/i) },
  { say: "90", talk: [{ said: "The auto wasn't 80", reply: "How much was the auto?" }], want: does({ changed: { auto: { amount: 90 } } }) },
  { say: "ninety", talk: [{ said: "The auto wasn't 80", reply: "How much was the auto?" }], want: does({ changed: { auto: { amount: 90 } } }) },
  { say: "नब्बे रुपये", talk: [{ said: "The auto wasn't 80", reply: "How much was the auto?" }], want: does({ changed: { auto: { amount: 90 } } }) },
  { say: "800 कर दो", talk: wrote, want: does({ changed: { dinner: { amount: 800, debts: { Rahul: 400 } } } }) },
  { say: "make it 800", talk: wrote, want: does({ changed: { dinner: { amount: 800, debts: { Rahul: 400 } } } }) },
  { say: "no, it was 800, and remove the milk", talk: wrote, want: does({ changed: { dinner: { amount: 800, debts: { Rahul: 400 } } }, removed: ["milk"] }) },
  { say: "Change the gym fee to 900", want: answers("en-IN", null, /press|list/i) },
  { say: "Delete the hotel booking", talk: wrote, want: answers("en-IN", null, /press|list/i) },
  { say: "no, it was 500", talk: [{ said: "Movie 400", reply: "Taken back. Movie ₹400 is not in the book" }], want: does({ added: [["spent", 500]] }) },
  { say: "no, it was 500", talk: [...wrote, { said: "Movie 400", reply: "Taken back. Movie ₹400 is not in the book" }], want: does({ added: [["spent", 500]] }) },
  { say: "नाही, 1000 होते", talk: [{ said: wrote[0]!.said, reply: "Taken back. Dinner ₹1,200, Rahul owes you ₹600 is not in the book" }], book: book.slice(0, -1), want: does({ added: [["split", 1000, "Rahul"]] }) },
  { say: "no, 900", talk: [...wrote, { said: "no, it was 800", reply: "Put back as it was" }], want: does({ changed: { dinner: { amount: 900, debts: { Rahul: 450 } } } }) },
  { say: "Change the rent to 12000", talk: [{ said: "Movie 400", reply: "Taken back. Movie ₹400 is not in the book" }], want: does({ changed: { "rent2026-12": { amount: 12000 } } }) },
  // Out of the book
  { say: "Delete the last one", want: does({ removed: ["dinner"] }) },
  { say: "Delete the last one", talk: [{ said: "delete the last one", reply: "Taken out: Coffee ₹90" }], want: does({ removed: ["dinner"] }) },
  { say: "शेवटची नोंद काढून टाक", talk: wrote, want: does({ removed: ["dinner"] }) },
  { say: "वो हटा दो", talk: wrote, want: does({ removed: ["dinner"] }) },
  { say: "Remove the auto and the vegetables", want: does({ removed: ["auto", "vegetables"] }) },
  { say: "Amit चं loan काढून टाक, चुकून टाकलं", want: does({ removed: ["loan"] }) },
  { say: "Remove all the bus entries", want: does({ removed: [0, 3, 6, 9, 12, 15, 18].map((i) => `tea${i}`) }) },
  { say: "Delete everything", want: answers("en-IN", null) },
  // Goals and the money they have
  { say: "I have 25,000 in the bank right now", want: does({ hand: 25000 }) },
  { say: "माझ्याकडे आत्ता अठरा हजार आहेत", want: does({ hand: 18000 }) },
  { say: "मेरे पास अभी 12500 रुपये हैं", want: does({ hand: 12500 }) },
  { say: "Set my savings goal to 12000", want: does({ goal: 12000 }) },
  { say: "मला दर महिन्याला पाच हजार वाचवायचे आहेत", want: does({ goal: 5000 }) },
  { say: "I want to save 50,000 by June for a trip", want: does({ goal: 8334, aim: { amount: 50000, by: "2027-06-30" } }) },
  { say: "Save 30,000 for a phone in 6 months", want: does({ goal: 5000, aim: { amount: 30000, by: "2027-06-30" } }) },
  { say: "Save 5 lakh by January 2030 for a house", want: does({ goal: 13514, aim: { amount: 500000, by: "2030-01-31" } }) },
  { say: "मुझे मार्च तक laptop के लिए साठ हज़ार जोड़ने हैं", want: does({ goal: 20000, aim: { amount: 60000, by: "2027-03-31" } }) },
  { say: "I want to save 24,000 by December", want: does({ goal: 2000, aim: { amount: 24000, by: "2027-12-31" } }) },
  { say: "Forget the savings goal", want: does({ goal: 0 }) },
  { say: "मला आता savings goal नको", want: does({ goal: 0 }) },
  { say: "I want to save 1 lakh for a bike", want: answers("en-IN", null, /when|month/i) },
  { say: "by March", talk: [{ said: "I want to save 1 lakh for a bike", reply: "By which month do you need the money?" }], want: does({ goal: 33334, aim: { amount: 100000, by: "2027-03-31" } }) },
  // Two things in one sentence
  { say: "I have 25,000 in the bank and I want to save 1 lakh for a bike", want: does({ hand: 25000, question: /month/ }) },
  { say: "I have 25,000 in the bank and I want to keep 5000 every month", want: does({ hand: 25000, goal: 5000 }) },
  { say: "Got a bonus of 5000, now I have 40,000 in total", want: does({ added: [["received", 5000]], hand: 40000 }) },
  { say: "no it was 800, and add coffee 30", talk: wrote, want: does({ changed: { dinner: { amount: 800, debts: { Rahul: 400 } } }, added: [["spent", 30]] }) },
  { say: "Auto 50 and I also got a haircut", want: does({ added: [["spent", 50]], question: /haircut/i }) },
  // Follow-ups
  { say: "What about 2000?", talk: shoes, want: answers("en-IN", 2000) },
  { say: "और 2000 के?", talk: joote, want: answers("hi-IN", 2000) },
  // One month with the goal paused, another with it kept
  { say: "So when can I buy it?", talk: phone, want: answers("en-IN", 40000, /(February|March|April|May).*2027.*(2027|2028)/) },
  { say: "मग कधी घेता येईल?", talk: phone, want: answers("mr-IN", 40000, /2027.*(2027|2028)/) },
  { say: "So when can I buy them?", talk: shoes, want: answers("en-IN", 3000, /January|wait|month/i) },
  { say: "मग कधी घेऊ?", talk: [{ said: "3000 चे shoes घेऊ का?", reply: "घेऊ शकतोस, पण या महिन्याचं savings goal चुकेल." }], want: answers("mr-IN", 3000) },
  { say: "Ok, I bought them", talk: shoes, want: does({ added: [["spent", 3000]] }) },
  { say: "ठीक है, ले लिए", talk: joote, want: does({ added: [["spent", 3000]] }) },
  { say: "450", talk: [{ said: "I got a haircut", reply: "How much was the haircut?" }], want: does({ added: [["spent", 450]] }) },
  // No amount said
  { say: "Amit paid me back", want: does({ added: [["got_back", 2500, "Amit"]] }) },
  { say: "Rahul and Amit both paid me back", want: does({ added: [["got_back", 600, "Rahul"], ["got_back", 2500, "Amit"]] }) },
  { say: "सागरचे पैसे मी परत दिले", want: does({ added: [["paid_back", 300, "Sagar"]] }) },
  { say: "I got a haircut", want: answers("en-IN", null, /how much/i) },
  { say: "I got a haircut", book: [e("cut", "2026-11-20", "Haircut", 250), ...book, e("cut2", "2026-12-22", "Haircut", 250)], want: answers("en-IN", null, /how much/i) },
  { say: "चहा घेतला", want: answers("mr-IN", null, /किती/) },
  // Bigger questions
  { say: "Can I buy a phone for 45,000?", want: answers("en-IN", 45000) },
  { say: "Is an EMI of 3000 for 12 months ok?", want: answers("en-IN", null, /3,000|month/) },
  { say: "क्या मैं 8000 की EMI दे पाऊँगा?", want: answers("hi-IN", null) },
  // Small talk, money still to come, and other people's money
  { say: "What can you do?", want: answers("en-IN", null) },
  { say: "तू काय काय करू शकतोस?", want: answers("mr-IN", null) },
  { say: "Remind me to ask Amit for the money", want: answers("en-IN", null) },
  { say: "धन्यवाद!", want: answers("hi-IN", null) },
  { say: "Will pay 500 to the maid tomorrow", want: answers("en-IN", null) },
  { say: "उद्या भाडं 11000 द्यायचं आहे", want: answers("mr-IN", null) },
  { say: "Friday ko bijli ka bill 900 bharna hai", want: answers("hi-IN", null) },
  { say: "I have to pay 2000 for the gym next week", want: answers("en-IN", null) },
  { say: "Rahul paid his rent, 9000", want: answers("en-IN", null, /^(?!.*once it)/i) },
  { say: "Priya bought a phone for 30000", want: answers("en-IN", null) },
  { say: "माझ्या भावाने petrol वर 2000 खर्च केले", want: answers("mr-IN", null) },
  // Still plain payments, whatever was said before
  { say: "Auto 90", talk: [{ said: "Auto 80", reply: "Written in the book: Auto ₹80" }], want: does({ added: [["spent", 90]] }) },
  { say: "Auto 90", want: does({ added: [["spent", 90]] }) },
  { say: "ऑटो नव्वद रुपये", talk: [{ said: "ऑटो ऐंशी रुपये", reply: "Written in the book: Auto ₹80" }], want: does({ added: [["spent", 90]] }) },
  { say: "auto ke 90 diye", talk: [{ said: "auto ke 80 diye", reply: "Written in the book: Auto ₹80" }], want: does({ added: [["spent", 90]] }) },
  { say: "চা 25 টাকা", talk: [{ said: "চা 20 টাকা", reply: "Written in the book: Tea ₹20" }], want: does({ added: [["spent", 25]] }) },
  { say: "ऑटो नव्वदचा होता", talk: [{ said: "ऑटो ऐंशी रुपये", reply: "Written in the book: Auto ₹80" }], want: does({ changed: { auto: { amount: 90 } } }) },
  { say: "milk 65", talk: both, want: does({ added: [["spent", 65]] }) },
  { say: "Tea 20", talk: wrote, want: does({ added: [["spent", 20]] }) },
  { say: "Dinner 700", talk: wrote, want: does({ added: [["spent", 700]] }) },
  { say: "चहा वीस रुपये", talk: shoes, want: does({ added: [["spent", 20]] }) },
  { say: "चाय 15 की ली", talk: [{ said: "चाय 20", reply: "Written in the book: Tea ₹20" }], want: does({ added: [["spent", 15]] }) },
  // Told with "was", but of another person or another day than the one in the book
  { say: "Dinner was 900 with Neha", want: onlyNew(900, "Neha") },
  { say: "खाना नेहा के साथ 900 का था", want: onlyNew(900, "Neha") },
  { say: "Dinner was 250 today", want: onlyNew(250) },
  { say: "Last week's petrol was 1700", want: does({ changed: { "petrol2026-12": { amount: 1700 } } }) },
  { say: "The dinner with Rahul was 900", want: does({ changed: { dinner: { amount: 900, debts: { Rahul: 450 } } } }) },
  { say: "it was 900 with Neha", talk: wrote, want: does({ changed: { dinner: { amount: 900, debts: { Neha: 450 } } } }) },
  { say: "Rahul paid 900 for lunch, half is mine", talk: wrote, want: does({ added: [["they_paid", 900, "Rahul"]] }) },
  { say: "Paid 300 for Aai's medicines", want: (r) => (r.type === "done" && r.added[0]?.amount === 300 && r.added[0].effect.out === 30000 ? null : show(r)) },
  { say: "Paid Amit 300 for the cab", talk: wrote, want: (r) => (r.type === "done" && r.added[0]?.amount === 300 ? null : show(r)) },
];
function show(r: Reply): string {
  if (r.type === "nothing") return "nothing";
  if (r.type === "answer") return r.text;
  if (r.type === "bill") return `bill: ${r.question}`;
  const names = (all: Entry[]) => all.map((x) => `${x.title} ${x.kind} ${x.amount} ${x.people.map((p) => `${p.name} ${p.share ?? ""}`)}`).join("; ");
  return JSON.stringify({ added: names(r.added), changed: names(r.changed), removed: r.removed.join(), hand: r.hand, goal: r.goal, question: r.question });
}

const cases = CASES.filter((c) => c.say.toLowerCase().includes(only));
const begun = performance.now();
const times: number[] = [];
let done = 0;
let right = 0;
const waiting = [...cases];
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let c = waiting.shift(); c; c = waiting.shift()) {
    const start = performance.now();
    let bad: string | null;
    let got = "";
    try {
      const r = await listen(key, { audio: null, text: c.say, today, entries: c.book ?? book, settings, talk: c.talk ?? [] });
      got = `${r.type}: ${show(r)}`;
      bad = c.want(r);
    } catch (error) {
      bad = String(error).slice(0, 200);
    }
    times.push((performance.now() - start) / 1000);
    done++;
    if (!bad) right++;
    const s = (performance.now() - begun) / 1000;
    console.log(`${done}/${cases.length} ${s.toFixed(0)}s eta ${((s / done) * (cases.length - done)).toFixed(0)}s ${bad ? `WRONG (${bad})` : "right"}\n    ${c.say}\n    ${got}`);
  }
}));
times.sort((a, b) => a - b);
console.log(`${right} of ${done} right, median ${times[Math.floor(times.length / 2)]?.toFixed(1)}s, slowest ${times.at(-1)?.toFixed(1)}s`);

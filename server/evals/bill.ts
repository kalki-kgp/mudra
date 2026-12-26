// Reads the example photo with both readers. Then says who had what on a bill, in 11 languages, and checks what everyone pays.
// SARVAM_API_KEY=… node evals/bill.ts [words in the sentences to run]
import { readFile } from "node:fs/promises";
import { fromPhoto, look, readBill } from "../src/bill.ts";
import { effect } from "../src/money.ts";
import { whoHad, type Read } from "../src/share.ts";
import { sort } from "../src/sort.ts";
import { entryFor, nobody, SOMEONE, stillOpen, type Bill, type Split } from "../src/split.ts";
import type { Turn } from "../src/talk.ts";
import { hotel } from "./paper.ts";
import "./patient.ts";

const key = process.env.SARVAM_API_KEY;
if (!key) throw new Error("Set SARVAM_API_KEY");
const only = process.argv.slice(2).join(" ").toLowerCase();

const cafe: Bill = {
  shop: "The Blue Door Kitchen", category: "food", day: "2026-12-24", total: 2800, charges: 260,
  lines: [
    { name: "Dal Makhani", count: 1, amount: 345 }, { name: "Butter Naan", count: 6, amount: 390 }, { name: "Paneer Lababdar", count: 1, amount: 385 },
    { name: "Chicken Biryani", count: 2, amount: 840 }, { name: "Fresh Lime Soda", count: 3, amount: 360 }, { name: "Gulab Jamun", count: 2, amount: 220 },
  ],
};
const tea: Bill = { shop: "Amruttulya", category: "food", day: "2026-12-26", total: 450, charges: 0, lines: [{ name: "Chai", count: 10, amount: 200 }, { name: "Vada Pav", count: 10, amount: 250 }] };
const petrol: Bill = { shop: "HP Petrol Pump", category: "transport", day: "2026-12-25", lines: [], total: 500, charges: 0 };
const PEOPLE = ["Rahul", "Priya", "Amit", "Sagar"];
const TODAY = "2026-12-26";

const had = (bill: Bill, lines: Record<number, string[]>, more: Partial<Split> = {}): Split =>
  ({ ...nobody(bill), who: nobody(bill).who.map((_, i) => (lines[i + 1] ?? []).map((name) => ({ name, pieces: null }))), ...more });

interface Want {
  /** Rupees each one owes me. Below zero: I owe them. */
  owes?: Record<string, number>;
  mine?: number;
  open?: RegExp;
  /** What it can't do yet. */
  ask?: RegExp;
  /** What the bill itself says now. */
  bill?: Partial<Bill>;
  /** Not about the bill at all. */
  other?: true;
}
// The paneer is mine, the biryani Rahul's, and the rest is shared by the two: 560 + 200 and 260 + 200, with 5% tax.
const TWO: Want = { mine: 798, owes: { Rahul: 483 } };
const CASES: { say: string; bill?: Bill; was?: Split; talk?: Turn[]; want: Want }[] = [
  { say: "The paneer was mine, the biryani Rahul's, and we shared the rest", want: TWO },
  { say: "पनीर माझं, बिर्याणी राहुलची, बाकी आम्ही दोघांनी share केलं", want: TWO },
  { say: "पनीर मेरा था, बिरयानी राहुल की, बाकी हमने आधा-आधा किया", want: TWO },
  { say: "પનીર મારું, બિરયાની રાહુલની, બાકી અમે બંનેએ share કર્યું", want: TWO },
  { say: "পনির আমার, বিরিয়ানি রাহুলের, বাকিটা আমরা দুজনে share করেছি", want: TWO },
  { say: "ಪನೀರ್ ನಂದು, ಬಿರಿಯಾನಿ ರಾಹುಲ್‌ದು, ಉಳಿದದ್ದು ನಾವಿಬ್ಬರೂ share ಮಾಡಿದ್ವಿ", want: TWO },
  { say: "പനീർ എന്റേത്, ബിരിയാണി രാഹുലിന്റേത്, ബാക്കി ഞങ്ങൾ രണ്ടുപേരും share ചെയ്തു", want: TWO },
  { say: "ପନିର ମୋର, ବିରିଆନି ରାହୁଲର, ବାକି ଆମେ ଦୁହେଁ share କଲୁ", want: TWO },
  { say: "ਪਨੀਰ ਮੇਰਾ, ਬਿਰਿਆਨੀ ਰਾਹੁਲ ਦੀ, ਬਾਕੀ ਅਸੀਂ ਦੋਵਾਂ ਨੇ share ਕੀਤਾ", want: TWO },
  { say: "பனீர் என்னோடது, பிரியாணி ராகுலோடது, மீதி நாங்க ரெண்டு பேரும் share பண்ணோம்", want: TWO },
  { say: "పనీర్ నాది, బిర్యానీ రాహుల్‌ది, మిగతాది మేమిద్దరం share చేసుకున్నాం", want: TWO },
  // Shared equally
  { say: "Split it equally between me, Rahul and Priya", want: { mine: 427, owes: { Rahul: 427, Priya: 427 } } },
  { say: "Rahul and I split it", want: { mine: 640.5, owes: { Rahul: 640.5 } } },
  { say: "आधे राहुल के", want: { mine: 640.5, owes: { Rahul: 640.5 } } },
  { say: "सगळं आम्ही तिघांनी वाटून घेतलं, मी, राहुल आणि प्रिया", want: { mine: 427, owes: { Rahul: 427, Priya: 427 } } },
  { say: "We were four", want: { mine: 320.25, owes: { Friends: 960.75 } } },
  { say: "We were four, me, Rahul and two others", want: { mine: 320.25, owes: { Rahul: 320.25, Friends: 640.5 } } },
  // One person
  { say: "It was all mine", want: { mine: 1281, owes: {} } },
  { say: "सगळं माझंच होतं", want: { mine: 1281, owes: {} } },
  { say: "This was all for Amit, I only paid", want: { mine: 0, owes: { Amit: 1281 } } },
  // Pieces and kinds
  { say: "One roti was mine and three were Rahul's, everything else was mine", want: { mine: 1155, owes: { Rahul: 126 } } },
  { say: "एक रोटी मेरी, तीन राहुल की, बाकी सब मेरा", want: { mine: 1155, owes: { Rahul: 126 } } },
  { say: "Priya had the sweet, the rest is mine", want: { mine: 1187, owes: { Priya: 94 } } },
  { bill: cafe, say: "The drinks and the dessert were Priya's, the chicken was Amit's and mine, everything else we all shared", want: { mine: 876, owes: { Priya: 1050, Amit: 874 } } },
  { bill: cafe, say: "Priya is vegetarian, so she shared everything except the biryani with me and Rahul. The biryani was just me and Rahul", want: { mine: 1089, owes: { Rahul: 1087, Priya: 624 } } },
  { bill: cafe, say: "Rahul had both the biryanis and one lime soda. The other two sodas were mine and Priya's. The rest three of us shared", want: { mine: 626, owes: { Rahul: 1550, Priya: 624 } } },
  // Someone else paid
  { say: "Priya paid. The biryani was mine, the rest hers", want: { mine: 273, owes: { Priya: -273 } } },
  { say: "राहुलने पैसे दिले, आम्ही दोघांनी अर्धे अर्धे", want: { mine: 640.5, owes: { Rahul: -640.5 } } },
  { say: "Rahul paid, split equally between me, Rahul and Priya", want: { mine: 427, owes: { Rahul: -427 } } },
  // Rupees
  { say: "Rahul's part is 300, the rest is mine", want: { mine: 981, owes: { Rahul: 300 } } },
  { say: "राहुल 500 देगा, बाकी मेरा", want: { mine: 781, owes: { Rahul: 500 } } },
  // Not everything is said yet
  { say: "The paneer was mine", want: { open: /Biryani.*Roti.*Puranpoli.*Taak/ } },
  { say: "I had one roti", want: { open: /other 3 Butter Roti/ } },
  { say: "पनीर राहुलचं आणि बिर्याणी माझी", want: { open: /^Who had Butter Roti, Puranpoli,? and Masala Taak\?$/ } },
  { say: "the rest was Priya's", was: had(hotel, { 1: ["me"], 2: ["Rahul"] }), want: { mine: 588, owes: { Rahul: 273, Priya: 420 } } },
  { say: "we shared those", was: had(hotel, { 1: ["me"], 2: ["Rahul"] }), want: TWO },
  { say: "बाकी आम्ही दोघांनी", was: had(hotel, { 1: ["me"], 2: ["Rahul"] }), want: TWO },
  { say: "Rahul had those", was: had(hotel, { 1: ["me"], 2: ["me"], 3: ["me"] }), want: { mine: 1029, owes: { Rahul: 252 } } },
  // "We" without a name. It has to ask, never guess
  { say: "The paneer was mine, we shared the rest", want: { open: /Who shared/ } },
  { say: "पनीर माझं, बाकी आम्ही share केलं", want: { open: /Who shared/ } },
  { say: "हमने आधा-आधा किया", want: { open: /Who shared/ } },
  { say: "Rahul", was: had(hotel, { 1: ["me"], 2: ["Rahul"], 3: ["me", SOMEONE], 4: ["me", SOMEONE], 5: ["me", SOMEONE] }), want: TWO },
  { say: "Priya", was: had(hotel, { 1: ["me"], 2: ["me"], 3: ["me"], 5: ["me"] }), want: { mine: 1187, owes: { Priya: 94 } } },
  { say: "मीच", was: had(hotel, { 1: ["Rahul"], 2: ["me"], 3: ["me"], 5: ["me"] }), want: { mine: 693, owes: { Rahul: 588 } } },
  { say: "राहुल और मैं", was: had(hotel, { 1: ["me", SOMEONE], 2: ["me", SOMEONE], 3: ["me", SOMEONE], 4: ["me", SOMEONE], 5: ["me", SOMEONE] }), want: { mine: 640.5, owes: { Rahul: 640.5 } } },
  { say: "with Rahul and Priya", was: had(hotel, { 1: ["me", SOMEONE], 2: ["me", SOMEONE], 3: ["me", SOMEONE], 4: ["me", SOMEONE], 5: ["me", SOMEONE] }), want: { mine: 427, owes: { Rahul: 427, Priya: 427 } } },
  // Corrections, once everything is said
  { say: "No, the biryani was mine too", was: had(hotel, { 1: ["me"], 2: ["Rahul"], 3: ["me", "Rahul"], 4: ["me", "Rahul"], 5: ["me", "Rahul"] }), want: { mine: 1071, owes: { Rahul: 210 } } },
  { say: "नाही, पुरणपोळी फक्त राहुलची होती", was: had(hotel, { 1: ["me"], 2: ["Rahul"], 3: ["me", "Rahul"], 4: ["me", "Rahul"], 5: ["me", "Rahul"] }), want: { mine: 751, owes: { Rahul: 530 } } },
  { say: "I had some of the biryani too", was: had(hotel, { 1: ["me"], 2: ["Rahul"], 3: ["me"], 4: ["me"], 5: ["me"] }), want: { mine: 1145, owes: { Rahul: 136 } } },
  { say: "बिर्याणी मी पण खाल्ली", was: had(hotel, { 1: ["me"], 2: ["Rahul"], 3: ["me"], 4: ["me"], 5: ["me"] }), want: { mine: 1145, owes: { Rahul: 136 } } },
  { say: "Priya had some of the biryani too", was: had(hotel, { 1: ["me"], 2: ["Rahul"], 3: ["me"], 4: ["me"], 5: ["me"] }), want: { mine: 1009, owes: { Rahul: 136, Priya: 136 } } },
  { say: "Actually just split it all equally between the two of us", was: had(hotel, { 1: ["me"], 2: ["Rahul"], 3: ["me"], 4: ["me"], 5: ["me"] }), want: { mine: 640.5, owes: { Rahul: 640.5 } } },
  { say: "Actually Rahul paid it", was: had(hotel, { 1: ["me"], 2: ["Rahul"], 3: ["me", "Rahul"], 4: ["me", "Rahul"], 5: ["me", "Rahul"] }), want: { mine: 798, owes: { Rahul: -798 } } },
  { say: "Rahul didn't come, it was Amit", was: had(hotel, { 1: ["me"], 2: ["Rahul"], 3: ["me", "Rahul"], 4: ["me", "Rahul"], 5: ["me", "Rahul"] }), want: { mine: 798, owes: { Amit: 483 } } },
  { say: "राहुल नव्हता, अमित होता", was: had(hotel, { 1: ["me"], 2: ["Rahul"], 3: ["me", "Rahul"], 4: ["me", "Rahul"], 5: ["me", "Rahul"] }), want: { mine: 798, owes: { Amit: 483 } } },
  { say: "No, 1000", was: had(hotel, { 1: ["me", "Rahul"], 2: ["me", "Rahul"], 3: ["me", "Rahul"], 4: ["me", "Rahul"], 5: ["me", "Rahul"] }, { fixed: [{ name: "Rahul", amount: 900 }] }), talk: [{ said: "Rahul's part is 900", reply: "Written in the book: Mudra Bhojanalay ₹1,281. Rahul owes you ₹900" }], want: { mine: 281, owes: { Rahul: 1000 } } },
  { bill: cafe, say: "Two naans were Rahul's", was: had(cafe, { 1: ["me"], 2: ["me"], 3: ["me"], 4: ["me"], 5: ["me"], 6: ["me"] }), want: { mine: 2657, owes: { Rahul: 143 } } },
  // How many there were
  { bill: cafe, say: "no, three", was: had(cafe, { 1: ["me", "Friends", "Friends", "Friends"], 2: ["me", "Friends", "Friends", "Friends"], 3: ["me", "Friends", "Friends", "Friends"], 4: ["me", "Friends", "Friends", "Friends"], 5: ["me", "Friends", "Friends", "Friends"], 6: ["me", "Friends", "Friends", "Friends"] }), talk: [{ said: "We were four", reply: "Written in the book: The Blue Door Kitchen ₹2,800. Friends owe you ₹2,100" }], want: { mine: 933.34, owes: { Friends: 1866.66 } } },
  { bill: cafe, say: "नाही, पाच जण होतो", was: had(cafe, { 1: ["me", "Friends", "Friends", "Friends"], 2: ["me", "Friends", "Friends", "Friends"], 3: ["me", "Friends", "Friends", "Friends"], 4: ["me", "Friends", "Friends", "Friends"], 5: ["me", "Friends", "Friends", "Friends"], 6: ["me", "Friends", "Friends", "Friends"] }), want: { mine: 560, owes: { Friends: 2240 } } },
  { bill: cafe, say: "Make it 3 people", was: had(cafe, { 1: ["me", "Rahul"], 2: ["me", "Rahul"], 3: ["me", "Rahul"], 4: ["me", "Rahul"], 5: ["me", "Rahul"], 6: ["me", "Rahul"] }), want: { mine: 933.34, owes: { Rahul: 933.33, Friends: 933.33 } } },
  { bill: cafe, say: "There were 3 of us but Priya only had the dal, so Rahul and I share the rest", want: { mine: 1211, owes: { Rahul: 1209, Priya: 380 } } },
  { bill: cafe, say: "The biryani was Rahul's and mine, the rest was Priya's. We were three", want: { mine: 464, owes: { Rahul: 462, Priya: 1874 } } },
  { bill: cafe, say: "The soda was shared by the two of us", want: { open: /^Who had Dal Makhani, Butter Naan, Paneer Lababdar,? and 2 more\?$/ } },
  { bill: cafe, say: "सोडा आम्ही दोघांनी घेतला", want: { open: /^Who had Dal Makhani, Butter Naan, Paneer Lababdar,? and 2 more\?$/ } },
  { bill: cafe, say: "I had two naans and the rest is Rahul's", want: { mine: 144, owes: { Rahul: 2656 } } },
  { bill: cafe, say: "மூணு பேரு சமமா பிரிச்சோம்", want: { mine: 933.34, owes: { Friends: 1866.66 } } },
  // Family
  { bill: cafe, say: "Me and my wife shared the paneer and the naan, my brother had the biryani, and the rest was mine", want: { mine: 1448, owes: { Wife: 427, Brother: 925 } } },
  { bill: cafe, say: "माझ्या बायकोने बिर्याणी घेतली, बाकी माझं", want: { mine: 1875, owes: { Wife: 925 } } },
  // Paying for it
  { bill: cafe, say: "Rahul will give me 1000, the rest is mine", want: { mine: 1800, owes: { Rahul: 1000 } } },
  { bill: petrol, say: "Rahul owes me half", want: { mine: 250, owes: { Rahul: 250 } } },
  { bill: cafe, say: "राहुल मुझे 1000 देगा, प्रिया 340, बाकी मेरा", want: { mine: 1460, owes: { Rahul: 1000, Priya: 340 } } },
  { bill: cafe, say: "Rahul paid 1000 and I paid 1800, split it equally", want: { ask: /two people/ } },
  { bill: cafe, say: "राहुल ने 800 दिए और बाकी मैंने दिए, आधा-आधा", want: { ask: /two people/ } },
  { bill: cafe, say: "I paid 2000 by card and 800 in cash, split with Rahul", want: { mine: 1400, owes: { Rahul: 1400 } } },
  { bill: cafe, say: "We went at 10 pm with Rahul, split it equally", want: { mine: 1400, owes: { Rahul: 1400 } } },
  { bill: cafe, say: "Amit pays it", was: had(cafe, { 1: ["me", "Rahul"], 2: ["me", "Rahul"], 3: ["me", "Rahul"], 4: ["me", "Rahul"], 5: ["me", "Rahul"], 6: ["me", "Rahul"] }, { fixed: [{ name: "Rahul", amount: 1000 }, { name: "me", amount: 1000 }] }), want: { mine: 1000, owes: { Rahul: 1000, Amit: 800 } } },
  { bill: cafe, say: "Priya will pay", was: had(cafe, { 1: ["me", "Rahul"], 2: ["me", "Rahul"], 3: ["me", "Rahul"], 4: ["me", "Rahul"], 5: ["me", "Rahul"], 6: ["me", "Rahul"] }, { fixed: [{ name: "Rahul", amount: 1000 }, { name: "me", amount: 1000 }] }), want: { mine: 1000, owes: { Rahul: 1000, Priya: 800 } } },
  { say: "Rahul paid", want: { open: /Who had what/ } },
  { say: "Rahul paid the bill", was: had(hotel, { 1: ["me", "Rahul"], 2: ["me", "Rahul"], 3: ["me", "Rahul"], 4: ["me", "Rahul"], 5: ["me", "Rahul"] }), want: { mine: 640.5, owes: { Rahul: -640.5 } } },
  { say: "राहुल ने बिल दिया था", was: had(hotel, { 1: ["me", "Rahul"], 2: ["me", "Rahul"], 3: ["me", "Rahul"], 4: ["me", "Rahul"], 5: ["me", "Rahul"] }), want: { mine: 640.5, owes: { Rahul: -640.5 } } },
  { say: "Rahul gave me his 640", was: had(hotel, { 1: ["me", "Rahul"], 2: ["me", "Rahul"], 3: ["me", "Rahul"], 4: ["me", "Rahul"], 5: ["me", "Rahul"] }), want: { other: true } },
  { say: "Rahul paid his part", was: had(hotel, { 1: ["me"], 2: ["Rahul"], 3: ["me", "Rahul"], 4: ["me", "Rahul"], 5: ["me", "Rahul"] }), want: { other: true } },
  { say: "How much was the biryani?", want: { other: true } },
  { bill: cafe, say: "How much is my part if we split it in 3?", want: { other: true } },
  // Percentages and comparisons
  { bill: cafe, say: "Rahul had 60% and I had 40%", want: { mine: 1120, owes: { Rahul: 1680 } } },
  { bill: cafe, say: "Rahul had 70 percent", want: { mine: 840, owes: { Rahul: 1960 } } },
  { bill: cafe, say: "मेरा 30% और राहुल का 70%", want: { mine: 840, owes: { Rahul: 1960 } } },
  { bill: cafe, say: "Two thirds is Rahul's", want: { mine: 933, owes: { Rahul: 1867 } } },
  { bill: cafe, say: "Rahul had twice as much as me", want: { mine: 933, owes: { Rahul: 1867 } } },
  { bill: cafe, say: "பில்லில் 25% என்னோடது, மீதி பிரியாவோடது", want: { mine: 700, owes: { Priya: 2100 } } },
  { bill: cafe, say: "Rahul pays 1000 and I pay 1000", want: { open: /other ₹800/ } },
  { bill: cafe, say: "Rahul", was: had(cafe, { 1: ["me", "Rahul"], 2: ["me", "Rahul"], 3: ["me", "Rahul"], 4: ["me", "Rahul"], 5: ["me", "Rahul"], 6: ["me", "Rahul"] }, { fixed: [{ name: "Rahul", amount: 1000 }, { name: "me", amount: 1000 }] }), want: { mine: 1000, owes: { Rahul: 1800 } } },
  // Nobody it wasn't told of
  { bill: cafe, say: "I had the biryani, my friends had the rest", want: { mine: 926, owes: { Friends: 1874 } } },
  { say: "I had the biryani, my friends had the rest", want: { mine: 273, owes: { Friends: 1008 } } },
  { say: "बिर्याणी माझी, बाकी मित्रांनी खाल्लं", want: { mine: 273, owes: { Friends: 1008 } } },
  { say: "I treated everyone", want: { mine: 1281, owes: {} } },
  { bill: cafe, say: "I treated everyone", want: { mine: 2800, owes: {} } },
  { say: "मेरी तरफ से treat थी", want: { mine: 1281, owes: {} } },
  { say: "माझ्याकडून पार्टी होती", want: { mine: 1281, owes: {} } },
  { say: "My friends and I split it", want: { open: /how many/ } },
  // The bill itself is wrong
  { bill: cafe, say: "The total is wrong, it was 2700", want: { open: /Who had what/, bill: { total: 2700 } } },
  { say: "The total is 1300, not 1281", was: had(hotel, { 1: ["me"], 2: ["Rahul"], 3: ["me", "Rahul"], 4: ["me", "Rahul"], 5: ["me", "Rahul"] }), want: { mine: 810, owes: { Rahul: 490 }, bill: { total: 1300 } } },
  { say: "टोटल 1300 है, 1281 नहीं", was: had(hotel, { 1: ["me"], 2: ["me"], 3: ["me"], 4: ["me"], 5: ["me"] }), want: { mine: 1300, owes: {}, bill: { total: 1300 } } },
  { say: "The date is wrong, it was today", was: had(hotel, { 1: ["me"], 2: ["me"], 3: ["me"], 4: ["me"], 5: ["me"] }), want: { mine: 1281, owes: {}, bill: { day: "2026-12-26" } } },
  { say: "तारीख चुकली आहे, हे परवाचं आहे", was: had(hotel, { 1: ["me"], 2: ["me"], 3: ["me"], 4: ["me"], 5: ["me"] }), want: { mine: 1281, owes: {}, bill: { day: "2026-12-24" } } },
  { bill: cafe, say: "There was a 100 discount, so the total was 2700", want: { open: /Who had what/, bill: { total: 2700 } } },
  { bill: cafe, say: "100 का discount मिला था, total 2700 था", want: { open: /Who had what/, bill: { total: 2700 } } },
  { bill: cafe, say: "₹100 टिप दिली, एकूण 2900", want: { open: /Who had what/, bill: { total: 2900 } } },
  { bill: cafe, say: "The total was 3000", was: had(cafe, { 1: ["me", "Rahul"], 2: ["me", "Rahul"], 3: ["me", "Rahul"], 4: ["me", "Rahul"], 5: ["me", "Rahul"], 6: ["me", "Rahul"] }, { fixed: [{ name: "Rahul", amount: 1680, part: 0.6 }] }), want: { mine: 1200, owes: { Rahul: 1800 }, bill: { total: 3000 } } },
  { bill: cafe, say: "We had one more lime soda, 120", want: { open: /Who had what/, bill: { lines: [...cafe.lines, { name: "Fresh Lime Soda", count: 1, amount: 120 }] } } },
  { bill: cafe, say: "नाही, सोडा पण माझा होता", was: had(cafe, { 1: ["me"], 2: ["me"], 3: ["me"], 4: ["me"], 5: ["Rahul"], 6: ["me"] }), want: { mine: 2800, owes: {} } },
  { bill: cafe, say: "না, ড্রিঙ্কস আমার ছিল", was: had(cafe, { 1: ["me"], 2: ["me"], 3: ["me"], 4: ["me"], 5: ["Rahul"], 6: ["me"] }), want: { mine: 2800, owes: {} } },
  { bill: cafe, say: "नान राहुलचे, बाकी सगळं माझं", want: { mine: 2371, owes: { Rahul: 429 } } },
  { bill: cafe, say: "பிரியாணி ராகுலோடது, சோடா என்னோடது", want: { open: /^Who had Dal Makhani, Butter Naan, Paneer Lababdar,? and Gulab Jamun\?$/ } },
  { bill: cafe, say: "नाही, सोडा प्रियाचा होता", was: had(cafe, { 1: ["me"], 2: ["me"], 3: ["me"], 4: ["me"], 5: ["me"], 6: ["me"] }), want: { mine: 2404, owes: { Priya: 396 } } },
  { bill: cafe, say: "The total was 1300, the biryani was Rahul's and the rest we shared, and Rahul paid", want: { mine: 435, owes: { Rahul: -435 }, bill: { total: 1300 } } },
  { bill: cafe, say: "There were only 5 naans", want: { open: /Who had what/, bill: { lines: cafe.lines.map((l) => (l.name === "Butter Naan" ? { ...l, count: 5 } : l)) } } },
  { bill: cafe, say: "The lime soda was 300, not 360", want: { open: /Who had what/, bill: { lines: cafe.lines.map((l) => (l.name === "Fresh Lime Soda" ? { ...l, amount: 300 } : l)) } } },
  { say: "We didn't have the puranpoli, take it off", was: had(hotel, { 1: ["me"] }), want: { open: /^Who had Veg Biryani, Butter Roti,? and Masala Taak\?$/ } },
  { bill: cafe, say: "Put it under entertainment", was: had(cafe, { 1: ["me"], 2: ["me"], 3: ["me"], 4: ["me"], 5: ["me"], 6: ["me"] }), want: { mine: 2800, owes: {}, bill: { category: "entertainment" } } },
  { say: "Call it Team dinner", was: had(hotel, { 1: ["me"], 2: ["Rahul"], 3: ["me", "Rahul"], 4: ["me", "Rahul"], 5: ["me", "Rahul"] }), want: { mine: 798, owes: { Rahul: 483 }, bill: { shop: "Team dinner" } } },
  { say: "इसका नाम birthday dinner रख दो", was: had(hotel, { 1: ["me"], 2: ["me"], 3: ["me"], 4: ["me"], 5: ["me"] }), want: { mine: 1281, owes: {} } },
  // A bill without lines
  { bill: petrol, say: "Mine", want: { mine: 500, owes: {} } },
  { bill: petrol, say: "Half is Amit's", want: { mine: 250, owes: { Amit: 250 } } },
  { bill: petrol, say: "अमितचे 200", want: { mine: 300, owes: { Amit: 200 } } },
  // Something else
  { say: "Auto 80", want: { other: true } },
  { say: "Who owes me money?", want: { other: true } },
  { say: "Should I buy shoes for 3,000?", want: { other: true } },
  { say: "आज चहा 20", want: { other: true } },
  { say: "How much did I spend on food this month?", was: had(hotel, { 1: ["me"] }), want: { other: true } },
  { say: "Rahul paid me back 500", want: { other: true } },
  { say: "Lunch was 900, half is Rahul's", was: had(hotel, { 1: ["me"], 2: ["me"], 3: ["me"], 4: ["me"], 5: ["me"] }), want: { other: true } },
  { say: "कल dinner के 1200 दिए, आधे राहुल के", was: had(hotel, { 1: ["me"], 2: ["me"], 3: ["me"], 4: ["me"], 5: ["me"] }), want: { other: true } },
  { bill: cafe, say: "কাল dinner-এ 1200 দিয়েছি, অর্ধেক রাহুলের", was: had(cafe, { 1: ["me"], 2: ["Rahul"], 3: ["me"], 4: ["Rahul"], 5: ["me"], 6: ["Rahul"] }), want: { other: true } },
  { bill: cafe, say: "काल dinner चे 1200 दिले, अर्धे राहुलचे", was: had(cafe, { 1: ["me"], 2: ["Rahul"], 3: ["me"], 4: ["Rahul"], 5: ["me"], 6: ["Rahul"] }), want: { other: true } },
  { bill: cafe, say: "I paid 1,200 for dinner yesterday, half is Rahul's", was: had(cafe, { 1: ["me"], 2: ["Rahul"], 3: ["me"], 4: ["Rahul"], 5: ["me"], 6: ["Rahul"] }), want: { other: true } },
  { bill: petrol, say: "I paid 90 for chai", was: had(petrol, { 1: ["me"] }), want: { other: true } },
  { bill: tea, say: "I paid 90 for chai", was: had(tea, { 1: ["me"], 2: ["me"] }), want: { other: true } },
  { bill: tea, say: "चाय के नब्बे रुपये दिए", was: had(tea, { 1: ["me"], 2: ["me"] }), want: { other: true } },
  { say: "शेवटची नोंद काढून टाक", was: had(hotel, { 1: ["me"], 2: ["me"], 3: ["me"], 4: ["me"], 5: ["me"] }), want: { other: true } },
  { say: "Delete the last one", was: had(hotel, { 1: ["me"], 2: ["me"], 3: ["me"], 4: ["me"], 5: ["me"] }), want: { other: true } },
];

function check(read: Read | null, want: Want): string | null {
  if (want.other) return read && "took it for the bill";
  if (!read) return "didn't take it for the bill";
  if (want.ask || read.ask) return want.ask?.test(read.ask ?? "") ? null : `said ${read.ask}`;
  const { bill, split } = read;
  for (const [field, value] of Object.entries(want.bill ?? {})) {
    const now = JSON.stringify(bill[field as keyof Bill]);
    if (now !== JSON.stringify(value)) return `the bill's ${field} is ${now}`;
  }
  const open = stillOpen(bill, split);
  if (want.open) return want.open.test(open ?? "") ? null : `asked ${open}`;
  if (open) return `asked ${open}`;
  const entry = entryFor(bill, split);
  if (!entry) return "no entry";
  const x = effect({ ...entry, days_ago: 0 });
  const got = JSON.stringify([x.spend / 100, x.debts.map((d) => [d.name, d.paise / 100]).sort()]);
  return got === JSON.stringify([want.mine, Object.entries(want.owes ?? {}).sort()]) ? null : got;
}

if (!only) {
  const photo = new Blob([await readFile(new URL("../../web/public/bill.jpg", import.meta.url))], { type: "image/jpeg" });
  const plain = ({ lines, total }: Bill) => JSON.stringify([total, lines.map((l) => [l.count, l.amount])]);
  const read = await Promise.all([readBill(key, photo, TODAY), look(key, photo).then((raw) => fromPhoto(raw, TODAY))]);
  for (const [i, bill] of read.entries()) console.log(`${i ? "backup" : "main"} reader ${typeof bill === "object" && plain(bill) === plain(hotel) && bill.day === hotel.day ? "right" : "WRONG"}: ${JSON.stringify(bill)}`);
}
/** The way a sentence goes on the server: first what it is about, then who had what. */
async function hear({ say, bill = hotel, was = nobody(bill), talk = [] }: (typeof CASES)[number]): Promise<Read | null> {
  const known = { bill, split: was, id: stillOpen(bill, was) ? null : "b1" };
  const about = await sort(key!, say, [known], true, [], TODAY, talk);
  if (!about.bills.length) return null;
  if (about.others) throw new Error(`cut off: ${about.others}`);
  return whoHad(key!, about.bills[0]!.words, bill, was, PEOPLE, TODAY, talk);
}

const cases = CASES.filter((c) => c.say.toLowerCase().includes(only));
const begun = performance.now();
let done = 0;
let right = 0;
const waiting = [...cases];
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let c = waiting.shift(); c; c = waiting.shift()) {
    let read: Read | null = null;
    const bad = await hear(c)
      .then((r) => check(read = r, c.want), (e: unknown) => String(e).slice(0, 200));
    done++;
    if (!bad) right++;
    const s = (performance.now() - begun) / 1000;
    console.log(`${done}/${cases.length} ${s.toFixed(0)}s eta ${((s / done) * (cases.length - done)).toFixed(0)}s ${bad ? `WRONG (${bad}, wanted ${JSON.stringify(c.want)})` : "right"}\n    ${c.say}` +
      (bad ? `\n    ${JSON.stringify(read)}` : ""));
  }
}));
console.log(`${right} of ${done} right`);

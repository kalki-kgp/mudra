// Says the page's example sentences and follow-ups in every language, listens to them, and checks what comes back.
// SARVAM_API_KEY=… node evals/languages.ts [mr-IN hi-IN …]
import { numbers, type Language } from "../src/assistant.ts";
import { addDays, canBuy } from "../src/ledger.ts";
import { listen, say } from "../src/listen.ts";
import { nobody } from "../src/split.ts";
import { exampleBook, line, today } from "../../web/src/book.ts";
import { SAMPLES } from "../../web/src/samples.ts";
import { hotel } from "./paper.ts";
import "./patient.ts";

const key = process.env.SARVAM_API_KEY ?? "";
const asked = process.argv.slice(2) as Language[];
const languages = asked.length ? asked : (Object.keys(SAMPLES) as Language[]);
const day = today();
const { entries, settings } = exampleBook(day);
const begun = performance.now();
let done = 0;
let right = 0;

/** The book after the first example sentence, for "no, it was 800". */
const dinner = line({
  day: addDays(day, -1), kind: "split", amount: 1200, title: "Dinner", category: "food",
  people: [{ name: "Rahul", share: null }], heads: null, my_share: null,
});

/** Too dear for the example book: it takes one month with the goal paused, and a later one with the goal kept. */
const PHONE = 30_000;
const later = canBuy(entries, settings, day, PHONE);

async function check(language: Language, i: number): Promise<void> {
  const { says, next } = SAMPLES[language];
  const text = [...says, next.fix, next.when, next.when, next.bill][i]!;
  const book = i === 3 ? [...entries, dinner] : entries;
  const talk = i === 3 ? [{ said: says[0], reply: "Written in the book: Dinner ₹1,200, Rahul owes you ₹600" }]
    : i === 4 ? [{ said: says[1], reply: "You can pay for it, but you'll miss your savings goal." }]
    : i === 5 ? [{ said: `Can I buy a phone for ${PHONE}?`, reply: "No, money would run out before the month ends." }] : [];
  let wrong = "";
  let heard = "";
  let got = "";
  try {
    const audio = new File([await say(key, { text, language })], "speech.mp3", { type: "audio/mpeg" });
    const r = await listen(key, { audio, text: "", today: day, entries: book, settings, talk, paper: i === 6 ? { bill: hotel, split: nobody(hotel), id: null } : null });
    heard = r.heard;
    if (i === 0) {
      const e = r.type === "done" ? r.added[0] : undefined;
      got = e ? `${e.kind} ${e.amount} ${e.day} ${JSON.stringify(e.effect.debts)}` : r.type;
      const rahul = e?.effect.debts.find((d) => d.name === "Rahul");
      if (e?.amount !== 1200 || e.day !== addDays(day, -1) || rahul?.paise !== 60_000) wrong = "not 1,200 yesterday with 600 from Rahul";
    } else if (i === 3) {
      const e = r.type === "done" ? r.changed[0] : undefined;
      got = e ? `${e.title} ${e.amount} ${JSON.stringify(e.effect.debts)}` : r.type;
      if (e?.id !== dinner.id || e.amount !== 800 || e.effect.debts[0]?.paise !== 40_000) wrong = "not dinner for 800 with 400 from Rahul";
    } else if (i === 6) {
      const e = r.type === "bill" ? r.done?.added[0] : undefined;
      got = e ? `${e.title} ${e.amount} ${JSON.stringify(e.effect.debts)}` : `${r.type} ${r.type === "bill" ? r.question : ""}`;
      if (e?.effect.debts[0]?.name !== "Rahul" || e.effect.debts[0].paise !== 48_300) wrong = "not 483 from Rahul";
    } else if (r.type !== "answer") {
      wrong = `not an answer but ${r.type}`;
    } else {
      got = r.text;
      if (r.language !== language) wrong = `answered in ${r.language}`;
      else if ((i === 1 || i === 4) && r.verdict?.price !== 300_000) wrong = "did not work out a price of 3,000";
      else if (i === 5 && r.verdict?.price !== PHONE * 100) wrong = "did not work out the price of the phone";
      else if (i === 5 && numbers(r.text).filter((n) => n > 2000 && n < 2100).join() !== [later.sooner, later.from].map((m) => m?.slice(0, 4)).join())
        wrong = `not both ${later.sooner} and ${later.from}`;
      else if (i === 2 && !/2,?500/.test(r.text)) wrong = "did not say Amit's 2,500";
    }
  } catch (error) {
    wrong = String(error);
  }
  done++;
  if (!wrong) right++;
  const seconds = (performance.now() - begun) / 1000;
  const total = languages.length * 7;
  console.log(`${done}/${total} ${seconds.toFixed(0)}s eta ${((seconds / done) * (total - done)).toFixed(0)}s ` +
    `${wrong ? `WRONG (${wrong})` : "right"} ${language}\n    said  ${text}\n    heard ${heard}\n    got   ${got}`);
}

// Six at a time stays under Sarvam's rate limit.
const waiting = languages.flatMap((l) => [0, 1, 2, 3, 4, 5, 6].map((i) => () => check(l, i)));
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let next = waiting.shift(); next; next = waiting.shift()) await next();
}));
console.log(`${right} of ${done} right`);

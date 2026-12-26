// Says the page's example sentences in every language, listens to them, and checks what comes back.
// SARVAM_API_KEY=… node evals/languages.ts [mr-IN hi-IN …]
import type { Language } from "../src/assistant.ts";
import { addDays } from "../src/ledger.ts";
import { listen, say } from "../src/listen.ts";
import { exampleBook, today } from "../../web/src/book.ts";
import { SAMPLES } from "../../web/src/samples.ts";
import "./patient.ts";

const key = process.env.SARVAM_API_KEY ?? "";
const asked = process.argv.slice(2) as Language[];
const languages = asked.length ? asked : (Object.keys(SAMPLES) as Language[]);
const day = today();
const { entries, settings } = exampleBook(day);
const begun = performance.now();
let done = 0;
let right = 0;

async function check(language: Language, i: number): Promise<void> {
  const text = SAMPLES[language].says[i]!;
  let wrong = "";
  let heard = "";
  let got = "";
  try {
    const audio = new File([await say(key, { text, language })], "speech.mp3", { type: "audio/mpeg" });
    const r = await listen(key, { audio, text: "", today: day, entries, settings, talk: [] });
    heard = r.heard;
    if (i === 0) {
      const e = r.type === "logged" ? r.entries[0] : undefined;
      got = e ? `${e.kind} ${e.amount} ${e.day} ${JSON.stringify(e.effect.debts)}` : r.type;
      const rahul = e?.effect.debts.find((d) => d.name === "Rahul");
      if (e?.amount !== 1200 || e.day !== addDays(day, -1) || rahul?.paise !== 60_000) wrong = "not 1,200 yesterday with 600 from Rahul";
    } else if (r.type !== "answer") {
      wrong = `not an answer but ${r.type}`;
    } else {
      got = r.text;
      if (r.language !== language) wrong = `answered in ${r.language}`;
      else if (i === 1 && r.verdict?.price !== 300_000) wrong = "did not work out a price of 3,000";
      else if (i === 2 && !/2,?500/.test(r.text)) wrong = "did not say Amit's 2,500";
    }
  } catch (error) {
    wrong = String(error);
  }
  done++;
  if (!wrong) right++;
  const seconds = (performance.now() - begun) / 1000;
  const total = languages.length * 3;
  console.log(`${done}/${total} ${seconds.toFixed(0)}s eta ${((seconds / done) * (total - done)).toFixed(0)}s ` +
    `${wrong ? `WRONG (${wrong})` : "right"} ${language}\n    said  ${text}\n    heard ${heard}\n    got   ${got}`);
}

// Six at a time stays under Sarvam's rate limit.
const waiting = languages.flatMap((l) => [0, 1, 2].map((i) => () => check(l, i)));
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let next = waiting.shift(); next; next = waiting.shift()) await next();
}));
console.log(`${right} of ${done} right`);

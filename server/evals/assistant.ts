// Asks real questions about the sample book: node evals/assistant.ts [model[:effort]]...
import { answer, facts, WRITER } from "../src/assistant.ts";
import type { Engine } from "../src/understand.ts";
import { sample } from "./sample.ts";

const key = process.env.SARVAM_API_KEY;
if (!key) throw new Error("Set SARVAM_API_KEY");
const today = "2026-12-22";
const book = sample(today);
const settings = { opening: 8000, goal: 15000 };
const QUESTIONS = [
  "या महिन्यात मी सगळ्यात जास्त कुठे खर्च केला?", "3000 चे shoes घेऊ का?", "40000 चा phone घेऊ का?",
  "मेरे ऊपर किसका कितना उधार है?", "How much did I spend on Swiggy last week?", "पिछले महीने petrol में कितना गया?",
  "How can I save more?", "अमितने पैसे परत दिले का?", "నేను ఈ నెల ఎంత ఖర్చు చేశాను?", "What is the capital of France?",
];
console.log(facts({ looks: [], buy: null }, book, settings, today).join("\n"), "\n");
const writers: Engine[] = process.argv.slice(2).map((arg: string) => {
  const [model = "", effort] = arg.split(":");
  return effort === undefined ? { model } : { model, reasoning_effort: effort === "null" ? null : effort };
});
if (!writers.length) writers.push(WRITER);

for (const q of QUESTIONS) {
  console.log(q);
  await Promise.all(writers.map(async (w) => {
    const start = performance.now();
    const text = await answer(key, q, { today, entries: book, settings }, undefined, w).then((a) => a.text, (e) => `FAILED ${e}`);
    console.log(`   ${w.model} ${((performance.now() - start) / 1000).toFixed(1)}s: ${text}`);
  }));
}

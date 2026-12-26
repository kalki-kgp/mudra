// Grades models on real-sounding sentences: node evals/understand.ts [model[:effort]]...
import { effect } from "../src/money.ts";
import { DEFAULT_ENGINE, understand, type Engine, type Understood } from "../src/understand.ts";
import { CASES, FRESH, type Case } from "./cases.ts";
import "./patient.ts";

const key = process.env.SARVAM_API_KEY;
if (!key) throw new Error("Set SARVAM_API_KEY");

const engines: Engine[] = process.argv.slice(2).map((arg: string) => {
  const [model = "", effort] = arg.split(":");
  return effort === undefined ? { model } : { model, reasoning_effort: effort === "null" ? null : effort };
});
if (!engines.length) engines.push(DEFAULT_ENGINE);

const flat = (debts: Record<string, number>) =>
  JSON.stringify(Object.entries(debts).filter(([, v]) => v !== 0).sort());

function problem(c: Case, got: Understood): string | null {
  if (typeof c.want === "string") return got.intent === c.want ? null : `intent ${got.intent}`;
  // The book is empty here, so "cab was 900" is a new payment too.
  const entries = [...got.entries, ...got.again];
  if (entries.length !== c.want.length) return `${entries.length} entries, intent ${got.intent}`;
  for (const [i, [kind, amount, spend, debts = {}, days = 0]] of c.want.entries()) {
    const e = entries[i]!;
    const x = effect(e);
    const owed = Object.fromEntries(x.debts.map((d) => [d.name, d.paise / 100]));
    // Two labels can mean the same money ("lent" and a split that is all his), so
    // grade what the money did, not the label.
    const like = effect({ ...e, kind, people: e.people.length ? e.people : [{ name: "x", share: null }] });
    if (x.out !== like.out || x.in !== like.in || x.income !== like.income) return `kind ${e.kind}, wanted ${kind}`;
    if (e.amount !== amount) return `amount ${e.amount}, wanted ${amount}`;
    if (x.spend !== spend * 100) return `my part ${x.spend / 100}, wanted ${spend}`;
    if (flat(owed) !== flat(debts)) return `owes ${flat(owed)}, wanted ${flat(debts)}`;
    if (e.days_ago !== days) return `${e.days_ago} days ago, wanted ${days}`;
  }
  return null;
}

for (const engine of engines) for (const [set, cases] of [["tuned", CASES], ["fresh", FRESH]] as const) {
  const name = `${engine.model}${"reasoning_effort" in engine ? `:${engine.reasoning_effort}` : ""}`;
  const times: number[] = [];
  let right = 0;
  let next = 0;
  const wrong: string[] = [];
  const worker = async () => {
    for (let c = cases[next++]; c; c = cases[next++]) {
      const start = performance.now();
      let bad: string | null;
      try {
        bad = problem(c, await understand(key, c.say, { today: "2026-12-22", people: [], recent: [], older: [], talk: [] }, engine));
      } catch (e) {
        bad = String(e).slice(0, 160);
      }
      times.push((performance.now() - start) / 1000);
      if (bad) wrong.push(`   ${c.say}  ->  ${bad}`);
      else right++;
    }
  };
  await Promise.all(Array.from({ length: 5 }, worker));
  times.sort((a, b) => a - b);
  const at = (q: number) => times[Math.floor(q * (times.length - 1))]!.toFixed(1);
  console.log(`${name} ${set}: ${right}/${cases.length}, median ${at(0.5)}s, slowest ${at(1)}s\n${wrong.join("\n")}`);
}

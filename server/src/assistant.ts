import { addDays, balances, between, canBuy, isDay, knowsMoney, month, pocket, total, usualMonth, weekday, type Entry, type Settings, type Verdict } from "./ledger.ts";
import { CATEGORIES, toPaise, type Category } from "./money.ts";
import { chat, type Message } from "./sarvam.ts";
import { extras, ME, portions, stillOpen, type Eater, type Paper } from "./split.ts";
import type { Turn } from "./talk.ts";
import { DEFAULT_ENGINE, orBackup, type Engine } from "./understand.ts";

const LANGUAGES = {
  "mr-IN": { name: "Marathi", script: "Devanagari", letters: /\p{Script=Devanagari}/gu },
  "hi-IN": { name: "Hindi", script: "Devanagari", letters: /\p{Script=Devanagari}/gu },
  "en-IN": { name: "English", script: "Latin", letters: /\p{Script=Latin}/gu },
  "te-IN": { name: "Telugu", script: "Telugu", letters: /\p{Script=Telugu}/gu },
  "ta-IN": { name: "Tamil", script: "Tamil", letters: /\p{Script=Tamil}/gu },
  "kn-IN": { name: "Kannada", script: "Kannada", letters: /\p{Script=Kannada}/gu },
  "gu-IN": { name: "Gujarati", script: "Gujarati", letters: /\p{Script=Gujarati}/gu },
  "bn-IN": { name: "Bengali", script: "Bengali", letters: /\p{Script=Bengali}/gu },
  "ml-IN": { name: "Malayalam", script: "Malayalam", letters: /\p{Script=Malayalam}/gu },
  "pa-IN": { name: "Punjabi", script: "Gurmukhi", letters: /\p{Script=Gurmukhi}/gu },
  "od-IN": { name: "Odia", script: "Odia", letters: /\p{Script=Oriya}/gu },
} as const;
export type Language = keyof typeof LANGUAGES;
export const isLanguage = (v: unknown): v is Language => typeof v === "string" && v in LANGUAGES;

/** Of four graded in evals/, the only one right on every question. Others swapped who owes whom. */
export const WRITER: Engine = { model: "gemma4" };
/** Second in that grading. It has its own limit of calls a minute, so it can step in for a call that fails. */
const BACKUP_WRITER: Engine = { model: "sarvam-105b-conversations" };

interface Look {
  from: string;
  to: string;
  category: Category | null;
  person: string | null;
  words: string | null;
}
export interface Plan {
  language: Language;
  looks: Look[];
  buy: number | null;
  /** Something paid for every month, like an EMI or a subscription. */
  monthly: { amount: number; months: number | null } | null;
}

/** The book and what was said about it just now. */
export interface Known {
  today: string;
  entries: Entry[];
  settings: Settings;
  talk?: Turn[];
  /** The bill on their screen. */
  paper?: Paper | null;
}

const nullable = (schema: object) => ({ anyOf: [schema, { type: "null" }] });
const PLAN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["language", "looks", "buy", "monthly"],
  properties: {
    language: { type: "string", enum: Object.keys(LANGUAGES) },
    looks: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["from", "to", "category", "person", "words"],
        properties: {
          from: { type: "string" },
          to: { type: "string" },
          category: nullable({ type: "string", enum: CATEGORIES }),
          person: nullable({ type: "string" }),
          words: nullable({ type: "string" }),
        },
      },
    },
    buy: nullable({ type: "number" }),
    monthly: nullable({
      type: "object",
      additionalProperties: false,
      required: ["amount", "months"],
      properties: { amount: { type: "number" }, months: nullable({ type: "integer" }) },
    }),
  },
};

const before = (talk: Turn[]) =>
  (talk.length ? `\nJust before this:\n${talk.map((t) => `They: ${t.said}\nYou: ${t.reply}`).join("\n")}` : "");

export async function plan(key: string, question: string, { today, entries, talk = [] }: Known): Promise<Plan> {
  const people = [...new Set(entries.flatMap((e) => e.people.map((p) => p.name)))].slice(-100);
  const titles = [...new Set(entries.map((e) => e.title))].slice(-150);
  const reply = await orBackup((engine) => chat(key, {
    ...engine,
    max_tokens: 800,
    messages: [
      {
        role: "system",
        content: `You choose what to look up in a personal money book. Today is ${weekday(today)} ${today}.
This month so far, the same days of last month, money in hand and who owes whom are always looked up, so leave those out.
- language: the language the question is spoken in, even if written in Latin letters or mixed with English. If every word is English, it is en-IN.
- looks: extra searches, only if the question needs them: another period, one category, one person or one kind of thing. from and to are YYYY-MM-DD, both included. words is one English title from the list below. Unused filters are null.
- buy: the price in rupees if they are asking whether or when to buy or afford something, else null. A bare "so when?" or "when can I get it?", in any language, means the thing just talked about, so its price. Always a price they said, never one you worked out.
- monthly: if they are asking about paying every month, like an EMI, a loan or a subscription: rupees each month and for how many months, null if not said. Then buy is null.
People: ${people.join(", ") || "none"}
Titles: ${titles.join(", ") || "none"}${before(talk)}`,
      },
      { role: "user", content: question },
    ],
    response_format: { type: "json_schema", json_schema: { name: "plan", strict: true, schema: PLAN_SCHEMA } },
  }));
  const raw = JSON.parse(reply.content ?? "null") as Partial<Plan> | null;
  return {
    language: isLanguage(raw?.language) ? raw.language : "en-IN",
    looks: (Array.isArray(raw?.looks) ? raw.looks : [])
      .filter((l) => isDay(l?.from) && isDay(l?.to)).slice(0, 4),
    buy: typeof raw?.buy === "number" && raw.buy > 0 ? raw.buy : null,
    monthly: raw?.monthly && raw.monthly.amount > 0
      ? { amount: raw.monthly.amount, months: raw.monthly.months && raw.monthly.months > 0 ? raw.monthly.months : null } : null,
  };
}

const rs = (paise: number) => `₹${Math.round(Math.abs(paise) / 100).toLocaleString("en-IN")}`;

function byCategory(categories: Partial<Record<Category, number>>): string {
  const rows = Object.entries(categories).sort(([, a], [, b]) => b - a);
  return rows.map(([name, paise]) => `${name} ${rs(paise)}`).join(", ") || "nothing";
}

/** Everything the answer may use, worked out by code. */
export function facts(p: Pick<Plan, "looks" | "buy"> & Partial<Plan>, entries: Entry[], settings: Settings, today: string): string[] {
  const m = month(entries, today);
  const lines = [
    knowsMoney(entries, settings) ? `In hand now: ${rs(pocket(entries, settings))}`
      : "In hand now: not known. They still have to set the money they have now in Settings",
    `This month so far: earned ${rs(m.now.income)}, spent ${rs(m.now.spend)} (${byCategory(m.now.categories)})`,
    m.before.count
      ? `Same days last month: spent ${rs(m.before.spend)} (${byCategory(m.before.categories)})`
      : "Last month: nothing recorded",
    `Days left this month: ${m.daysLeft}. Everyday spending: ${rs(m.dailyPace)} a day`,
  ];
  for (const [name, now] of Object.entries(m.now.categories)) {
    const before = m.before.categories[name as Category];
    if (before && Math.abs(now - before) >= 10_000)
      lines.push(`${name}: ${rs(now - before)} ${now > before ? "more" : "less"} than the same days last month`);
  }
  const saving = m.now.income - m.now.spend - m.dailyPace * m.daysLeft;
  if (m.now.income) lines.push(`At this pace they will ${saving < 0 ? "overspend by" : "save"} ${rs(saving)} this month`);
  // Where cutting back is realistic: what grew most since last month, rent and bills aside.
  const grew = Object.entries(m.now.categories)
    .filter(([name]) => name !== "rent" && name !== "bills")
    .map(([name, now]) => ({ name, more: now - (m.before.categories[name as Category] ?? 0) }))
    .filter((c) => m.before.count > 0 && c.more >= 10_000)
    .sort((a, b) => b.more - a.more)[0];
  if (grew) lines.push(`Best place to save: ${grew.name}. Going back to last month's level saves ${rs(grew.more)}`);
  if (settings.goal > 0) lines.push(`Savings goal: ${rs(settings.goal * 100)} a month${m.now.income ? (saving >= settings.goal * 100 ? ", on track" : `, behind by ${rs(settings.goal * 100 - saving)}`) : ""}`);
  if (settings.aim) lines.push(`The goal is for: ${settings.aim.title}, ${rs(settings.aim.amount * 100)} by ${longDay(settings.aim.by)}`);
  const owed = [...balances(entries)].sort(([, a], [, b]) => Math.abs(b) - Math.abs(a)).slice(0, 30);
  lines.push(owed.length
    ? `Balances: ${owed.map(([n, v]) => (v > 0 ? `${n} owes the user ${rs(v)}` : `the user owes ${n} ${rs(v)}`)).join("; ")}`
    : "Balances: nobody owes anybody");

  for (const l of p.looks) {
    const words = l.words?.toLowerCase();
    const person = l.person?.toLowerCase();
    const hits = between(entries, l.from, l.to).filter((e) =>
      (!l.category || e.category === l.category) &&
      (!person || e.people.some((x) => x.name.toLowerCase() === person)) &&
      (!words || e.title.toLowerCase().includes(words)));
    const t = total(hits);
    const what = [l.words, l.category, l.person && `with ${l.person}`].filter(Boolean).join(", ") || "everything";
    // My part only: a loan is not an expense, and neither is a friend's half of dinner.
    const biggest = hits.map((e) => ({ e, spend: total([e]).spend })).filter((x) => x.spend > 0)
      .sort((a, b) => b.spend - a.spend).slice(0, 3)
      .map((x) => `${x.e.title} ${rs(x.spend)} on ${x.e.day}`);
    lines.push(`${what}, ${l.from} to ${l.to}: ${t.count} entries, spent ${rs(t.spend)}, earned ${rs(t.income)}` +
      (biggest.length ? `. Biggest: ${biggest.join(", ")}` : ""));
  }
  if (p.buy && !knowsMoney(entries, settings)) {
    lines.push(`Buying at ${rs(p.buy * 100)}: can't be judged yet. First they have to set the money they have now in Settings`);
  } else if (p.buy) {
    const v = canBuy(entries, settings, today, p.buy);
    const says = {
      yes: "Yes, they can buy it now, today",
      tight: "They can pay for it, but will miss the savings goal",
      no: "No, money would run out before the month ends",
    }[v.verdict];
    lines.push(`Buying at ${rs(v.price)}: ${says}. Rest of the month needs ${rs(v.restOfMonth)}. ` +
      `Left at month end if bought: ${v.left < 0 ? "short by " : ""}${rs(v.left)}` +
      (v.daysOfSpending ? `. The price equals ${v.daysOfSpending} days of everyday spending` : ""));
    if (v.verdict !== "yes") {
      if (v.sooner) lines.push(`If they wait and save nothing for the goal until then: they can buy it from ${monthName(v.sooner)}`);
      lines.push(v.from ? `If they wait${v.goal ? " and keep saving for the goal every month" : ""}: they can buy it from ${monthName(v.from)}`
        : v.sooner ? "If they wait and keep saving for the goal every month: it doesn't fit in the next two years"
        : "If they wait: at this pace waiting doesn't make it fit. They have to spend less or earn more first");
    }
  }
  if (p.monthly) {
    const { amount, months } = p.monthly;
    const usual = usualMonth(entries, today);
    const each = amount * 100;
    const left = usual.keeps - each;
    const goal = settings.goal * 100;
    lines.push(`A usual month: earned ${rs(usual.income)}, spent ${rs(usual.spend)}`);
    lines.push(`Paying ${rs(each)} every month${months ? ` for ${months} months, ${rs(each * months)} in all` : ""}: ${
      left < 0 ? `No, they would be short by ${rs(left)} every month`
        : left < goal ? `They can pay it, but ${rs(left)} would be left each month, less than the savings goal`
        : `Yes, ${rs(left)} would still be left each month`}`);
  }
  return lines;
}

const longDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const monthName = (yearMonth: string) => longDay(`${yearMonth}-01`).replace(/^\d+ /, "");

/** The digits of Devanagari, Bengali, Gurmukhi, Gujarati, Odia, Tamil, Telugu, Kannada and Malayalam. */
const INDIAN_DIGITS = /[०-९০-৯੦-੯૦-૯୦-୯௦-௯౦-౯೦-೯൦-൯]/g;
/** Numbers in a text, whatever script or comma style they are written in. */
export function numbers(text: string): number[] {
  // Unicode places all nine sets alike: zero is six after a multiple of sixteen.
  const latin = text.replace(INDIAN_DIGITS, (d) => String((d.charCodeAt(0) % 16) - 6));
  return [...latin.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => Number(m[0].replaceAll(",", "")));
}

/** Numbers of 10 or more in the answer that are neither in the facts nor in the question. */
export function invented(answer: string, sources: string): number[] {
  const known = new Set(numbers(sources));
  return numbers(answer).filter((n) => n >= 10 && !known.has(n));
}

/** Indian languages borrow many English words, so a quarter of the letters is enough there. English borrows few. */
export function inOwnScript(text: string, language: Language): boolean {
  const count = (letters: RegExp) => text.match(letters)?.length ?? 0;
  const own = count(LANGUAGES[language].letters);
  return own > 0 && own >= count(/\p{L}|\p{M}/gu) * (language === "en-IN" ? 0.5 : 0.25);
}

export interface Answer {
  text: string;
  language: Language;
  /** The sums behind "can I buy it", so they can be shown beside the answer. */
  verdict: Verdict | null;
}

const ABOUT_MUDRA = `Mudra is a money book they talk to.
It can write down what they spent, earned, lent, borrowed or shared, correct or take out an entry, and keep their savings goal and the money they have now.
It can read a photo of a bill, and split it once they say who had what.
It can tell if and when they can afford something, where the money went, how to save, and who owes whom.
It can't pay anyone, send messages or reminders, or read a bank account. It only knows rupees, and writes a payment down once it is made.
They can delete everything in Settings.`;

const hadBy = (who: Eater[] = []) => (who.length ? ` (had by ${who.map((e) => (e.name === ME ? "the user" : e.name)).join(", ")})` : "");

/** What is on the latest bills, for "how much was the biryani?" */
function bills({ paper, entries }: Known): string[] {
  const kept = entries.filter((e) => e.paper).slice(-3).map((e) => ({ ...e.paper!, id: e.id }));
  const all = paper ? [...kept.filter((k) => JSON.stringify(k.bill) !== JSON.stringify(paper.bill)), paper] : kept;
  return all.map(({ bill, split, edited }) => {
    const parts = edited || stillOpen(bill, split) ? "" : ` Parts: ${portions(bill, split).map((p) => `${p.name === ME ? "the user" : p.name} ${rs(p.paise)}`).join(", ")}.`;
    return `Bill from ${bill.shop}, ${longDay(bill.day)}: ${bill.lines.map((l, i) => `${l.count} ${l.name} ${rs(toPaise(l.amount))}${hadBy(split.who[i])}`).join(", ")}${extras(bill) ? `, ${extras(bill) > 0 ? "tax and charges" : "discount"} ${rs(Math.abs(extras(bill)))}` : ""}. Total ${rs(toPaise(bill.total))}.${parts}`;
  });
}

/** situation: what the answer has to deal with, when it isn't a plain question. */
export async function answer(
  key: string, question: string, book: Known, situation?: string, writer: Engine = WRITER,
): Promise<Answer> {
  const { today, entries, settings, talk = [] } = book;
  const p = await plan(key, question, book);
  const known = [...facts(p, entries, settings, today), ...bills(book), ...(situation ? [ABOUT_MUDRA] : [])].join("\n");
  const { name, script } = LANGUAGES[p.language];
  // Indian languages borrow English words freely. The other way round, English turns into Hinglish.
  const voice = p.language === "en-IN"
    ? "Reply in simple English. Every word must be English, with no Hindi words in Latin letters."
    : `Reply in ${name}, written in ${script} letters even when they typed in Latin letters, the way people speak at home, keeping common English words like "budget".`;
  const messages: Message[] = [
    {
      role: "system",
      content: `You are a friend who is good with money, talking to the user about their own money book. ${voice}
Answer the question in the first sentence. Add one useful sentence only if the facts support it. Two short sentences at most. No lists, no greeting, no emoji.
Use only numbers from the facts, written as digits like ₹1,250. Never calculate a new number. Say dates the way people do, like "19 December" or "yesterday". Never mention "facts", "entries" or "records". Only if the answer really isn't below, say you don't have it in the book.
If they ask when they can buy it and the facts give one month with the goal and another without it, say both months and which is which.
You can only talk. Never say or promise that you wrote, saved, reminded or changed anything.${situation ? `\n${situation}` : ""}

Today is ${weekday(today)} ${today}.

Facts:
${known}`,
    },
    ...talk.flatMap((t): Message[] => [{ role: "user", content: t.said }, { role: "assistant", content: t.reply }]),
    { role: "user", content: question },
  ];
  const sources = `${known}\n${question}\n${before(talk)}`;
  const verdict = p.buy && !situation && knowsMoney(entries, settings) ? canBuy(entries, settings, today, p.buy) : null;
  /** Right numbers in the wrong letters. Better than no answer. */
  let spare = "";
  for (const engine of [writer, writer, DEFAULT_ENGINE]) {
    const write = (by: Engine) => chat(key, { ...by, max_tokens: 400, messages });
    const reply = await write(engine).catch((error: unknown) => {
      console.warn("using the backup writer", error);
      return write(BACKUP_WRITER);
    });
    const text = reply.content?.trim() ?? "";
    const wrong = invented(text, sources);
    const readable = inOwnScript(text, p.language);
    if (readable && !wrong.length) return { text, language: p.language, verdict };
    if (!wrong.length) spare = text;
    messages.push({ role: "assistant", content: text }, {
      role: "user",
      content: readable ? `${wrong.join(", ")} is not in the facts. Answer again using only numbers from the facts.`
        : `Write that again in ${name}, in ${script} letters.`,
    });
  }
  if (spare) return { text: spare, language: p.language, verdict };
  throw new Error("No answer matched the facts");
}

import { addDays, weekday, type Aim, type Entry } from "./ledger.ts";
import { CATEGORIES, equalParts, KINDS, perPerson, type Category, type Heard, type Kind, type Person } from "./money.ts";
import { dishes } from "./split.ts";
import { chat, oneWay } from "./sarvam.ts";
import type { Turn } from "./talk.ts";

export const INTENTS = [
  "log", // money moved, or a debt is still open
  "ask", // they want an answer
  "fix", // something in the book is wrong
  "remove", // something has to go from the book
  "set", // the money they have now, or what they want to save
  "talk", // anything else
] as const;
export type Intent = (typeof INTENTS)[number];

export interface Understood {
  intent: Intent;
  /** Something in the book has to change or go, in this sentence or in a part of it. */
  corrects: boolean;
  /** New payments. They can come along with "fix", "remove" and "set" too. */
  entries: Heard[];
  /** Payments told with "was". They correct one in the book, or are new if the book has none like it. */
  again: Again[];
  /** Payments whose amount wasn't said. */
  missing: Heard[];
  /** Rupees in hand now. */
  hand: number | null;
  /** Rupees to keep each month, 0 for no goal any more. */
  goal: number | null;
  /** Why nothing is written down: the money is still to come, or it is other people's. */
  because: "not_yet" | "not_mine" | null;
  /** by is null when they didn't say until when. */
  aim: (Omit<Aim, "by"> & { by: string | null }) | null;
}

/** on: days ago, only when they named one day. "In November" and "last week" are no days. */
export type Again = Heard & { on: number | null };

/** What the sentence can lean on. */
export interface Context {
  today: string;
  people: string[];
  /** Who owes whom: more than 0 owes the speaker. */
  debts?: Map<string, number>;
  /** Newest first. */
  recent: Entry[];
  /** What else is in the book, by title. */
  older: string[];
  talk: Turn[];
}

export interface Engine {
  model: string;
  reasoning_effort?: string | null;
}

/** Best of the four graded in evals/, about 0.4 s. Hosted on Sarvam Token Factory. */
export const DEFAULT_ENGINE: Engine = { model: "deepseekv4.1-flash-1214", reasoning_effort: "none" };

/** As good in evals/, and with its own limit of calls a minute. Sarvam 105B made more mistakes there. */
export const BACKUP_ENGINE: Engine = { model: "deepseekv4.1-flash-1017", reasoning_effort: "none" };

/** Asks the second model when the first one fails or has had too many calls this minute. */
export async function orBackup<T>(ask: (engine: Engine) => Promise<T>): Promise<T> {
  try {
    return await ask(DEFAULT_ENGINE);
  } catch (error) {
    console.warn("using the backup model", error);
    return ask(BACKUP_ENGINE);
  }
}

export const nullable = (schema: object) => ({ anyOf: [schema, { type: "null" }] });
export const object = (properties: Record<string, object>) => ({
  type: "object", additionalProperties: false, required: Object.keys(properties), properties,
});
export const text = { type: "string" };
export const number = { type: "number" };
export const integer = { type: "integer" };
export const PEOPLE = { type: "array", items: object({ name: text, share: nullable(number) }) };

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** The day as it was named. The model miscounts days, so code does the counting. */
export const DAY = object({
  ago: nullable(integer), weekday: nullable({ type: "string", enum: WEEKDAYS }), date: nullable(integer), month: nullable(integer),
});

const SCHEMA = object({
  correcting_word: nullable(text),
  intent: { type: "string", enum: INTENTS },
  entries: {
    type: "array",
    items: object({
      corrects: { type: "boolean" },
      still_to_come: { type: "boolean" },
      my_money: { type: "boolean" },
      people: PEOPLE,
      kind: { type: "string", enum: KINDS },
      payer: nullable(text),
      amount_words: nullable(text),
      amount: number,
      title: text,
      category: { type: "string", enum: CATEGORIES },
      heads: nullable(integer),
      my_share: nullable(number),
      day: DAY,
    }),
  },
  settings: object({
    hand: nullable(number),
    goal: nullable(number),
    aim: nullable(object({ title: text, amount: number, month: nullable(integer), year: nullable(integer), in_months: nullable(integer) })),
  }),
});

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const dated = (day: string) => `${weekday(day)}, ${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
/** Days from the named day until today, or null when no day was named. The future counts as today. */
export function daysAgo(raw: unknown, today: string): number | null {
  const d = (raw ?? {}) as Record<string, unknown>;
  const [ago, date, month] = [asNumber(d.ago), asNumber(d.date), asNumber(d.month)];
  const until = (day: string) => Math.max(0, Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000));
  const [y = 0, m = 0] = today.split("-").map(Number);
  if (date && date <= 31) {
    // The latest such date that is not still to come. The 31st skips the months without one.
    for (let back = 0; back < 48; back++) {
      const then: Date = new Date(Date.UTC(y, m - 1 - back, date));
      const text = then.toISOString().slice(0, 10);
      if (then.getUTCDate() === date && text <= today && (!month || then.getUTCMonth() + 1 === month)) return until(text);
    }
  }
  const named = WEEKDAYS.indexOf(d.weekday as string);
  if (named >= 0) {
    const now = WEEKDAYS.indexOf(weekday(today));
    // "Monday last week": weeks start on Monday.
    if (ago === 7) return (now + 6) % 7 + 7 - (named + 6) % 7;
    // "Saturday", said on a Saturday, is a week ago, but "today, Saturday" is not.
    return (now - named + 7) % 7 || (ago === 0 ? 0 : 7);
  }
  if (ago !== null) return Math.min(MOST_DAYS_AGO, Math.round(ago));
  // Only a month: its last day, or today when it is this one.
  if (month && month <= 12) return month === m ? 0 : until(new Date(Date.UTC(month < m ? y : y - 1, month, 0)).toISOString().slice(0, 10));
  return null;
}

const exactly = (raw: unknown, today: string) => {
  const { ago, weekday: named, date } = (raw ?? {}) as Record<string, unknown>;
  return named || asNumber(date) || (asNumber(ago) !== null && ago !== 7) ? daysAgo(raw, today) : null;
};

/** How to fill the fields of a payment, for new ones and for corrections. */
export const FIELDS = `- kind
  "spent": I paid, for myself or my home.
  "received": money that is now mine: salary, refund, cashback, gift, sale.
  "split": I paid the bill and at least one other person must give me back a part, or all of it. Eating, going or doing something with a person is shared too: "movie with Neha 500", "नेहासोबत जेवण 400". Buying something for a person is not.
  "they_paid": another person paid a bill for us both, or for me, and I owe my part.
  "lent": I gave someone money as a loan (udhaar, usne, उसने दिले, उधार दिया).
  "borrowed": I took money as a loan (उसने घेतले, उधार लिया).
  "got_back": someone returned money they owed me (परत दिले, वापस किए, लौटाए).
  "paid_back": I returned money I owed (मी परत केले, मैंने लौटा दिए).
  "owes_me": only says that someone still owes me, no money moved now ("Amit owes me 700", "अमितकडून 700 यायचे आहेत", "अमित से 700 लेने हैं").
  "i_owe": only says that I still owe someone, no money moved now ("I owe Sagar 300", "सागरचे 300 द्यायचे आहेत", "सागर के 300 देने हैं").
  For the last six, people holds the person I dealt with.
- payer: for "they_paid", the name of the person who paid. Else null.
- amount: rupees for the whole payment. "1.5 lakh" is 150000, "दीड हजार" 1500, "अडीच हजार" 2500, "साडेतीनशे" 350, "सव्वाशे" 125, "ढाई सौ" 250, "डेढ़ सौ" 150, "पौने दो सौ" 175.
- title: what it was for, 1 to 3 English words, like "Auto", "Dinner", "Vegetables".
- category: the best fit.
- heads: how many people share the bill including me, only if a number was said ("we were four", "चौघांत", "तीन लोगों में"), else null.
- my_share: my part in rupees if it was said. The whole amount if a bill someone else paid was only for me. 0 if I paid only for others and all of it comes back to me. Else null.
- day: the day it happened, only as they named it. Never count days yourself.
  ago: days before today for "today" 0, "yesterday", "काल", "कल" 1, "परवा", "परसों" 2, "5 days ago" 5, "last week" 7.
  weekday: "on Monday", "सोमवारी", "last Friday".
  date: the day of the month, 12 for "12 तारखेला" or "on the 12th". month: 1 to 12 if they named the month.
  What they didn't say is null, and all of it is null when they named no day. A day said once counts for every payment in the sentence: in "Milk 60, bread 40 yesterday" both have ago 1.`;

export const NAMES = `Names in Latin letters without ji, bhai, dada or case endings: "अमितला", "अमितने", "अमितकडून" and "अमित को" are all "Amit". Family words are people: "Aai", "Baba", "Mummy", "Papa". "My cousin Rohan" is one person, "Rohan". A shop, app or company is not a person.`;

export const before = (talk: Turn[]) =>
  (talk.length ? `\n\nJust before this:\n${talk.map((t) => `Speaker: ${t.said}\nMudra: ${t.reply}`).join("\n")}` : "");

/** Without amounts, or "I got a haircut" is written down at the price of the last one. */
const latest = (recent: Entry[]) => recent.map((e) =>
  `${e.title}${dishes(e)}${e.people.length ? ` with ${e.people.slice(0, 5).map((p) => p.name).join(", ")}` : ""}, ${dated(e.day)}`).join("\n");

/** "Priya gave me 100" pays her debt back when she has one. Only the book knows that. */
const owing = (name: string, paise = 0) => (paise > 0 ? `${name} (owes the speaker)` : paise < 0 ? `${name} (the speaker owes them)` : name);

const prompt = ({ today, people, debts, recent, older, talk }: Context) => `You turn one spoken sentence into changes to the speaker's money book. Today is ${dated(today)}. The speaker is Indian and mixes Marathi, Hindi, English and other Indian languages. Copy amounts as spoken. Never add, split or subtract: other code does that.

correcting_word: the word or short phrase in this very sentence, copied exactly, that shows it is about something already in the book: "no", "not", "actually", "was", "wasn't", "too", "change", "delete", "instead", "equally", "call", "rename", "under", "में डालो", "मध्ये टाक", "नाही", "नको", "होता", "होते", "नहीं", "था", "थी", "thi", "tha", "हटा दो", "make it", "कर दो", "करा", "இல்ல", "না", "ছিল". If there are several, the one that says no. Look only in the sentence of the user, never in what was said before. null if it has no such word: "Auto 90", "auto ke 90 diye", "चाय 15 की ली" and "Dinner 700" are new payments, even right after an auto or a dinner, because people take many autos and eat many meals. Also null when the sentence tells of a payment with its amount and where to put it: "petrol 500, put it under transport", "put 500 under food" are "log".

intent
- "log": the speaker reports money that already moved, or states a debt that is still open. Money already taken or given is "log", even if they promise to return it later. Also when they say they bought or paid for the thing just talked about, or give the amount Mudra just asked for.
- "ask": the speaker asks about their money, wants advice, or wonders whether or when to buy something. Asking about another price ("and for 2000?") is "ask" too.
- "fix": something already in the book is wrong or should be called something else, and they say what is right: another amount, person, payer, day, thing, name or category ("no, it was 800", "call it Team dinner", "put the petrol under travel", "ऑटो को shopping में डालो", "नाही, आठशे होते", "वो कल का था", "Priya was there too", "split it equally", "change the rent to 12000"), or say only that it is wrong ("the auto wasn't 80"). Also "the auto was 90" or "last month's petrol was 1700" when that is in the book already, and the answer when Mudra has just asked what is right. Never without a correcting_word.
- "remove": they want something taken out of the book ("delete the last one", "शेवटची नोंद काढून टाक", "वो हटा दो", "remove all the autos"). Not for emptying the whole book and not for a savings goal.
- "set": they say how much money they have now ("I have 25,000 in the bank"), or what they want to save, or that they want no savings goal any more.
- "talk": everything else: a greeting, what Mudra can do, a reminder, thanks, a payment still to come ("will pay 500 tomorrow"), another currency than rupees, emptying the whole book ("delete everything"), what other people did with their own money ("Rahul paid his rent"), nothing about money.

One sentence can do more. Choose the intent for its main part, and still fill entries and settings with whatever else it says: "no, it was 800, and tea 20" is "fix" with the tea in entries; "got 5000 bonus, now I have 40,000" is "log" with the bonus in entries and 40000 in hand.

settings, all null unless they say it
- hand: rupees they have now, in cash and bank together.
- goal: rupees they want to keep every month, only if they said it is for each month or gave no date and no thing to save for. 0 if they want no goal any more.
- aim: a sum to save for a thing or by a date. title is 1 to 3 English words, like "Trip". month is the month they need it by, 1 to 12, and year only if they said one. in_months if they said a number of months, 0 for the end of this month. All null if they didn't say when.

entries: one for every payment in the sentence, whatever the intent, also when the amount wasn't said. "Sagar returned my money, and the petrol was 500, not 600" has two: the money from Sagar, with amount 0 and corrects false, and the petrol with corrects true. Fields:
- corrects: true if this payment is in the book already and the sentence only says what was wrong with it, like the tea in "Rahul paid me back, and chai 25 ki thi". false for every new payment, also "another auto for 90".
- still_to_come: true if this money will move later ("will pay tomorrow", "उद्या देईन", "कल दूँगा", "have to pay on Friday"). false if it has moved, or for a debt that is open now, even if it will be settled later.
- my_money: true if I paid, received, lent, borrowed, owe or am owed, or if somebody paid a bill I was part of, like a meal, a ride or tickets. false if other people used their own money for something of their own ("Rahul paid his rent", "Priya bought a phone", "my brother spent 2000 on petrol").
- people: every other person named in this payment, whoever gave or took the money. Fill this first. ${NAMES} For each, share is their part in rupees only if it was said, else null. [] only when no person is mentioned.
${FIELDS}
- amount_words: the words of this sentence that say the amount, copied exactly, like "90", "नव्वद रुपये" or "डेढ़ सौ". null if it wasn't said.
For amount: if this sentence doesn't say it, take the price just talked about. 0 if nobody said it. Never guess one.
${people.length ? `\nPeople already in the book: ${people.map((name) => owing(name, debts?.get(name))).join(", ")}. Use the same spelling when it is the same person.${debts?.size ? ' Money given by somebody who owes the speaker is "got_back", money given to somebody the speaker owes is "paid_back", and money given to somebody who owes the speaker is "lent", unless they say what else it is for, like a gift, a loan or a salary.' : ""}` : ""}${recent.length ? `\n\nLatest in the book, newest first:\n${latest(recent)}` : ""}${older.length ? `\nEarlier in the book: ${older.join(", ")}` : ""}${before(talk)}`;

/** Ten years. A slip of the model must not leave the calendar. */
const MOST_DAYS_AGO = 3650;
/** Long names would fill the prompt of the next sentence. */
const LONGEST_TITLE = 80;
const LONGEST_NAME = 40;
const MOST_PEOPLE = 30;

/** Any script's digits as 0 to 9. Unicode places ten of them in a row. */
export const digits = (text: string) => text.normalize("NFKC").replace(/\p{Nd}/gu, (d) => {
  const code = d.codePointAt(0)!;
  let zero = code;
  while (code - zero < 9 && /\p{Nd}/u.test(String.fromCodePoint(zero - 1))) zero--;
  return String(code - zero);
});

export const asNumber = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
export const asText = (v: unknown, longest = LONGEST_TITLE): string | null =>
  (typeof v === "string" && v.trim() ? v.trim().slice(0, longest) : null);
export const asKind = (v: unknown) => (KINDS.includes(v as Kind) ? (v as Kind) : null);
export const asCategory = (v: unknown) => (CATEGORIES.includes(v as Category) ? (v as Category) : null);
export const asHeads = (v: unknown) => { const n = asNumber(v); return n && n >= 2 ? Math.round(n) : null; };
export const asName = (v: unknown) => asText(v, LONGEST_NAME);
export function asPeople(v: unknown): Person[] {
  return (Array.isArray(v) ? v : []).slice(0, MOST_PEOPLE).flatMap((p: Record<string, unknown> | null) => {
    const name = asName(p?.name);
    return name ? [{ name, share: asNumber(p?.share) }] : [];
  });
}

/** Checks one payment, whoever wrote it: the model, or the app that keeps the book. */
export function cleanEntry(raw: unknown, today?: string): Heard | null {
  const e = (raw ?? {}) as Record<string, unknown>;
  const amount = asNumber(e.amount);
  const heads = asHeads(e.heads);
  // "We were six" makes it a shared bill, whatever the model called it.
  const kind = heads && e.kind === "spent" ? "split" : asKind(e.kind);
  if (amount === null || !kind || e.my_money === false) return null;
  // An open debt is true today. Its "कल" is the day it will be paid, and the same word means yesterday.
  const isOpen = kind === "owes_me" || kind === "i_owe";
  if (e.still_to_come === true && !isOpen) return null;
  let people = asPeople(e.people);
  const payer = kind === "they_paid" ? asName(e.payer) : null;
  if (payer) {
    const same = (p: Person) => p.name.toLowerCase() === payer.toLowerCase();
    people = [people.find(same) ?? { name: payer, share: null }, ...people.filter((p) => !same(p))];
  }
  return equalParts({
    kind, amount, people,
    title: asText(e.title) ?? "Payment",
    category: asCategory(e.category) ?? "other",
    heads,
    my_share: asNumber(e.my_share),
    days_ago: isOpen || !today ? 0 : daysAgo(e.day, today) ?? 0,
  });
}

/** The last day of the month they need the money by, or null. The model gets the year wrong, so code finds it. */
function lastDay(today: string, a: Record<string, unknown>): string | null {
  const [y = 0, m = 0, d = 0] = today.split("-").map(Number);
  const [month, year, ahead] = [asNumber(a.month), asNumber(a.year), asNumber(a.in_months)];
  let months: number; // counted from this month
  if (ahead) months = Math.round(ahead);
  else if (month && month <= 12) {
    months = year ? (year - y) * 12 + month - m : (month - m + 12) % 12;
    // "By December", said on the 26th of December, is a year from now.
    if (!months && !year && ahead === null && d > 15) months = 12;
  } else if (ahead === 0) months = 0;
  else return null;
  return months >= 0 && months <= 600 ? new Date(Date.UTC(y, m + months, 0)).toISOString().slice(0, 10) : null;
}

/** The letters and digits only, to find a quote whatever its commas and capitals. */
export const bare = (text: string) => oneWay(text).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

/** "Was" in the 11 languages. It corrects, but it is also how people tell of a new payment: "cab was 900". */
const WAS = /^(?:was|were|tha|thi|the|hota|hoti|hote|था|थी|थे|होता|होती|होते|होतं|ছিল|હતો|હતી|હતું|હતા|ਸੀ|ਸਨ|ଥିଲା|இருந்தது|ఉంది|అయ్యింది|ಇತ್ತು|ಆಗಿತ್ತು|ആയിരുന്നു)$/u;

/**
 * Words like "of" that tie an amount to a thing: "चाय 15 की ली". They are in every other payment.
 * Not "the", which is also "थे", nor "ના", which is also "no".
 */
const LINK = /^(?:of|for|ka|ke|ki|cha|chi|che|का|के|की|चा|ची|चे|चं|च्या|નો|ની|નું|ਦਾ|ਦੇ|ਦੀ)$/u;

/** Digits and "rupees" in the 11 languages. They say how much, never that something is wrong. */
const AMOUNT = /(?<![\p{L}\p{M}])(?:\p{N}+|rs|rupees?|rupaye|taka|रुपये|रुपए|रुपया|টাকা|ரூபாய்|రూపాయలు|రూపాయి|ರೂಪಾಯಿ|രൂപ|રૂપિયા|ਰੁਪਏ|ଟଙ୍କା)(?![\p{L}\p{M}])/gu;

/** The reply crosses a trust boundary, so every field is checked again. */
export function clean(raw: unknown, today: string, said: string, talk: Turn[] = [], recent: Entry[] = []): Understood {
  const r = (raw ?? {}) as Record<string, unknown>;
  // Without a word like "no" or "was" in the sentence itself, "Auto 90" is a payment like any other,
  // also right after "Auto 80". The model sometimes takes the word from an earlier sentence, or makes it up.
  const numbers = (t: string) => new Set([...digits(t).replace(/(\d),(?=\d)/g, "$1").matchAll(/\d+(?:\.\d+)?/g)].map(Number));
  const [now, before] = [numbers(said), numbers(talk.map((t) => `${t.said} ${t.reply}`).join(" "))];
  // The price just talked about is fine. Half of it, or any other number that nobody said, is a guess.
  const guessed = (e: Record<string, unknown>) => !asText(e.amount_words) && !now.size && !before.has(asNumber(e.amount) ?? 0);
  // "Split the movie with Rahul" without a price: the movie is in the book already, and now it is shared. "Auto again" is a new one.
  const shares = (e: Record<string, unknown>) => !asText(e.amount_words) && !now.size && asPeople(e.people).some((p) => recent.some((was) =>
    was.amount === asNumber(e.amount) && bare(was.title) === bare(asText(e.title) ?? "") && !was.people.some((o) => o.name.toLowerCase() === p.name.toLowerCase())));
  const listed = ((Array.isArray(r.entries) ? r.entries : []) as (Record<string, unknown> | null)[]).filter((e) => e !== null)
    .map((e) => (guessed(e) ? { ...e, amount: 0 } : e));
  const shared = listed.some(shares);
  const amounts = new Set(listed.flatMap((e) => bare(asText(e?.amount_words) ?? "").split(" ")).filter((w) => !WAS.test(w)));
  const wordsIn = (t: string) => bare(t).replace(AMOUNT, "").split(" ").filter((w) => w && !amounts.has(w));
  const spoken = wordsIn(said);
  const quote = wordsIn(asText(r.correcting_word) ?? "");
  const signs = quote.filter((w) => !LINK.test(w));
  // The whole quote has to be there, or "was not" from "was 90, not 80".
  const quoted = ` ${bare(said)} `.includes(` ${quote.join(" ")} `) || signs.some((w) => WAS.test(w) && spoken.includes(w));
  // A bare "90" or "ninety" has no other words. It answers Mudra, so what was said before decides.
  const corrected = shared || (spoken.length ? signs.length > 0 && quoted : r.intent === "fix");
  const heard = (which: typeof listed) => which.flatMap((raw) => {
    const e = cleanEntry(raw, today);
    return e ? perPerson(e).map((one) => ({ ...one, on: exactly(raw.day, today) })) : [];
  });
  const all = heard(listed.filter((e) => !(corrected && (e?.corrects === true || shares(e))))).map(({ on: _, ...e }) => e);
  const again = heard(listed.filter((e) => corrected && e?.corrects === true));
  const onlyWas = signs.length > 0 && signs.every((w) => WAS.test(w));
  const s = (r.settings ?? {}) as Record<string, unknown>;
  const a = (s.aim ?? {}) as Record<string, unknown>;
  const aimed = asNumber(a.amount);
  let intent = INTENTS.includes(r.intent as Intent) ? (r.intent as Intent) : "talk";
  if (intent === "fix" && !corrected && all.length) intent = "log";
  const corrects = intent === "fix" || intent === "remove";
  const got: Understood = {
    intent, again: intent !== "remove" && onlyWas ? again.filter((e) => e.amount > 0) : [],
    corrects: corrects || shared || again.some((e) => e.amount > 0),
    entries: all.filter((e) => e.amount > 0),
    missing: all.filter((e) => e.amount === 0),
    because: listed.some((e) => e?.my_money === false) ? "not_mine" : listed.some((e) => e?.still_to_come === true) ? "not_yet" : null,
    hand: asNumber(s.hand),
    goal: asNumber(s.goal) === null ? null : Math.round(s.goal as number),
    aim: aimed ? { title: asText(a.title) ?? "Savings", amount: aimed, by: lastDay(today, a) } : null,
  };
  const does = all.length || got.corrects || got.hand !== null || got.goal !== null || got.aim;
  if (intent !== "ask" && intent !== "talk" && does) return got;
  return {
    intent: intent === "ask" ? "ask" : "talk", corrects: false, entries: [], again: [], missing: [], because: got.because, hand: null, goal: null, aim: null,
  };
}

export async function understand(
  key: string, said: string, context: Context, engine: Engine = DEFAULT_ENGINE,
): Promise<Understood> {
  const reply = await chat(key, {
    ...engine,
    max_tokens: 3000,
    messages: [
      { role: "system", content: prompt(context) },
      { role: "user", content: said },
    ],
    response_format: { type: "json_schema", json_schema: { name: "money", strict: true, schema: SCHEMA } },
  });
  return clean(JSON.parse(reply.content ?? "null"), context.today, said, context.talk, context.recent);
}

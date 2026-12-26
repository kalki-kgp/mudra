import { weekday } from "./ledger.ts";
import { CATEGORIES, equalParts, KINDS, type Category, type Heard, type Kind, type Person } from "./money.ts";
import { chat } from "./sarvam.ts";

export interface Understood {
  /** "ask" when the speaker wants an answer, "log" when they report money. */
  intent: "log" | "ask" | "none";
  entries: Heard[];
}

export interface Engine {
  model: string;
  reasoning_effort?: string | null;
}

/** Best of the four graded in evals/: 59 of 60, about 0.4 s. Hosted on Sarvam Token Factory. */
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

const nullable = (schema: object) => ({ anyOf: [schema, { type: "null" }] });
const object = (properties: Record<string, object>) => ({
  type: "object", additionalProperties: false, required: Object.keys(properties), properties,
});
const text = { type: "string" };
const number = { type: "number" };
const integer = { type: "integer" };
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** The day as it was named. The model miscounts days, so code does the counting. */
const DAY = object({
  ago: nullable(integer), weekday: nullable({ type: "string", enum: WEEKDAYS }), date: nullable(integer), month: nullable(integer),
});

const SCHEMA = object({
  intent: { type: "string", enum: ["log", "ask", "none"] },
  entries: {
    type: "array",
    items: object({
      people: { type: "array", items: object({ name: text, share: nullable(number) }) },
      kind: { type: "string", enum: KINDS },
      amount: number,
      title: text,
      category: { type: "string", enum: CATEGORIES },
      heads: nullable(integer),
      my_share: nullable(number),
      day: DAY,
    }),
  },
});

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const dated = (day: string) => `${weekday(day)}, ${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]}`;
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

const prompt = (today: string, known: string[]) => `You turn one spoken sentence into money entries. Today is ${dated(today)}. The speaker is Indian and mixes Marathi, Hindi, English and other Indian languages. Copy amounts as spoken. Never add, split or subtract: other code does that.

intent
- "log": the speaker reports money that already moved, or states a debt that is still open.
- "ask": the speaker asks something, wants advice, or wonders whether to buy something. entries is [].
- "none": nothing about money, no amount can be found, the payment itself is still to come ("will pay 500 tomorrow"), or it is in another currency than rupees. Money already taken or given is "log", even if they promise to return it later. entries is [].

One entry per payment. Fields:
- people: every other person named in this payment, whoever gave or took the money. Fill this first. Names in Latin letters without ji, bhai, dada or case endings: "अमितला", "अमितने", "अमितकडून" and "अमित को" are all "Amit". Family words are people: "Aai", "Baba", "Mummy", "Papa". A shop, app or company is not a person. For each, share is their part in rupees only if it was said, else null. [] only when no person is mentioned.
- kind
  "spent": I paid, for myself or my home.
  "received": money that is now mine: salary, refund, cashback, gift, sale.
  "split": I paid the bill and at least one other person must give me back a part, or all of it.
  "they_paid": another person paid the bill and I owe my part. That person is first in people.
  "lent": I gave someone money as a loan (udhaar, usne, उसने दिले, उधार दिया).
  "borrowed": I took money as a loan (उसने घेतले, उधार लिया).
  "got_back": someone returned money they owed me (परत दिले, वापस किए, लौटाए).
  "paid_back": I returned money I owed (मी परत केले, मैंने लौटा दिए).
  "owes_me": only says that someone still owes me, no money moved now ("Amit owes me 700", "अमितकडून 700 यायचे आहेत", "अमित से 700 लेने हैं").
  "i_owe": only says that I still owe someone, no money moved now ("I owe Sagar 300", "सागरचे 300 द्यायचे आहेत", "सागर के 300 देने हैं").
  For the last six, people holds the person I dealt with.
- amount: rupees for the whole payment. "1.5 lakh" is 150000, "दीड हजार" 1500, "अडीच हजार" 2500, "साडेतीनशे" 350, "सव्वाशे" 125, "ढाई सौ" 250, "डेढ़ सौ" 150, "पौने दो सौ" 175.
- title: what it was for, 1 to 3 English words, like "Auto", "Dinner", "Vegetables".
- category: the best fit.
- heads: how many people share the bill including me, only if a number was said ("we were four", "चौघांत", "तीन लोगों में"), else null.
- my_share: my part in rupees if it was said. The whole amount if a bill someone else paid was only for me. 0 if I paid only for others and all of it comes back to me. Else null.
- day: the day it happened, only as they named it. Never count days yourself.
  ago: days before today for "today" 0, "yesterday", "काल", "कल" 1, "परवा", "परसों" 2, "5 days ago" 5, "last week" 7.
  weekday: "on Monday", "सोमवारी", "last Friday".
  date: the day of the month, 12 for "12 तारखेला" or "on the 12th". month: 1 to 12 if they named the month.
  What they didn't say is null, and all of it is null when they named no day. A day said once counts for every payment in the sentence: in "Milk 60, bread 40 yesterday" both have ago 1.
${known.length ? `\nPeople already in the book: ${known.join(", ")}. Use the same spelling when it is the same person.` : ""}`;

/** Ten years. A slip of the model must not leave the calendar. */
const MOST_DAYS_AGO = 3650;

const asNumber = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;

/** The reply crosses a trust boundary, so every field is checked again. */
export function clean(raw: unknown, today?: string): Understood {
  const r = (raw ?? {}) as { intent?: unknown; entries?: unknown };
  const entries: Heard[] = [];
  for (const item of Array.isArray(r.entries) ? r.entries : []) {
    const e = item as Record<string, unknown>;
    const amount = asNumber(e.amount);
    if (!amount || !KINDS.includes(e.kind as Kind)) continue;
    const people: Person[] = [];
    for (const p of Array.isArray(e.people) ? (e.people as Record<string, unknown>[]) : []) {
      const name = typeof p.name === "string" ? p.name.trim() : "";
      if (name) people.push({ name, share: asNumber(p.share) });
    }
    const heads = asNumber(e.heads);
    // An open debt is true today. Its "कल" is the day it will be paid, and the same word means yesterday.
    const isOpen = e.kind === "owes_me" || e.kind === "i_owe";
    entries.push(equalParts({
      kind: e.kind as Kind,
      amount,
      title: typeof e.title === "string" && e.title.trim() ? e.title.trim() : "Payment",
      category: CATEGORIES.includes(e.category as Category) ? (e.category as Category) : "other",
      people,
      heads: heads && heads >= 2 ? Math.round(heads) : null,
      my_share: asNumber(e.my_share),
      days_ago: isOpen || !today ? 0 : daysAgo(e.day, today) ?? 0,
    }));
  }
  if (r.intent === "ask") return { intent: "ask", entries: [] };
  return { intent: entries.length ? "log" : "none", entries };
}

export async function understand(
  key: string, text: string, today: string, known: string[], engine: Engine = DEFAULT_ENGINE,
): Promise<Understood> {
  const reply = await chat(key, {
    ...engine,
    max_tokens: 3000,
    messages: [
      { role: "system", content: prompt(today, known) },
      { role: "user", content: text },
    ],
    response_format: { type: "json_schema", json_schema: { name: "money", strict: true, schema: SCHEMA } },
  });
  return clean(JSON.parse(reply.content ?? "null"), today);
}

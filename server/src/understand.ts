import { addDays, weekday } from "./ledger.ts";
import { CATEGORIES, KINDS, type Category, type Heard, type Kind, type Person } from "./money.ts";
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

const nullable = (type: string) => ({ anyOf: [{ type }, { type: "null" }] });

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["intent", "entries"],
  properties: {
    intent: { type: "string", enum: ["log", "ask", "none"] },
    entries: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["people", "kind", "amount", "title", "category", "heads", "my_share", "days_ago"],
        properties: {
          people: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["name", "share"],
              properties: { name: { type: "string" }, share: nullable("number") },
            },
          },
          kind: { type: "string", enum: KINDS },
          amount: { type: "number" },
          title: { type: "string" },
          category: { type: "string", enum: CATEGORIES },
          heads: nullable("integer"),
          my_share: nullable("number"),
          days_ago: { type: "integer" },
        },
      },
    },
  },
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** The model looks a day up here, because it miscounts them. */
const calendar = (today: string) => Array.from({ length: 32 }, (_, ago) => {
  const day = addDays(today, -ago);
  return `${weekday(day)}, ${Number(day.slice(8))} ${MONTHS[Number(day.slice(5, 7)) - 1]}: days_ago ${ago}`;
}).join("\n");

const prompt = (today: string, known: string[]) => `You turn one spoken sentence into money entries. The speaker is Indian and mixes Marathi, Hindi, English and other Indian languages. Copy amounts as spoken. Never add, split or subtract: other code does that.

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
- days_ago: today 0, काल / कल (past) 1, परवा / परसों (past) 2. For a weekday or a date, find its line here and copy days_ago from it. A weekday means the latest one before today, also with "last".
${calendar(today)}
${known.length ? `\nPeople already in the book: ${known.join(", ")}. Use the same spelling when it is the same person.` : ""}`;

/** Ten years. A slip of the model must not leave the calendar. */
const MOST_DAYS_AGO = 3650;

const asNumber = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;

/** The reply crosses a trust boundary, so every field is checked again. */
export function clean(raw: unknown): Understood {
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
    entries.push({
      kind: e.kind as Kind,
      amount,
      title: typeof e.title === "string" && e.title.trim() ? e.title.trim() : "Payment",
      category: CATEGORIES.includes(e.category as Category) ? (e.category as Category) : "other",
      people,
      heads: heads && heads >= 2 ? Math.round(heads) : null,
      my_share: asNumber(e.my_share),
      days_ago: isOpen ? 0 : Math.min(MOST_DAYS_AGO, Math.round(asNumber(e.days_ago) ?? 0)),
    });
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
  return clean(JSON.parse(reply.content ?? "null"));
}

// With a bill on the screen, "idli 60" is still a new meal, and "the lassi was Neha's" may be about last week's bill.
// So before anything changes, each part of the sentence is given to what it is about.
import type { Entry } from "./ledger.ts";
import { chat } from "./sarvam.ts";
import { extras, ME, portions, stillOpen, type Paper } from "./split.ts";
import type { Turn } from "./talk.ts";
import { asNumber, asText, bare, before, dated, DEFAULT_ENGINE, digits, integer, nullable, object, text, type Engine } from "./understand.ts";

/** A bill the sentence can be about. id is its entry, once it is in the book. */
export interface Known extends Paper {
  id: string | null;
}
/** What is said about one bill, and everything else. */
export interface Sorted {
  bills: { bill: Known; words: string }[];
  others: string | null;
  /** The other parts need the book as it is after the bill, like "so how much does he owe me now?" and "he paid me back". */
  after?: boolean;
}

const ABOUT = ["bill", "payment", "entry", "question", "other"];
const SCHEMA = object({
  parts: { type: "array", items: object({ words: text, thing: nullable(text), names_bill: nullable(text), price: nullable(text), sign: nullable(text), about: { type: "string", enum: ABOUT }, bill: nullable(integer) }) },
});

const rupees = (paise: number) => String(paise / 100);
function described({ bill, split, id, edited }: Known, i: number, onScreen: boolean): string {
  const open = stillOpen(bill, split);
  const parts = open || edited ? "" : portions(bill, split).map((p) => (p.name === ME ? `the user's part is ${rupees(p.paise)}` : `${p.name}'s part is ${rupees(p.paise)}`)).join(", ");
  return `Bill ${i + 1}${onScreen ? ", on their screen now" : ""}: ${bill.shop}, ${bill.category}, ${dated(bill.day)}, ${bill.total} rupees. On it: ${
    bill.lines.map((l) => `${l.count} ${l.name} ${l.amount}`).join(", ") || "nothing listed"}${extras(bill) ? `, tax or discount ${rupees(extras(bill))}` : ""}. ${
    id ? `It is in the book: ${split.payer ? `${split.payer} paid, ` : ""}${parts}.` : `It is not in the book yet. Mudra has just asked: ${open ?? "Who paid?"}`}`;
}

const prompt = (bills: Known[], onScreen: boolean, entries: Entry[], today: string, talk: Turn[]) => `Somebody talks to their money book. They are Indian and mix Marathi, Hindi, English and other Indian languages. Today is ${dated(today)}. Cut the sentence into parts and say what each part is about. Change nothing and add nothing.

Bills they took a photo of:
${bills.map((b, i) => described(b, i, onScreen && i === 0)).join("\n")}

Latest other things in the book, newest first: ${entries.filter((e) => !e.paper).slice(-15).reverse()
    .map((e) => `${e.title} ${e.amount}${e.people.length ? ` with ${e.people.slice(0, 4).map((p) => p.name).join(", ")}` : ""} (${dated(e.day)})`).join("; ") || "nothing"}

parts: most sentences are one part, also long ones. Make two only when they are about two different things, like "the rickshaw was 40, and the lassi was Neha's". Never cut between a thing and what is said about it: "no, the lassi was Neha's too" is one part, and so is "lunch 400 yesterday, half is Neha's".
- words: that part of the sentence, copied exactly.
- thing: the food, goods or ride it is about, copied exactly. null if it names none. "Bill", "total" and people are no things.
- names_bill: the words that mean a bill, its shop, its day, its total or what is left of it, copied exactly: "bill", "total", "एकूण", "Hotel Swad", "Monday's", "the rest", "बाकी". null if there are none.
- price: the words that say how much money, copied exactly, like "60" or "नव्वद". null if no money is counted: "half" and "3 of us" are no money.
- sign: the word in it, copied exactly, that says who had, shares, owes or pays something, how many they were, that something on a bill is wrong or missing, or that changes what was said just before: "mine", "Neha's", "Neha", "माझी", "shared", "was", "not", "no", "make it", "one more", "four". null if it only names a thing and a price, like "idli 60" or "पाव 20".
- about:
  - "bill": who had, shares, owes or pays which part of a bill, or how many shared it. Also what somebody will still give for it: "Neha will give me 300, the rest is mine" is one part. Who paid the shop: "Neha paid", "Actually Neha paid it", "Neha paid yesterday's bill", "कालचं बिल नेहाने भरलं". When two did, both belong to one part: "Neha gave 200 and I gave the rest, split it". Who was there: "Neha didn't come, it was Ravi". That it was a treat. A tip, a tax or a discount. Something printed on the bill, its name, category, day or total that is wrong or missing ("the bill was 640, not 610", "the lassi was 90, not 80", "we had one more lassi, 80", "put it under groceries"). Every answer to what Mudra has just asked about it, also a bare name. As long as a bill is not in the book, an amount of somebody is their part of it: "Neha 300", "नेहाचे 300".
  - "payment": money that moved, or a debt, that is not on any of these bills. Buying something at a price is a payment, even if the same thing is on a bill, because people eat idli and buy bread every day. A thing and a price without a sign is always a payment: "idli 60", "Bread 45", "had a dosa for 90", "लस्सी 50", "ऊस रस 20 का पिया". So is money that a person has given to the user or got from them: "Neha gave me 300", "नेहा ने 300 दिए", "Neha paid 300" once the bill is in the book, or "Neha paid her part", "Neha gave me her share". So is a debt that says nothing about a bill: "Neha owes me 300".
  - "entry": something else in the book that is not a bill has to change or go: "the rickshaw was 50", "delete the tea".
  - "question": every question, also one about a bill: "how much was the lassi?", "what does Neha owe me for the dinner?".
  - "other": anything else, also what will happen another time ("next time Neha will pay") and how the food was.
- bill: for "bill", the number of the bill. If they name the shop, the day, the total or a thing, take the bill that has it, whichever is on the screen. A thing is the same in every language and spelling ("पाव" is Pav), but not another thing: Roti is not Naan. If no bill has the thing they name, and it isn't missing from one, that part is "entry" and not "bill". If they name nothing that tells them apart, take the one ${onScreen ? "on their screen" : "talked about just before, else Bill 1"}. Else null.
A sentence that names nothing, like "no, 600" or "make it 800", is about what was said and written just before it, which may be a payment. What Mudra has taken back is still what they talk about.${before(talk)}${onScreen ? now(bills[0]!) : ""}`;

/** The photo may have come after all of that talk, so this comes last. */
function now({ bill, split, id }: Known): string {
  const open = stillOpen(bill, split);
  return `\n\nNow Bill 1 (${bill.shop}) is on their screen${id ? "" : `, and Mudra waits for an answer to "${open ?? "Who paid?"}"`}. "It", "all", "the rest", or who shared or paid without another name for the bill, means Bill 1.`;
}

/** Checks the reply. Words that were not said, or a bill that isn't there, make the whole sentence one part. */
export function sorted(raw: unknown, said: string, bills: Known[], onScreen = false): Sorted {
  const list = Array.isArray((raw as { parts?: unknown } | null)?.parts) ? ((raw as { parts: unknown[] }).parts as (Record<string, unknown> | null)[]) : [];
  const parts = list.flatMap((p) => {
    const words = asText(p?.words, 1000);
    if (!words) return [];
    // "বিরিয়ানি" is quoted from "বিরিয়ানিটা": the ending may be missing.
    const quoted = (v: unknown) => { const quote = bare(asText(v) ?? ""); return quote && ` ${bare(words)}`.includes(` ${quote}`) ? quote : null; };
    const [thing, names, price, sign] = [quoted(p!.thing), quoted(p!.names_bill), quoted(p!.price), quoted(p!.sign)];
    const about = asText(p!.about);
    // "Maggi 28" names a thing and a price, and nothing that ties them to a bill. So it is a new one.
    const money = price && !thing?.includes(price) ? price : digits(bare(words).replace(thing ?? "", " ")).match(/\d+/)?.[0];
    const isNew = !!thing && !names && !!money && (!sign || !/\p{L}/u.test(sign) || sign === thing);
    return [{ words, about, thing, names: thing ?? names, price, bill: about === "bill" && !isNew ? bills[(asNumber(p!.bill) ?? 1) - 1] ?? bills[0]! : null }];
  });
  // Without a price nothing new was bought. So a piece of a sentence that was cut too small is about the bill they talk of.
  // So is a thing that somebody had. "Neha paid" is too, until that bill is in the book. From then on it means that she paid her part back.
  const talked = parts.find((p) => p.bill)?.bill ?? (onScreen ? bills[0]! : null);
  for (const [i, p] of parts.entries()) {
    const before = parts[i - 1];
    if (!p.bill && !p.price && (p.about === "other" || (p.about === "payment" && (!talked?.id || p.thing)))) p.bill = talked;
    // "Lunch 400 yesterday, half is Neha's": what doesn't say which thing it means is about the thing before it.
    else if (p.bill && !p.names && before && !before.bill && before.price) p.bill = null;
  }
  const whole = ` ${bare(said)} `;
  const all = new Set(parts.map((p) => p.bill));
  if (!parts.length) return { bills: [], others: said };
  // One thing, or a cut that lost or changed some words: nothing may get lost.
  const lost = parts.reduce((left, p) => left - bare(p.words).split(" ").length, bare(said).split(" ").length);
  if (all.size === 1 || lost > 3 || parts.some((p) => !whole.includes(` ${bare(p.words)} `))) {
    const { bill } = parts[0]!;
    return all.size === 1 && bill ? { bills: [{ bill, words: said }], others: null } : { bills: [], others: said };
  }
  const about = (bill: Known | null) => parts.filter((p) => p.bill === bill).map((p) => p.words).join(", ") || null;
  return { bills: [...all].flatMap((bill) => (bill ? [{ bill, words: about(bill)! }] : [])), others: about(null), ...(parts.some((p) => !p.bill && !p.price) && { after: true }) };
}

/** The bill on the screen comes first. */
export async function sort(
  key: string, said: string, bills: Known[], onScreen: boolean, entries: Entry[], today: string, talk: Turn[], engine: Engine = DEFAULT_ENGINE,
): Promise<Sorted> {
  const reply = await chat(key, {
    ...engine, max_tokens: 1000,
    messages: [{ role: "system", content: prompt(bills, onScreen, entries, today, talk) }, { role: "user", content: said }],
    response_format: { type: "json_schema", json_schema: { name: "parts", strict: true, schema: SCHEMA } },
  });
  return sorted(JSON.parse(reply.content ?? "null"), said, bills, onScreen);
}

import { addDays, isDay } from "./ledger.ts";
import { CATEGORIES, toPaise } from "./money.ts";
import { chat, extract } from "./sarvam.ts";
import { addsUp, fitsExactly, type Bill, type BillLine, sumOf } from "./split.ts";
import { asCategory, asNumber, asText, digits, nullable, object, text } from "./understand.ts";

// A model that turns ೩೭೦ into a number in its head gets it wrong now and then. Copying is exact, and code does the rest.
const COPY = "copied exactly as printed, in the same script and digits";
const ASKED = {
  shows: "What the photo shows. A bill or receipt for things that were bought is a bill. A screen that says money was sent or paid is a payment. A menu or price list has prices but no total to pay",
  currency: "The currency sign or code printed beside the amounts, copied exactly, like ₹, Rs, INR, $, USD or AED. Null if none is printed",
  shop: "Name of the shop or restaurant, in English letters. Null if none is printed",
  // Spelling it in English letters fails now and then. Copying it doesn't.
  heading: "The name of the shop, restaurant or payee, exactly as printed at the top. Null if none is printed",
  category: `What was bought, as one of: ${CATEGORIES.join(", ")}. A restaurant or tea stall is food, a supermarket is groceries, fuel is transport, medicines are health`,
  date: "Date of the bill, copied exactly as printed. Null if none is printed",
  total: `Final amount to pay, with tax, charges, discount and round off, ${COPY}. Null if this is not a bill or a payment`,
  lines: "Every thing that was bought, one row each. Leave out subtotal, total, tax, GST, service charge, discount, round off and how it was paid. Empty if no things are listed",
  charges: "Every printed row between the things and the final amount that changes it: tax, GST, service charge, delivery, tip, round off, discount. Leave out subtotal and total. Empty if none is printed",
  charge_name: "The name of that row, as printed, in English letters",
  charge: `The amount of that row, ${COPY}, with its minus sign if it has one`,
  name: "What it is, in English letters",
  count: `How many, ${COPY}. 1 if not printed`,
  amount: `The amount for the whole row, ${COPY}: the last amount in it, not the rate for one`,
};

const SHOWS = ["bill", "payment", "menu or price list", "something else"];
const plain = (type: string, description: string) => ({ type, description });
/** Document AI's own kind of schema. It has no "or null". */
const PAGE = {
  type: "object",
  properties: {
    shows: { ...plain("string", ASKED.shows), enum: SHOWS },
    currency: plain("string", ASKED.currency),
    shop: plain("string", ASKED.shop),
    heading: plain("string", ASKED.heading),
    category: { ...plain("string", ASKED.category), enum: CATEGORIES },
    date: plain("string", ASKED.date),
    total: plain("string", ASKED.total),
    lines: {
      type: "array", description: ASKED.lines,
      items: { type: "object", properties: { name: plain("string", ASKED.name), count: plain("string", ASKED.count), amount: plain("string", ASKED.amount) } },
    },
    charges: {
      type: "array", description: ASKED.charges,
      items: { type: "object", properties: { name: plain("string", ASKED.charge_name), amount: plain("string", ASKED.charge) } },
    },
  },
};
const REPLY = object({
  shows: { type: "string", enum: SHOWS }, currency: nullable(text),
  shop: nullable(text), heading: nullable(text), category: { type: "string", enum: CATEGORIES }, date: nullable(text), total: nullable(text),
  lines: { type: "array", items: object({ name: text, count: text, amount: text }) },
  charges: { type: "array", items: object({ name: text, amount: text }) },
});

/** Rows that belong to the whole bill and not to anyone's plate. */
const NOT_A_THING = /\b(?:[csi]?gst|tax(?:es)?|vat|cess|service ch\w*|round\w* ?off|(?:sub|grand|net)? ?total|discount|you saved|amount (?:due|paid|payable)|cash|change|upi)\b/i;
const MOST_LINES = 60;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** "21:10", "5.14 pm", "10 pm". */
export const TIME = /\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]\.?m\b\.?)?|\d{1,2}(?:\.\d{2})?\s*[ap]\.?m\b\.?/gi;
const DATES = [
  /(?<y>\d{4})[-/.](?<m>\d{1,2})[-/.](?<d>\d{1,2})(?!\d)/g,
  /(?<!\d)(?<d>\d{1,2})\s*[-/., ]?\s*(?<m>[a-z]{3})[a-z]*\s*(?:[-/., ']*\s*(?<y>\d{4}|\d{2})(?!\d))?/gi,
  /(?<m>[a-z]{3})[a-z]*\.? (?<d>\d{1,2}),? (?<y>\d{4})/gi,
  /(?<!\d)(?<d>\d{1,2})\s*[-/.]\s*(?<m>\d{1,2})(?:\s*[-/.]\s*(?<y>\d{4}|\d{2}))?(?!\d)/g,
  /(?<!\d)(?<d>\d{2})(?<m>\d{2})(?<y>20\d{2})(?!\d)/g,
];
/** The months as they are written in the other ten languages, like "डिसेंबर". */
const NATIVE = new Map(["hi", "mr", "bn", "gu", "kn", "ml", "or", "pa", "ta", "te"].flatMap((language) =>
  (["long", "short"] as const).flatMap((month) => MONTHS.map((name, i): [string, string] =>
    [new Intl.DateTimeFormat(`${language}-IN`, { month, timeZone: "UTC" }).format(Date.UTC(2026, i, 1)).normalize("NFKC").replace(/\.$/, ""), name]))));
/** The day on an Indian bill, where 05/12/26 is the fifth of December. null when it can't be right. */
export function billDay(printed: string | null, today: string): string | null {
  const text = digits(printed ?? "").replace(TIME, " ").replace(/(\d)(?:st|nd|rd|th)\b/gi, "$1")
    .replace(/[\p{L}\p{M}\u200c\u200d]+/gu, (word) => NATIVE.get(word) ?? word);
  for (const { groups } of DATES.flatMap((form) => [...text.matchAll(form)])) {
    const { y, m = "", d } = groups!;
    let [month, date] = [/^\d/.test(m) ? Number(m) : MONTHS.indexOf(m.toLowerCase()) + 1, Number(d)];
    // 12/25/26 can only be the American way round.
    if (month > 12 && date <= 12) [month, date] = [date, month];
    const on = (year: number) => `${year}-${String(month).padStart(2, "0")}-${String(date).padStart(2, "0")}`;
    const now = Number(today.slice(0, 4));
    const year = y ? Number(y) + (y.length === 2 ? 2000 : 0) : on(now) > today ? now - 1 : now;
    if (!isDay(on(year)) || on(year) > today) continue;
    // Hardly anybody takes a photo of a bill from years ago. A misread year is far more common.
    if (on(year) >= addDays(today, -400)) return on(year);
    return [now, now - 1].map(on).find((day) => isDay(day) && day <= today) ?? null;
  }
  return null;
}

/** The number in "₹1,281.00", "Rs.450/-" or "೩೭೦.೦೦". The app sends numbers. */
const numberIn = (v: unknown): number | null =>
  (typeof v === "string" ? asNumber(Number(/\d[\d,]*(?:\.\d+)?|(?<!\p{L})\.\d+/u.exec(digits(v))?.[0].replaceAll(",", "") ?? NaN)) : asNumber(v));

/** Checks what was read. null when the photo shows no bill. */
export function cleanBill(raw: unknown, today: string): Bill | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const lines = (Array.isArray(r.lines) ? (r.lines as (Record<string, unknown> | null)[]) : []).flatMap((l): BillLine[] => {
    const [name, amount, count] = [asText(l?.name), numberIn(l?.amount), numberIn(l?.count)];
    if (!name || !amount || NOT_A_THING.test(name)) return [];
    // 1.245 is kilos of onions, not a number of them.
    return [{ name, amount, count: count && Number.isInteger(count) && count <= 100 ? count : 1 }];
  }).slice(0, MOST_LINES);
  const total = numberIn(r.total) || sumOf(lines) / 100;
  if (!total) return null;
  return {
    shop: asText(r.shop) ?? asText(r.heading) ?? "Bill", category: asCategory(r.category) ?? "other",
    day: billDay(asText(r.date), today) ?? today, lines, total,
    charges: typeof r.charges === "number" && Number.isFinite(r.charges) ? r.charges : null,
  };
}

/** "THE BLUE DOOR KITCHEN" as people write it. Words with hardly a vowel, like HP, KFC and MSEDCL, stay as they are. */
const calm = (name: string) => (/\p{Ll}/u.test(name) ? name
  : name.replace(/\p{L}+/gu, (w) => ((w.match(/[AEIOUY]/g) ?? []).length / w.length >= 0.2 && w.length > 1 ? w[0] + w.slice(1).toLowerCase() : w)));

/** Paise that a printed row adds to the bill. A discount takes them away. */
const added = (c: { name?: unknown; amount?: unknown } | null) => {
  const [name, amount] = [asText(c?.name) ?? "", toPaise(numberIn(String(c?.amount)) ?? 0)];
  return /discount|saved|coupon|offer|promo|less\b/i.test(name) || /[-−–(]\s*(?:₹|rs\.?)?\s*[\d.]/i.test(digits(String(c?.amount))) ? -amount : amount;
};

/** Signs and codes of any money but the rupee. */
const FOREIGN = new Set(Intl.supportedValuesOf("currency").filter((code) => code !== "INR"));
const isForeign = (sign: string) => /(?![₹₨৲৳૱௹])\p{Sc}/u.test(sign) || (sign.toUpperCase().match(/[A-Z]+/g) ?? []).some((code) => FOREIGN.has(code));

/** What a photo shows, or why it can't go in the book. */
export function fromPhoto(raw: unknown, today: string): Bill | "no bill" | "not rupees" {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (r.shows === "menu or price list" || r.shows === "something else") return "no bill";
  const read = cleanBill(raw, today);
  if (!read) return "no bill";
  const charges = (Array.isArray(r.charges) ? r.charges : []).reduce((sum: number, c) => sum + added(c), 0) / 100;
  const bill: Bill = { ...read, charges, shop: calm(read.shop), lines: read.lines.map((l) => ({ ...l, name: calm(l.name) })) };
  if (isForeign(asText(r.currency) ?? "")) return "not rupees";
  // Some bills only print the price of one. The rows are multiplied when that, with the printed tax, gives the total to the rupee.
  // Anything less sure stays as it was printed, and the page says that it doesn't add up.
  const whole = { ...bill, lines: bill.lines.map((l) => ({ ...l, amount: toPaise(l.amount * l.count) / 100 })) };
  return !addsUp(bill) && addsUp(whole) ? whole : bill;
}

/** A model can also make up rows that fit together. So the second reading only counts when both saw the same total, or the same rows. */
export function better(first: Bill, other: Bill | string): Bill {
  if (typeof other === "string" || !other.lines.length) return first;
  const agree = other.total === first.total || sumOf(other.lines) === sumOf(first.lines);
  return agree && (addsUp(first) ? fitsExactly(other) : addsUp(other)) ? other : first;
}

/** Document AI reads the photo. A model that can see steps in when it is busy, or when its rows don't give the total. */
export async function readBill(key: string, photo: Blob, today: string): Promise<Bill | "no bill" | "not rupees"> {
  const first = await extract(key, photo, PAGE).then((raw) => fromPhoto(raw, today)).catch((error: unknown) => {
    console.warn("using the backup reader", error);
    return null;
  });
  // With a tax that isn't in the total, the total may be the one before tax.
  if (typeof first === "string" || (first && (fitsExactly(first) || !first.lines.length))) return first;
  const second = look(key, photo).then((raw) => fromPhoto(raw, today));
  if (!first) return second;
  const other = await second.catch(() => "no bill" as const);
  return better(first, other);
}

export async function look(key: string, photo: Blob): Promise<unknown> {
  const bytes = new Uint8Array(await photo.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 32_768) binary += String.fromCharCode(...bytes.subarray(i, i + 32_768));
  const reply = await chat(key, {
    model: "gemma4", reasoning_effort: "none", max_tokens: 3000,
    messages: [{
      role: "user",
      content: [
        { type: "text", text: `Read this bill.\n${Object.entries(ASKED).map(([name, what]) => `- ${name}: ${what}.`).join("\n")}` },
        { type: "image_url", image_url: { url: `data:${photo.type || "image/jpeg"};base64,${btoa(binary)}` } },
      ],
    }],
    response_format: { type: "json_schema", json_schema: { name: "bill", strict: true, schema: REPLY } },
  });
  return JSON.parse(reply.content ?? "null");
}

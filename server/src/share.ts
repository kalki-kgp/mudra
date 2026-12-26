import { addDays } from "./ledger.ts";
import { TIME } from "./bill.ts";
import { CATEGORIES, UNNAMED } from "./money.ts";
import { chat, oneWay } from "./sarvam.ts";
import { extras, leftOver, ME, nobody, same, SOMEONE, stillOpen, type Bill, type Eater, type Split } from "./split.ts";
import type { Turn } from "./talk.ts";
import {
  asCategory, asHeads, asName, asNumber, asText, bare, before, DAY, dated, daysAgo, digits, integer, nullable, number, object, orBackup, text, type Engine,
} from "./understand.ts";

const EATERS = { type: "array", items: object({ name: text, pieces: nullable(number) }) };
const SCHEMA = object({
  about_bill: { type: "boolean" },
  people: { type: "array", items: object({ name: text, word: text }) },
  my_word: nullable(text),
  things: { type: "array", items: object({ word: text, line: integer }) },
  payer: nullable(text),
  paid: { type: "array", items: object({ name: text, rupees: nullable(number) }) },
  instead: { type: "array", items: object({ was: text, now: nullable(text) }) },
  joins: { type: "array", items: text },
  lines: { type: "array", items: object({ line: integer, who: EATERS, as_well: { type: "boolean" }, heads: nullable(integer) }) },
  except: { type: "array", items: integer },
  rest: nullable({ type: "array", items: text }),
  rest_shared: { type: "boolean" },
  whole_bill: { type: "boolean" },
  heads: nullable(integer),
  amounts: { type: "array", items: object({ name: text, rupees: number }) },
  parts: { type: "array", items: object({ name: text, line: nullable(integer), part: number, of: number }) },
  fix: nullable(object({
    total: nullable(number),
    shop: nullable(text),
    category: nullable({ type: "string", enum: CATEGORIES }),
    day: DAY,
    lines: { type: "array", items: object({ line: nullable(integer), name: nullable(text), count: nullable(integer), rupees: nullable(number), remove: { type: "boolean" } }) },
  })),
});

function prompt(bill: Bill, split: Split, people: string[], today: string, talk: Turn[]): string {
  const rows = bill.lines.length ? bill.lines : [{ name: "the whole bill", count: 1, amount: bill.total }];
  const here = [ME, ...onBill(split.who)].join(", ");
  const sofar = (who: Eater[]) => who.map((e) => (e.pieces ? `${e.name} ${e.pieces}` : e.name)).join(", ") || "nobody yet";
  return `The user has a bill from ${bill.shop} in front of them and says who had what. You only label what they say. Code does every sum. Today is ${dated(today)}.

The bill, of ${dated(bill.day)}:
${rows.map((l, i) => `${i + 1}. ${l.name}, ${l.count} for ₹${l.amount}. Had by: ${sofar(split.who[i] ?? [])}`).join("\n")}
Total ₹${bill.total}. Paid by: ${split.payer ?? ME}${split.fixed.map((f) => `\n${f.name} pays ₹${f.amount}`).join("")}
Sharing it so far: ${here}
Mudra has just asked: "${stillOpen(bill, split) ?? "nothing"}" A bare name, or "me", answers that question.
People in their book, only to spell a name right. Never add one of them who is not named now: ${people.join(", ") || "none"}

- about_bill: true for who had something, who shares it, how many they were, who paid this bill, what somebody owes or will give for it ("Rahul will give me 1000, the rest is mine", "Rahul owes me half"), and for anything on this bill that is wrong or should be called something else. false for everything else: every question, also one about this bill ("how much was the biryani?"), a purchase, somebody who has paid them back ("Rahul paid his part", "Rahul gave me his share"), and every other payment. "Rahul paid" or "Rahul paid the bill" says who paid the shop, so it is true. So does "Neha paid for Tuesday's lunch", without an amount, when this bill is of that day. A payment that comes with its own amount or with another day than this bill is another payment, even if it is a dinner too or is shared with the same person: "yesterday's dinner was 1200, half is Rahul's", "I paid 90 for chai", "auto 80". But a bare "no, 1000" right after they said what someone pays on this bill is about the bill. What will happen another time ("next time Rahul will pay"), and how the food or the place was ("the paneer was awful"), is false. Taking something out of their book ("delete the last one", "delete it", "वो हटा दो") is false too: remove in fix is only for a line of the bill that they name.
- people: everybody but the user who is named in this sentence, and for each the one word of the sentence that names them, copied exactly, like "राहुलची" for Rahul. Family words are names: "my wife" is "Wife", "माझा भाऊ" is "Brother", "आई" is "Aai". With a name behind it, only the name counts: "my cousin Rohan" is one person, "Rohan". Friends, guests or others without a name are nobody's name: call them "${UNNAMED}", never someone from the book. "Everyone", "all of us", "सबने" and "सगळ्यांनी" are no friends without a name: they are ${ME} and everybody named in this sentence or on the bill, so give all of those names. Whoever a thing "was of" is a person, also when they are not in the book and when their name is an ordinary word too: in "चहा आशाचा होता" it is "Asha", not hope. [] if nobody is named.
- my_word: the word of this sentence that means the user, copied exactly, like "I", "mine", "we", "us", "माझं", "आम्ही" or "हमने". null if there is none, as in "Priya had some too".
- things: every word of the sentence that means something on the bill, or a kind of thing on it, copied exactly, with the number of its line. Say the names of the dishes aloud: the word is often the same one in another script, like "सोडा" for Lime Soda, "नान" for Butter Naan or "ড্রিঙ্কস" for the drinks. One for each line it means. [] if they name nothing on it. A word for the bill as a whole, like "the light bill", "the petrol" or "the medicines", is no thing: then it is about the whole bill, so use rest. Every line in things must also be in lines, unless the bill itself is wrong there.
- The user is "${ME}": I, me, mine, मी, माझं, मैं, मेरा, నేను, நான் and so on. "We", "us" and "all of us" mean ${ME} and everyone who shares it so far or is named now, and nobody else.
- "${SOMEONE}" on a line is a person they have not named yet. When they name who it was, give rest with ${ME} and the names.
- instead: only when they had the wrong person: "Rahul didn't come, it was Amit" is was "Rahul", now "Amit". "Rahul wasn't there" is was "Rahul", now null. Else [].
- joins: people who were there as well, or had some as well, next to whoever shares the whole bill already: "Rahul was there too", "राहुल भी था", "सागर पण होता". [] for "one of them was Amit", which only names a friend, and when they name a line.
- lines: each line of the bill they name, by its number, with everybody who had it. They may use another word or language for it, like "रोटी" or "bread" for Butter Naan. If they name a kind of thing, like "the drinks", that is every line of that kind. When they correct a line, give all who had it now. as_well: true if these people had some next to whoever had it before: "Priya had some of the biryani too", "प्रियाने पण बिर्याणी खाल्ली". false when they say whose it was: "the dal was Rahul's too", "the rice was mine too" and "दाल भी राहुल की थी" name one more thing that was only his or mine. heads: how many shared that one line, the user too, if they said a number: 2 for "the soda was shared by the two of us". Else null.
- pieces: how many that one had, only if they said it: "one roti was mine, three Rahul's" is 1 and 3. Else null.
- except: the numbers of the lines that they leave out without saying whose they are, like the naan in "everything was mine except the naan". Else [].
- rest: who shares every line they did not name. ["${ME}", "Rahul"] for "the rest we shared" with Rahul, for "split it equally with Rahul", for "half is Rahul's" and for "we were four, me, Rahul and two others". ["${ME}"] for "the rest is mine", "it was all mine" and when they paid for everyone as a treat ("I treated everyone", "मेरी तरफ से party थी", "माझ्याकडून treat"). ["${UNNAMED}"] for "my friends had the rest". null if they said nothing about the rest.
- rest_shared: true if the user shared the rest with others: "we shared the rest", "half and half", "आम्ही share केलं", "हमने आधा-आधा किया", also when they don't say who the others were. false for "the rest is mine", "my friends had the rest" and "Rahul had those".
- whole_bill: true if rest is for the whole bill, also for lines somebody already had: "split it all equally", "I treated everyone". false for "the rest", "those" and "the others".
- heads: how many people share the rest, or the whole bill, the user too, if they said a number: "we were four", "no, three", "make it 3 people", "नाही, पाच". 2 for "with a friend". Else null. A number that is about one line goes in heads of that line.
- amounts: only if they said in rupees what someone pays, like "Rahul's part is 300". Never one you worked out. "No, 1000" corrects the amount said just before. "Rahul will give me 1000" and "Rahul pays 1000" are amounts too.
- parts: only for a percentage, a fraction other than an equal split, or a comparison, one for each person it is about. "I had 40% and Rahul 60%" is ${ME} 40 of 100 and Rahul 60 of 100. "Two thirds is Rahul's" is Rahul 2 of 3. "Rahul had twice as much as me" is Rahul 2 of 3 and ${ME} 1 of 3. line is null when it is about the whole bill. Then leave rest null. Else [].
- paid: only when more than one person paid the shop, each with the rupees they gave: "Rahul paid 1000 and I paid 1800", "Rahul paid 800 at the counter and I paid the rest" (rupees of ${ME} is null). Else [].
- payer: who paid the shop, if they said that someone else did. "${ME}" if they say that they paid it themselves. null if they said nothing about it.
- fix: only if something on the bill itself has to change, and in it only what they said: the total ("the total was 1300"), shop for another name ("call it Team dinner"), category ("put it under entertainment"), the day ("it was yesterday"), lines for a line with another name, number of pieces or price, for one to remove, or with line null for one that is missing. "We had one more soda, 120" is one that is missing: line null, count 1, rupees 120. rupees is for the whole line. Else null.
- Names in English letters. Use the spelling from their book when it is the same person.${before(talk)}`;
}

/** What one more sentence made of the bill and of who had what. */
export interface Read {
  bill: Bill;
  split: Split;
  /** What Mudra has to ask or say before it can go on. */
  ask?: string;
  /** They said who paid, which changes nothing when it was the user. */
  paid?: boolean;
}
const TWO_PAID = "Mudra can't split a bill that two people paid at the shop yet. Who paid most of it?";

/** null when the sentence was not about the bill. */
export async function whoHad(
  key: string, said: string, bill: Bill, split: Split, people: string[], today: string, talk: Turn[] = [], whole = said,
): Promise<Read | null> {
  return orBackup(async (engine: Engine) => {
    const reply = await chat(key, {
      ...engine, max_tokens: 2000,
      messages: [{ role: "system", content: prompt(bill, split, people, today, talk) + (whole === said ? "" : partOf(whole)) }, { role: "user", content: said }],
      response_format: { type: "json_schema", json_schema: { name: "split", strict: true, schema: SCHEMA } },
    });
    return understood(JSON.parse(reply.content ?? "null"), said, bill, split, today, whole);
  });
}

/** "Rahul paid 500 back, and the naan was his too": who "his" is stands in the other part. */
const partOf = (whole: string) => `\n\nThe sentence of the user is one part of "${whole}". Look there for who "he", "his" or "uska" is. Somebody else writes down what the other part says.`;

/** Parents are left out: "आई प्रिया आणि मी" is two people. */
const KIN = /^(?:wife|husband|brother|sister|cousin|son|daughter|nephew|niece|uncle|aunt|aunty|roommate|colleague|friend)$/i;

/** "My brother Sagar" is one person. The model sometimes makes two of them, and then each pays a part. */
function oneOfTwo(r: Record<string, unknown>, said: string): Record<string, unknown> {
  const text = ` ${oneWay(said).toLowerCase().replace(/\s+/g, " ")} `;
  const all = (Array.isArray(r.people) ? (r.people as ({ name?: unknown; word?: unknown } | null)[]) : [])
    .flatMap((p) => { const [name, word] = [asName(p?.name), bare(asText(p?.word) ?? "")]; return name && word ? [{ name, word }] : []; });
  const names = new Map<string, string>();
  for (const kin of all.filter((p) => KIN.test(p.name))) {
    // Nothing stands between the two words, not even a comma.
    const who = all.find((p) => !KIN.test(p.name) && (p.word === kin.word || text.includes(` ${kin.word.split(" ").at(-1)} ${p.word.split(" ")[0]}`)));
    if (who) names.set(kin.name.toLowerCase(), who.name);
  }
  if (!names.size) return r;
  const renamed = (v: unknown): unknown =>
    typeof v === "string" ? names.get(v.toLowerCase()) ?? v
      : Array.isArray(v) ? v.map(renamed)
      : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([field, x]) => [field, field === "word" ? x : renamed(x)])) : v;
  const { people, fix, ...rest } = r;
  return { ...(renamed(rest) as Record<string, unknown>), fix, people: all.filter((p) => !names.has(p.name.toLowerCase())) };
}

/** Every number in the reply, wherever it is. */
const numbersIn = (v: unknown): number[] =>
  typeof v === "number" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(numbersIn) : [];

/** Checks the reply against the sentence. The model may only use names and numbers that were said. */
export function understood(raw: unknown, said: string, bill: Bill, was: Split, today: string, whole = said): Read | null {
  const r = oneOfTwo((raw ?? {}) as Record<string, unknown>, whole);
  if (r.about_bill === false) return null;
  // "Dinner was 1200" next to a bill of 2,800: a number that nothing accounts for belongs to another payment.
  const inText = (text: string) => [...digits(text).replace(/(\d),(?=\d)/g, "$1").matchAll(/\d+(?:\.\d+)?/g)].map(Number);
  // "Dolo 650" is a name.
  const known = new Set([...numbersIn(r), ...numbersIn(bill), ...numbersIn(was), ...inText([bill.shop, ...bill.lines.map((l) => l.name)].join(" "))]);
  const stray = inText(digits(said).replace(TIME, " ")).filter((n) => n > 12 && !known.has(n));
  const mended = mend(r.fix, bill, was, today);
  // "There was a 100 discount, so the total was 2700", and "2000 by card and 800 in cash".
  const explained = mended.bill !== bill || stray.reduce((sum, n) => sum + n, 0) === bill.total;
  if (stray.length && !explained) return /[%٪]/.test(said) ? { bill, split: was } : null;
  const paid = (Array.isArray(r.paid) ? (r.paid as ({ name?: unknown; rupees?: unknown } | null)[]) : []).flatMap((p) => {
    const [who] = eater(p?.name);
    return who ? [{ name: who.name, rupees: asNumber(p?.rupees) }] : [];
  });
  let ask: string | undefined;
  if (paid.some((p) => p.name !== ME)) {
    const gave = paid.reduce((sum, p) => sum + (p.rupees ?? 0), 0);
    // "Rahul pays 1000 and I pay 1000" doesn't reach the total, so it is what they will pay, not what the shop got.
    if (paid.length > 1 && gave < mended.bill.total && paid.every((p) => p.rupees)) r.amounts = paid;
    else if (paid.length === 1 && (paid[0]!.rupees ?? mended.bill.total) >= mended.bill.total) r.payer ??= paid[0]!.name;
    else {
      // Who had what still counts. Only what each one gave the shop is not a part of the bill.
      ask = TWO_PAID;
      r.payer = null;
      if (Array.isArray(r.amounts)) r.amounts = (r.amounts as ({ rupees?: unknown } | null)[]).filter((a) => !paid.some((p) => p.rupees !== null && p.rupees === asNumber(a?.rupees)));
    }
  }

  const words = ` ${bare(whole)} `;
  const quotes = (Array.isArray(r.people) ? (r.people as ({ name?: unknown; word?: unknown } | null)[]) : [])
    .flatMap((p) => { const [name, word] = [asName(p?.name), bare(asText(p?.word) ?? "")]; return name && word ? [{ name, word }] : []; });
  // One word can't name two people: "my friends" is not Rahul, Priya and Amit.
  const named = quotes.filter((q) => words.includes(q.word) && !quotes.some((o) => o.word === q.word && !same(o.name, q.name))).map((q) => q.name);
  // "My wife": the word itself is the name.
  named.push(...namesIn(r).filter((name) => words.includes(` ${bare(name)} `)));
  // "Priya had some of it too": she joins whoever had it, and that is not the user unless they say so.
  const me = bare(asText(r.my_word) ?? "");
  if (!me || !words.includes(me)) {
    r.lines = (Array.isArray(r.lines) ? (r.lines as ({ line?: unknown; who?: unknown } | null)[]) : []).map((l) => {
      const had = mended.split.who[(asNumber(l?.line) ?? 0) - 1] ?? [];
      return !Array.isArray(l?.who) || !had.length || had.some((e) => e.name === ME) ? l
        : { ...l, who: (l.who as ({ name?: unknown } | null)[]).filter((e) => eater(e?.name)[0]?.name !== ME) };
    });
  }
  // The model leaves out the others half of the time, so the code puts them back.
  r.lines = (Array.isArray(r.lines) ? (r.lines as ({ line?: unknown; who?: unknown; as_well?: unknown } | null)[]) : []).map((l) => {
    const had = mended.split.who[(asNumber(l?.line) ?? 0) - 1] ?? [];
    const now = (Array.isArray(l?.who) ? (l.who as ({ name?: unknown } | null)[]) : []).filter((e) => asName(e?.name));
    return l?.as_well !== true || !now.length ? l
      : { ...l, who: [...had.filter((e) => !now.some((n) => same(eater(n!.name)[0]?.name ?? "", e.name))).map((e) => ({ ...e, pieces: null })), ...now] };
  });
  // "The puranpoli was only Rahul's" takes nobody off the whole bill. Whoever wasn't there at all has to be named.
  r.instead = (Array.isArray(r.instead) ? (r.instead as ({ was?: unknown; now?: unknown } | null)[]) : []).filter((s) => {
    const [from] = eater(s?.was);
    return asName(s?.now) || (from?.name === ME ? !(Array.isArray(r.lines) && r.lines.length) : named.some((name) => from && same(name, from.name)));
  });
  // Only names, like "Rahul" or "राहुल और प्रिया", or "Priya will pay" after "Who pays the other ₹800?", answer what Mudra has just asked. What was settled before stays.
  // "Rahul paid", "not Rahul" and "Rahul 500" say something else.
  const names = new Set(named.map((name) => name.toLowerCase())).size;
  const more = [r.instead, r.amounts, r.parts].some((list) => Array.isArray(list) && list.length) || r.fix || asName(r.payer);
  if (names && bare(said).split(" ").length <= names * (leftOver(bill, was) ? 4 : 2) && !more && stillOpen(bill, was)) {
    [r.whole_bill, r.heads] = [false, null];
    if (!(Array.isArray(r.rest) && r.rest.length) && !(Array.isArray(r.lines) && r.lines.length))
      r.rest = /(?:^| )(?:me|i|मैं|मी|मैंने|আমি|હું|ನಾನು|ഞാൻ|ମୁଁ|ਮੈਂ|நான்|నేను)(?: |$)/iu.test(words.trim()) ? [ME, ...named] : named;
  }
  // "Half and half": the one other person has a name, so Mudra asks for it, once.
  if (asHeads(r.heads) === 2 && r.rest_shared === true && !quotes.length && !onBill(was.who).length && !was.who.some((who) => who.some(nameless))) r.heads = null;
  // "Rahul was there too": he shares whatever was shared, or else everything.
  // While somebody on the bill has no name yet, he is one of them. How many they were has been said before.
  const unknown = mended.split.who.some((who) => who.some(nameless));
  const joins = unknown ? [] : (Array.isArray(r.joins) ? r.joins : []).flatMap((n) => eater(n)).filter((e) => named.some((name) => same(name, e.name)) && !onBill(was.who).some((had) => same(had, e.name)));
  if (joins.length && !more && ![r.lines, r.rest].some((list) => Array.isArray(list) && list.length) && mended.split.who.every((who) => who.length)) {
    const some = mended.split.who.some((who) => who.length > 1);
    return { bill: mended.bill, split: { ...mended.split, who: mended.split.who.map((who) => (some && who.length < 2 ? who : [...who, ...joins])) } };
  }
  if (joins.length && !(Array.isArray(r.rest) && r.rest.length)) r.rest = [ME, ...joins.map((e) => e.name)];
  // "The friend was Sagar" says nothing else, so it gives a name to somebody on the bill who has none.
  const fresh = once(plain(named)).filter((e) => e.name !== ME && !nameless(e) && !onBill(was.who).some((had) => same(had, e.name))).map((e) => e.name);
  const empty = [r.lines, r.rest].every((list) => !Array.isArray(list) || !list.length) && !more && !r.whole_bill && !asHeads(r.heads);
  if (empty && fresh.length && unknown) {
    const who = mended.split.who.map((all) => callThem(all, fresh));
    return { bill: mended.bill, split: { ...mended.split, who } };
  }
  const split = merge(r, mended.bill, mended.split, [...named, ...onBill(was.who), ...(was.payer ? [was.payer] : []), ...was.fixed.map((f) => f.name)]);
  return { bill: mended.bill, split: split ?? mended.split, ...(ask && { ask }), ...(asName(r.payer) && { paid: true }) };
}

/** Every name in the reply, wherever it is. */
const namesIn = (v: unknown): string[] =>
  !v || typeof v !== "object" ? [] : Object.entries(v).flatMap(([field, x]) => (typeof x === "string" ? (field === "word" || !asName(x) ? [] : [asName(x)!]) : namesIn(x)));

/** Changes what the bill itself says. Whoever had a line still had it. */
export function mend(raw: unknown, bill: Bill, split: Split, today: string): Read {
  if (!raw) return { bill, split };
  const f = raw as Record<string, unknown>;
  const ago = daysAgo(f.day, today);
  let rows = bill.lines.map((line, i) => ({ line, who: split.who[i] ?? [] }));
  const gone = new Set<number>();
  for (const l of (Array.isArray(f.lines) ? f.lines : []) as (Record<string, unknown> | null)[]) {
    const [name, count, amount] = [asText(l?.name), asNumber(l?.count), asNumber(l?.rupees)];
    const i = (asNumber(l?.line) ?? 0) - 1;
    if (rows[i] && l?.remove === true) gone.add(i);
    else if (rows[i]) rows[i] = { ...rows[i], line: { name: name ?? rows[i].line.name, count: count || rows[i].line.count, amount: amount || rows[i].line.amount } };
    else if (name && amount && l?.remove !== true) rows.push({ line: { name, count: count || 1, amount }, who: [] });
  }
  rows = rows.filter((_, i) => !gone.has(i));
  // "The petrol was 600" is about the total when there is nothing else on the bill.
  const only = bill.lines.length < 2 && Array.isArray(f.lines) ? asNumber((f.lines as (Record<string, unknown> | null)[]).find((l) => l?.line === 1)?.rupees) : null;
  const total = asNumber(f.total) || (only && Math.round(only * 100 + (bill.lines.length ? extras(bill) : 0)) / 100) || bill.total;
  const next: Bill = {
    shop: asText(f.shop) ?? bill.shop, category: asCategory(f.category) ?? bill.category, day: ago === null ? bill.day : addDays(today, -ago),
    lines: rows.map((r) => r.line), total,
    // With another total, or a line more or less, the printed tax no longer tells whether it adds up.
    charges: total !== bill.total || rows.length !== bill.lines.length ? null : bill.charges,
  };
  // A bill without lines has one place for whoever had it.
  const who = next.lines.length ? rows.map((r) => r.who) : bill.lines.length ? [[]] : split.who;
  if (JSON.stringify(next) === JSON.stringify(bill)) return { bill, split };
  // 60% of another total is another amount.
  const fixed = split.fixed.map((f) => (f.part ? { ...f, amount: Math.round(next.total * f.part) } : f));
  return { bill: next, split: { ...split, who, fixed } };
}

const eater = (raw: unknown, pieces: unknown = null): Eater[] => {
  const name = asName(typeof raw === "string" ? raw.replace(/^my\s+/i, "").replace(/^\p{Ll}/u, (c) => c.toUpperCase()) : raw);
  return name ? [{ name: /^(?:me|i|myself|user|the user)$/i.test(name) ? ME : /^(?:someone|somebody|others?)$/i.test(name) ? SOMEONE : name, pieces: asNumber(pieces) || null }] : [];
};
/** Everyone but the user who had something. */
const onBill = (who: Eater[][]) => once(who.flat()).map((e) => e.name).filter((name) => name !== ME && name !== UNNAMED && name !== SOMEONE);
const once = (who: Eater[]) => who.filter((e, i) => who.findIndex((o) => same(o.name, e.name)) === i);
const nameless = (e: Eater) => e.name === UNNAMED || e.name === SOMEONE;
/** Two friends without a name and "Sagar" leave one without. "Someone" may be more than one. */
const callThem = (who: Eater[], names: string[]): Eater[] => {
  const left = [...names];
  return who.flatMap((e) => (nameless(e) && left.length ? left.splice(0, e.name === SOMEONE ? left.length : 1).map((name) => ({ ...e, name })) : [e]));
};
const plain = (names: string[]): Eater[] => names.map((name) => ({ name, pieces: null }));

/**
 * Puts what was said now on top of what was known. Every field is checked, because a model wrote it.
 * allowed: the names that were said or are on the bill already. Anyone else is somebody without a name.
 */
export function merge(raw: unknown, bill: Bill, before: Split, allowed: string[] | null = null): Split | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const list = <T>(v: unknown) => (Array.isArray(v) ? v : []) as (T | null)[];
  const checked = (all: Eater[]) => once(all.map((e) =>
    (!allowed || [ME, UNNAMED, SOMEONE, ...allowed].some((name) => same(name, e.name)) ? e : { ...e, name: SOMEONE })));
  const one = (name: unknown) => checked(eater(name))[0]?.name ?? null;

  const swaps = list<{ was?: unknown; now?: unknown }>(r.instead).flatMap((s) => {
    const [from, to] = [asName(s?.was), one(s?.now)];
    // "No, the soda was Priya's" is about the soda, not about everything that was mine.
    const oneLine = list<{ who?: unknown }>(r.lines).some((l) => list<{ name?: unknown }>(l?.who).some((e) => to && same(asName(e?.name) ?? "", to)));
    return from && !same(from, to ?? "") && !oneLine ? [{ from, to }] : [];
  });
  const was = swaps.reduce(swap, before);

  const named = new Map<number, Eater[]>();
  let heads = asHeads(r.heads);
  const saysRest = Array.isArray(r.rest) && r.rest.length > 0;
  for (const l of list<{ line?: unknown; who?: unknown; heads?: unknown }>(r.lines)) {
    const i = (asNumber(l?.line) ?? 0) - 1;
    let who = checked(list<{ name?: unknown; pieces?: unknown }>(l?.who).flatMap((e) => eater(e?.name, e?.pieces)));
    // "The soda was shared by the two of us" says nothing about the rest.
    // "Half of the Surf Excel is his too": the other half is mine, when it was mine before.
    const mine = !(was.who[i]?.length && !was.who[i]!.some((e) => e.name === ME)) && !who.some((e) => e.name === ME || e.name === UNNAMED);
    const table = asHeads(l?.heads) ?? (heads && !saysRest && r.rest_shared !== true && who.length < 2 ? heads : null);
    if (table && who.length < table) {
      if (mine) who.unshift(...plain([ME]));
      const others = onBill(was.who).filter((name) => !who.some((e) => same(e.name, name)));
      who.push(...plain(who.length + others.length === table ? others : Array.from({ length: table - who.length }, () => UNNAMED)));
    }
    if (i in was.who && who.length) named.set(i, keepOthers(who, was.who[i]!, bill.lines[i]?.count ?? 1));
  }
  const parts = list<{ name?: unknown; line?: unknown; part?: unknown; of?: unknown }>(r.parts).flatMap((p) => {
    const [name, part, of] = [one(p?.name), asNumber(p?.part), asNumber(p?.of)];
    return name && part && of && part <= of ? [{ name, line: asNumber(p?.line), share: part / of }] : [];
  });
  for (const i of new Set(parts.flatMap((p) => (p.line && p.line - 1 in was.who && bill.lines.length > 1 ? [p.line - 1] : [])))) {
    const here = parts.filter((p) => p.line === i + 1);
    const count = bill.lines[i]!.count;
    const all = here.reduce((sum, p) => sum + p.share, 0);
    // "Rahul had 70% of the biryani": I had what is left.
    named.set(i, [...here.map((p) => ({ name: p.name, pieces: p.share * count })), ...(all < 0.995 && !here.some((p) => p.name === ME) ? plain([ME]) : [])]);
  }
  const ofAll = parts.filter((p) => !p.line || bill.lines.length < 2);

  let rest = Array.isArray(r.rest) && !ofAll.length ? checked(r.rest.flatMap((name) => eater(name))) : [];
  // Names nobody said are left out, as long as somebody was named.
  if (rest.some((e) => e.name !== SOMEONE)) rest = rest.filter((e) => e.name !== SOMEONE);
  if (named.size && heads && !saysRest && r.rest_shared !== true) heads = null;
  // "There were three of us, but Priya only had the dal, so Rahul and I shared the rest": three were at the table, two share.
  const table = once([...plain([ME]), ...rest, ...[...named.values()].flat()]).filter((e) => e.name !== UNNAMED && e.name !== SOMEONE).length;
  if (heads && rest.length && table >= heads && !(r.rest_shared === true && rest.length === 1)) heads = null;
  let fixed: Split["fixed"] = list<{ name?: unknown; rupees?: unknown }>(r.amounts).flatMap((a) => {
    const [name, amount] = [one(a?.name), asNumber(a?.rupees)];
    return name && name !== SOMEONE && amount ? [{ name, amount }] : [];
  });
  let payer = one(r.payer);
  // "Who pays the other ₹800?" "Amit pays it." The shop has its money already.
  if (payer && leftOver(bill, was) && !rest.length && !fixed.length) [rest, payer] = [plain([payer]), null];
  const shared = r.rest_shared === true && !ofAll.length;
  if (r.about_bill === false || !(named.size || rest.length || shared || heads || fixed.length || ofAll.length || payer || swaps.length)) return null;

  const untouched = !rest.length && !named.size && was.who.every((who) => !who.length);
  if (ofAll.length) {
    // "Two thirds is Rahul's". What nobody spoke of is mine, unless I said my own part too.
    const mine = ofAll.find((p) => p.name === ME);
    const theirs = ofAll.filter((p) => p !== mine);
    const all = ofAll.reduce((sum, p) => sum + p.share, 0);
    const whole = Math.abs(all - 1) < 0.005;
    fixed = [...theirs, ...(mine && !whole ? [mine] : [])].map((p) => ({ name: p.name, amount: Math.round(bill.total * p.share), part: p.share }));
    const others = theirs.length ? theirs.map((p) => p.name) : [...onBill(was.who), SOMEONE].slice(0, Math.max(1, onBill(was.who).length));
    rest = plain([ME, ...others]);
  } else if (fixed.length && untouched && !shared && !heads) {
    // "Rahul's part is 300" and nothing more: what is left is mine. "My part is 300": it is not said whose.
    rest = plain(once(plain([ME, ...fixed.map((f) => f.name)])).map((e) => e.name));
    if (rest.length < 2) rest.push(...plain([SOMEONE]));
  }
  // "Amit's part is 200" and nobody else: what is left is mine.
  const isFixed = (name: string) => fixed.some((f) => same(f.name, name));
  if (fixed.length && rest.length && !isFixed(ME) && rest.every((e) => isFixed(e.name))) rest.unshift(...plain([ME]));
  // "Who pays the other ₹800?" "Rahul." Or "Rahul, the 800 too", which comes on top of his 1,000.
  const open = leftOver(bill, was);
  if (open && fixed.length && fixed.reduce((sum, f) => sum + f.amount, 0) === open) {
    rest = plain(fixed.map((f) => f.name));
    fixed = [];
  }
  if (open && rest.length && !fixed.length && !ofAll.length && !named.size && r.whole_bill !== true) {
    const each = Math.floor(open / rest.length);
    fixed = rest.map((e, i) => ({ name: e.name, amount: (was.fixed.find((f) => same(f.name, e.name))?.amount ?? 0) + (i ? each : open - each * (rest.length - 1)) }));
    return { ...was, who: was.who.map((who) => once([...who, ...rest])), fixed: [...was.fixed.filter((f) => !fixed.some((now) => same(now.name, f.name))), ...fixed] };
  }

  if (heads && !rest.some((e) => e.name === ME)) rest.unshift(...plain([ME]));
  if (heads) rest = rest.filter((e) => e.name !== UNNAMED && e.name !== SOMEONE);
  // "The two of us" are the two on the bill. "We were four" without names: the others are friends.
  const others = onBill([...named.values(), ...was.who]).filter((name) => !rest.some((e) => same(e.name, name)));
  if (heads && rest.length + others.length === heads) rest.push(...plain(others));
  // "We shared the rest" is about whoever is on the bill already. If that is nobody, Mudra has to ask.
  if (shared && !heads && rest.filter((e) => e.name !== UNNAMED).length < 2) {
    if (!rest.some((e) => e.name === ME)) rest.unshift(...plain([ME]));
    if (rest.length < 2) rest.push(...plain(others.length ? others : [SOMEONE]));
  }
  // "My friends and I shared it" doesn't say how many they were.
  if (!heads && rest.some((e) => e.name === ME)) rest = rest.map((e) => (e.name === UNNAMED ? { ...e, name: SOMEONE } : e));
  const friends = plain(Array.from({ length: heads ? Math.max(0, heads - rest.length) : 0 }, () => UNNAMED));
  const everything = rest.length > 0 && !named.size && (r.whole_bill === true || ofAll.length > 0);
  const everyone = [...rest, ...friends];
  // "We were four." "No, three." Everybody who shares a line is counted again, once nothing is open.
  const again = heads && !named.size && rest.length < 2 && was.who.every((now) => now.length && !now.some((e) => e.name === SOMEONE));
  const recount = (now: Eater[]) => {
    const known = now.filter((e) => e.name !== UNNAMED);
    return now.length < 2 || known.length > heads! || now.some((e) => e.pieces !== null) ? now : [...known, ...plain(Array.from({ length: heads! - known.length }, () => UNNAMED))];
  };
  const who = was.who.map((now, i) => {
    if (named.has(i)) return withRest(named.get(i)!, now, rest, bill.lines[i]?.count ?? 1);
    if (again) return recount(now);
    if (!rest.length) return now;
    // "Rahul" is the one whose name was missing. Whoever shared it with him still did.
    if (!everything && now.some((e) => e.name === SOMEONE)) return [...once([...now.filter((e) => e.name !== SOMEONE), ...rest]), ...friends];
    return everything || !now.length ? everyone : now;
  });
  // "The rest is mine, except the naan": they still have to say whose that was.
  const left = new Set(list<unknown>(r.except).flatMap((n) => (asNumber(n) && !named.has(asNumber(n)! - 1) ? [asNumber(n)! - 1] : [])));
  return {
    who: who.map((now, i) => (left.has(i) ? was.who[i]! : now)),
    payer: payer ? (payer === ME ? null : payer) : was.payer,
    // A new whole split, and a line that somebody has now, make amounts said before out of date.
    fixed: everything ? fixed : [...was.fixed.filter((f) => !fixed.some((now) => same(now.name, f.name))), ...fixed],
  };
}

/** "I had two naans and the rest is Rahul's": the other four are his. */
function withRest(who: Eater[], before: Eater[], rest: Eater[], count: number): Eater[] {
  const said = who.reduce((sum, e) => sum + (e.pieces ?? 0), 0);
  if (before.length || !rest.length || who.some((e) => e.pieces === null) || said >= count) return who;
  if (!who.some((e) => rest.some((r) => same(r.name, e.name)))) return [...who, ...rest];
  // "I had two and we shared the rest": two and a half of what is left.
  const each = (count - said) / rest.length;
  return once([...who, ...rest]).map((e) => ({ ...e, pieces: (e.pieces ?? 0) + (rest.some((r) => same(r.name, e.name)) ? each : 0) }));
}

/** "Two naans were Rahul's", on a line that was all mine: the other four still are. */
function keepOthers(now: Eater[], before: Eater[], count: number): Eater[] {
  const said = now.reduce((sum, e) => sum + (e.pieces ?? 0), 0);
  if (now.some((e) => e.pieces === null) || said >= count) return now;
  return [...now, ...before.filter((e) => e.name !== SOMEONE && !now.some((n) => same(n.name, e.name))).map((e) => ({ ...e, pieces: null }))];
}

/** Another person in the place of one who wasn't there, or nobody. */
function swap(split: Split, { from, to }: { from: string; to: string | null }): Split {
  const name = (was: string) => (same(was, from) ? to : was);
  const all = <T extends { name: string }>(list: T[]) => list.flatMap((e) => { const now = name(e.name); return now ? [{ ...e, name: now }] : []; });
  return { who: split.who.map((who) => once(all(who))), payer: split.payer && name(split.payer), fixed: all(split.fixed).filter((f) => f.name !== SOMEONE) };
}

/** Checks a split that comes back from the app. */
export function readSplit(raw: unknown, bill: Bill): Split {
  const r = (raw ?? {}) as Record<string, unknown>;
  const lists = Array.isArray(r.who) ? (r.who as unknown[]) : [];
  return {
    who: nobody(bill).who.map((_, i) => (Array.isArray(lists[i]) ? (lists[i] as ({ name?: unknown; pieces?: unknown } | null)[]) : [])
      .slice(0, 20).flatMap((e) => eater(e?.name, e?.pieces))),
    payer: asName(r.payer),
    fixed: (Array.isArray(r.fixed) ? r.fixed : []).slice(0, 20).flatMap((f: { name?: unknown; amount?: unknown; part?: unknown } | null) => {
      const [name, amount, part] = [asName(f?.name), asNumber(f?.amount), asNumber(f?.part)];
      return name && amount ? [{ name, amount, ...(part && part <= 1 && { part }) }] : [];
    }),
  };
}

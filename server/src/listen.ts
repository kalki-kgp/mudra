import { answer, isLanguage, type Answer, type Language } from "./assistant.ts";
import { findChanges } from "./correct.ts";
import { addDays, balances, isDay, monthlyFor, type Aim, type Entry, type Settings } from "./ledger.ts";
import { corrected, effect, type Effect, type Fix, type Heard } from "./money.ts";
import { cleanBill } from "./bill.ts";
import { oneWay, speak, transcribe } from "./sarvam.ts";
import { readSplit, whoHad, type Read } from "./share.ts";
import { sort, type Known } from "./sort.ts";
import { entryFor, follow, stillOpen, type Bill, type Paper, type Split } from "./split.ts";
import { TAKEN_BACK, type Turn } from "./talk.ts";
import { bare, cleanEntry, digits, orBackup, understand, type Again, type Understood } from "./understand.ts";

export interface Request {
  audio: File | null;
  text: string;
  /** The speaker's own date, so "yesterday" is right near midnight. */
  today: string;
  entries: Entry[];
  settings: Settings;
  /** The last few turns, oldest first. */
  talk: Turn[];
  /** The bill on their screen, and its entry once it is in the book. */
  paper?: Known | null;
}

type Written = Entry & { effect: Effect };
/** What one sentence does to the book. "No, it was 800, and tea 20" does two things. */
export interface Done {
  type: "done";
  heard: string;
  added: Written[];
  /** Entries as they are now, under the ids they had. */
  changed: Written[];
  removed: string[];
  /** Rupees in hand, counted after all of the above. */
  hand: number | null;
  /** Rupees to keep each month, 0 for no goal any more. */
  goal: { amount: number; aim: Aim | null } | null;
  /** What Mudra still has to know, when the rest was clear. */
  question: string | null;
}
/** What they said about a bill. done has the bill once nothing is open, and whatever else they said in the same sentence. */
export interface Shared {
  type: "bill";
  heard: string;
  /** The entry of the bill they mean, when it is in the book. */
  id: string | null;
  /** The bill as it is now, because they can correct it too. */
  bill: Bill;
  split: Split;
  question: string | null;
  done: Done | null;
  /** An answer or a question about the other things they said. */
  also: string | null;
}
export type Reply = { type: "nothing"; heard: string } | Done | Shared | ({ type: "answer"; heard: string } & Answer);

export class BadRequest extends Error {}

const MAX_ENTRIES = 5000;
/** 30 s, Saaras's limit, is well below this in any codec a phone records. */
const MAX_AUDIO = 6_000_000;
const MAX_TURNS = 4;
/** Entries that come along with every sentence. A correction looks through the whole book. */
const RECENT = 20;
/** Bills that a sentence can still be about, newest first. */
const MOST_BILLS = 10;

const number = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);

/** The book lives on the phone and is sent with each request, so it is checked like any input. */
export async function readRequest(form: FormData): Promise<Request> {
  let meta: Record<string, unknown>;
  try {
    meta = JSON.parse(String(form.get("meta") ?? "{}")) as Record<string, unknown>;
  } catch {
    throw new BadRequest("meta is not JSON");
  }
  const audio = form.get("audio");
  const file = audio instanceof File && audio.size > 0 ? audio : null;
  if (file && file.size > MAX_AUDIO) throw new BadRequest("recording is too long");
  const text = String(form.get("text") ?? "").trim().slice(0, 1000);
  if (!file && !text) throw new BadRequest("nothing was said");
  if (!isDay(meta.today)) throw new BadRequest("today is missing");

  const entries: Entry[] = [];
  for (const raw of (Array.isArray(meta.entries) ? meta.entries : []).slice(-MAX_ENTRIES)) {
    const day = (raw as { day?: unknown } | null)?.day;
    const entry = cleanEntry(raw);
    if (!entry?.amount || !isDay(day)) continue;
    const { days_ago: _, ...rest } = entry;
    const { id, paper } = raw as { id?: unknown; paper?: unknown };
    const kept = readPaper(paper, meta.today);
    entries.push({ ...rest, day, ...(typeof id === "string" && id && { id: id.slice(0, 80), ...(kept && { paper: kept }) }) });
  }
  const settings = (meta.settings ?? {}) as Record<string, unknown>;
  const talk = (Array.isArray(meta.talk) ? (meta.talk as Record<string, unknown>[]) : []).slice(-MAX_TURNS)
    .map((t) => ({ said: String(t?.said ?? "").slice(0, 300), reply: String(t?.reply ?? "").slice(0, 400) }))
    .filter((t) => t.said && t.reply);
  const shown = (meta.bill ?? null) as { bill?: Record<string, unknown>; split?: unknown; id?: unknown } | null;
  const open = readPaper(shown, meta.today);
  return {
    audio: file, text, today: meta.today, entries, talk,
    paper: open && {
      ...open,
      id: typeof shown!.id === "string" && entries.some((e) => e.id === shown!.id) ? shown!.id : null,
    },
    settings: {
      opening: typeof settings.opening === "number" && Number.isFinite(settings.opening) ? settings.opening : null,
      goal: number(settings.goal),
      aim: readAim(settings.aim),
    },
  };
}

function readPaper(raw: unknown, today: string): Paper | null {
  const { bill: was, split, edited } = (raw ?? {}) as { bill?: Record<string, unknown>; split?: unknown; edited?: unknown };
  const bill = was ? cleanBill({ ...was, date: was.day }, today) : null;
  return bill && { bill, split: readSplit(split, bill), ...(edited === true && { edited }) };
}

function readAim(raw: unknown): Aim | null {
  const { title, amount, by } = (raw ?? {}) as Record<string, unknown>;
  return typeof title === "string" && title.trim() && number(amount) && isDay(by)
    ? { title: title.trim().slice(0, 60), amount: number(amount), by } : null;
}

/** Words that say nothing about which payment is meant. */
const REPAYING = /^(?:the|and|for|from|his|her|share|part|half|money|paid|pay|payment|repayment|back|gave|given|returned|settled|loan|udhaar|all|full)$/;

/** "Rahul paid me back" without an amount means all of it, and "his share of the dinner" only what he owes for that. */
export function paidInFull(e: Heard, entries: Entry[]): Heard | null {
  const who = e.people[0]?.name.toLowerCase();
  const paise = [...balances(entries)].find(([name]) => name.toLowerCase() === who)?.[1] ?? 0;
  const sign = e.kind === "got_back" ? 1 : e.kind === "paid_back" ? -1 : 0;
  if (paise * sign <= 0) return null;
  const words = (title: string) => bare(title).split(" ").filter((w) => w.length > 2 && !REPAYING.test(w) && !bare(who ?? "").split(" ").includes(w));
  const named = words(e.title);
  // Every payment has a kind of its own word, like "Dinner". The last one that he had a part in is meant.
  const parts = entries.flatMap((one) => {
    const part = effect({ ...one, days_ago: 0 }).debts.find((d) => d.name.toLowerCase() === who)?.paise ?? 0;
    return (one.kind === "split" || one.kind === "they_paid") && part * sign > 0 && words(one.title).some((w) => named.includes(w)) ? [part * sign] : [];
  });
  return { ...e, amount: Math.min(parts.at(-1) ?? Infinity, paise * sign) / 100 };
}

const BOUGHT: Entry["kind"][] = ["spent", "split", "they_paid"];

/** "Priya paid for yesterday's dinner" has no amount. When the new payment got the one of a bill in the book, that bill is meant. */
export function copiedFrom(added: Entry[], heard: string, bills: Known[], entries: Entry[]): Known | null {
  const [e] = added;
  if (!e || added.length > 1 || !BOUGHT.includes(e.kind) || /\d/.test(digits(heard))) return null;
  return bills.find(({ id, bill }) => {
    const entry = entries.find((one) => one.id === id);
    const { spend, debts } = entry ? effect({ ...entry, days_ago: 0 }) : { spend: 0, debts: [] };
    return id && [bill.total * 100, spend, ...debts.map((d) => Math.abs(d.paise))].some((paise) => paise > 0 && Math.round(paise) === Math.round(e.amount * 100));
  }) ?? null;
}

const written = ({ days_ago, ...e }: Heard, today: string): Written => ({
  ...e, day: addDays(today, -days_ago), effect: effect({ ...e, days_ago }),
});

/** The entry after its correction, or null when that changes nothing. */
export function rewrite(entry: Entry, fix: Fix, today: string): Written | null {
  const { id, day, paper, ...was } = entry;
  const next = written(corrected({ ...was, days_ago: 0 }, fix), today);
  const now: Written = { ...next, id, day: fix.days_ago === null ? day : next.day };
  if (paper) {
    now.paper = follow(paper, now);
    // Another total and nothing about the parts: the bill works them out again, to the paisa.
    const parts = fix.kind || fix.payer || fix.people || fix.equally || fix.heads !== null || fix.my_share !== null;
    const again = now.paper.edited && !paper.edited && !parts ? entryFor(now.paper.bill, now.paper.split) : null;
    if (again) {
      const { kind, amount, people, heads, my_share } = again;
      Object.assign(now, { kind, amount, people, heads, my_share, effect: effect({ ...again, days_ago: 0 }), paper: { bill: now.paper.bill, split: now.paper.split } });
    }
  }
  const plain = ({ kind, amount, title, category, people, heads, my_share, day: on }: Entry) =>
    JSON.stringify([kind, amount, title, category, people, heads, my_share, on]);
  return plain(now) === plain({ ...was, day }) ? null : now;
}

/** "Dinner was 900 with Neha" is another dinner than the one with Rahul, and "lunch was 250 today" than yesterday's. */
export function isAnother(e: Again, entry: Entry, today: string): boolean {
  const known = new Set(entry.people.map((p) => p.name.toLowerCase()));
  return (e.on !== null && addDays(today, -e.on) !== entry.day)
    || (e.people.length > 0 && !e.people.some((p) => known.has(p.name.toLowerCase())));
}

/** Something Mudra can't do yet. ask is shown beside what it did do, and tell is for an answer in their own language. */
interface Doubt {
  ask: string;
  tell: string;
}

/** What an answer has to deal with when there was nothing to write down. */
const SITUATION = {
  not_yet: "They will pay this later, so it is not in the book. Say that they can tell you once it is paid.",
  not_mine: "This is what other people did with their own money, so it doesn't belong in the user's book. Say so in a friendly way, and that they can tell you if they paid a part of it or owe a part of it.",
  talk: "There is nothing here to write down. Answer like a friend. If Mudra can't do it, say what they can do instead.",
};

const NOTHING_MINE = "Then none of it was your money, so it isn't in the book.";
const BY_HAND = "You changed the parts of this bill by hand. Press the entry in the list to change them again.";
const NOTHING_NEW = "That changes nothing on this bill. If something is wrong, say it in other words.";

const nothing = (heard: string): Done => ({ type: "done", heard, added: [], changed: [], removed: [], hand: null, goal: null, question: null });

/** Puts the bill in the book as soon as everything on it belongs to someone. */
export function sharing(heard: string, was: Known, { bill, split, ask, paid }: Read): Shared {
  const { id } = was;
  const shown = { type: "bill", heard, id, bill, split, done: null, also: null } as const;
  const question = stillOpen(bill, split);
  // An entry stays as it is until the answer, and so does what they see of it.
  if (ask) return { ...shown, ...(id && { bill: was.bill, split: was.split }), question: ask };
  const same = JSON.stringify([bill, split]) === JSON.stringify([was.bill, was.split]);
  if (question) return { ...shown, question: same && !paid ? `I didn't get that. ${question}` : question };
  if (same && id) return { ...shown, question: NOTHING_NEW };
  const done = nothing(heard);
  const entry = entryFor(bill, split);
  if (entry) {
    const written = { ...entry, paper: { bill, split }, effect: effect({ ...entry, days_ago: 0 }) };
    if (id) done.changed.push({ ...written, id });
    else done.added.push(written);
  } else if (id) done.removed.push(id);
  return { ...shown, question: entry ? null : NOTHING_MINE, done: entry || id ? done : null };
}

/** "Auto 80, and the biryani was Amit's": what was said about the bill, together with everything else the sentence did. */
export function together(shared: Shared, more: Reply): Shared {
  if (more.type === "nothing") return shared;
  const say = (...all: (string | null)[]) => all.filter((t) => t !== null).join(" ") || null;
  if (more.type === "answer") return { ...shared, also: say(shared.also, more.text) };
  const [a, b] = [shared.done ?? nothing(shared.heard), more.type === "bill" ? more.done : more];
  const ask = more.type === "bill" ? say(more.question && `${more.bill.shop}: ${more.question}`, more.also) : more.question;
  return {
    ...shared, also: say(shared.also, ask),
    done: !b ? shared.done : {
      ...a, added: [...a.added, ...b.added], changed: [...a.changed, ...b.changed], removed: [...a.removed, ...b.removed],
      hand: b.hand ?? a.hand, goal: b.goal ?? a.goal,
    },
  };
}

/** The book after what was said about a bill, for the rest of the sentence. */
function since(r: Request, { done, id, bill, split }: Shared): Request {
  if (!done) return r;
  const now = new Map(done.changed.map((e) => [e.id, e]));
  const entries = [...r.entries.filter((e) => !e.id || !done.removed.includes(e.id)).map((e) => now.get(e.id) ?? e), ...done.added];
  return { ...r, entries, paper: r.paper && r.paper.id === id ? { bill, split, id } : r.paper };
}

/** Everybody in the book, so a name is spelled the way it was before. */
const everybody = (entries: Entry[]) => [...new Set(entries.flatMap((e) => e.people.map((p) => p.name)))].slice(-100);

export async function listen(key: string, r: Request): Promise<Reply> {
  const heard = r.audio ? (await transcribe(key, r.audio, r.audio.name || "audio.m4a")).text : r.text;
  if (!heard) return { type: "nothing", heard: "" };
  return reply(key, r, oneWay(heard));
}

/** The bill on the screen, and then the last ones in the book. */
function known({ entries, paper }: Request): Known[] {
  const kept = entries.flatMap((e): Known[] => (e.paper && e.id && e.id !== paper?.id ? [{ ...e.paper, id: e.id }] : [])).slice(-MOST_BILLS).reverse();
  return [...(paper ? [paper] : []), ...kept];
}

async function reply(key: string, r: Request, heard: string): Promise<Reply> {
  const { entries, today, talk } = r;
  const bills = known(r);
  if (!bills.length) return write(key, r, heard);
  const share = (was: Known, words: string) => whoHad(key, words, was.bill, was.split, everybody(entries), today, talk, heard);
  // The likely answer is already on its way while the sentence is sorted, so nobody waits for both.
  const guess = r.paper ? share(r.paper, heard) : null;
  const plain = r.paper ? undefined : hear(key, r, heard, talk);
  for (const early of [guess, plain]) early?.catch(() => {});
  const about = await orBackup((engine) => sort(key, heard, bills, !!r.paper, entries, today, talk, engine));
  // "Auto 80, and the biryani was Amit's": both at the same time, too.
  const other = about.others && about.bills.length && !about.after ? write(key, r, about.others) : null;
  // The one on the screen is the one they see afterwards.
  about.bills.sort((a, b) => Number(b.bill === r.paper) - Number(a.bill === r.paper));
  const reads = about.bills.map(({ bill, words }) => (guess && bill === r.paper && words === heard ? guess : share(bill, words)));
  for (const early of [other, ...reads]) early?.catch(() => {});
  let shared: Shared | null = null;
  const rest: string[] = [];
  for (const [i, { bill, words }] of about.bills.entries()) {
    const read = await reads[i];
    if (!read) { rest.push(words); continue; }
    // Parts that were changed by hand stay. Another name or total is a change like in any other entry.
    const byHand = bill.edited && { ...read, ask: BY_HAND };
    if (byHand && JSON.stringify(read.split) === JSON.stringify(bill.split)) { rest.push(words); continue; }
    const one = sharing(heard, bill, byHand || read);
    shared = shared ? together(shared, one) : one;
  }
  if (!shared) return write(key, r, heard, plain);
  if (!rest.length && other) return together(shared, await other);
  if (about.others) rest.push(about.others);
  return rest.length ? together(shared, await write(key, since(r, shared), rest.join(", "))) : shared;
}

/** What a sentence says, with the book in view. */
function hear(key: string, { entries, today }: Request, said: string, before: Turn[]): Promise<Understood> {
  const recent = entries.slice(-RECENT).reverse();
  const older = [...new Set(entries.slice(0, -RECENT).map((e) => e.title))].slice(-60);
  return orBackup((engine) => understand(key, said, { today, people: everybody(entries), debts: balances(entries), recent, older, talk: before }, engine));
}

/** A sentence that isn't about a bill: payments, corrections, goals and questions. */
async function write(key: string, r: Request, heard: string, understanding = hear(key, r, heard, r.talk)): Promise<Reply> {
  const { entries, today, talk } = r;
  const people = everybody(entries);
  const debts = balances(entries);
  const got = await understanding;
  const tell = async (situation?: string): Promise<Reply> =>
    ({ type: "answer", heard, ...(await answer(key, heard, r, situation)) });
  if (got.intent === "ask") return tell();
  if (got.intent === "talk") return tell(SITUATION[got.because ?? "talk"]);

  const doubts: Doubt[] = [];
  const done: Done = { ...nothing(heard), hand: got.hand };

  if (got.corrects) {
    const isNew = [...got.entries, ...got.missing].map((e) => [e.title, ...e.people.map((p) => p.name)].join(" "));
    const book = await orBackup((engine) => findChanges(key, heard, today, entries, talk, isNew, engine));
    // What was just undone is not in the book, so a bare "no, it was 500" can't mean anything that is.
    const last = talk.at(-1);
    const gone = book.named === null && last?.reply.startsWith(TAKEN_BACK);
    const { month, changes: found, remove } = gone ? { month: null, changes: [], remove: [] } : book;
    // "The biryani was Amit's", a day later. The entry knows its bill, so the parts are worked out from that.
    const [first] = found;
    if (first?.entry.paper && !first.entry.paper.edited && found.length === 1 && !remove.length) {
      const was: Known = { ...first.entry.paper, id: first.entry.id! };
      const read = await whoHad(key, heard, was.bill, was.split, people, today, talk);
      if (read) return sharing(heard, was, read);
    }
    const others = new Set<Again>();
    const changes = found.filter(({ entry, fix }) => {
      const another = book.named !== null && got.again.find((e) => e.amount === fix?.amount && isAnother(e, entry, today));
      if (another) others.add(another);
      return !another;
    });
    done.removed = remove.flatMap((e) => e.id ?? []);
    for (const { entry, fix } of changes) {
      if (fix) done.changed.push(...[rewrite(entry, fix, today)].filter((e) => e !== null));
      else {
        doubts.push({
          ask: `What should ${entry.title} be instead?`,
          tell: `They say this entry is wrong, but not what is right: ${entry.title}, ${entry.amount} rupees. Only ask them what is right, for example how much it was.`,
        });
      }
    }
    if (gone && got.intent === "fix") {
      // "Movie 400", undone, and then "no, it was 500": the movie is written down after all, with the right amount.
      const first = (await hear(key, r, last!.said, talk.slice(0, -1))).entries.map((e) => written(e, today));
      const right = await orBackup((engine) => findChanges(key, heard, today, first, [], [], engine));
      for (const { entry, fix } of right.changes) if (fix) done.added.push(rewrite(entry, fix, today) ?? { ...entry, effect: effect({ ...entry, days_ago: 0 }) });
    }
    const some = changes.length + remove.length > 0;
    // "Chai 25 ki thi" corrects a tea. Without any tea in the book it is a new payment.
    const titles = new Set(entries.map((e) => e.title.toLowerCase()));
    const fresh = got.again.filter((e) => others.has(e) || (!found.length && !remove.length && !gone && !month && !titles.has(e.title.toLowerCase())));
    if (fresh.length) {
      // With the book in view, "dinner was 250 today" borrows Rahul from yesterday's dinner. So it is heard again without it.
      const alone = await orBackup((engine) => understand(key, heard, { today, people, debts, recent: [], older: [], talk: [] }, engine));
      const said = [...alone.entries, ...alone.again];
      for (const e of fresh) {
        const at = said.findIndex((one) => one.amount === e.amount);
        const { on: _, ...plain } = at < 0 ? e : { on: null, ...said.splice(at, 1)[0]! };
        got.entries.push(plain);
      }
    }
    if (!some && !done.added.length && !fresh.length) {
      doubts.push({
        ask: "I couldn't find the entry you want to change. Press it in the list.",
        tell: "They want to change something in the book, but Mudra can't find that entry. Say so, and ask them to press the entry in the list to change it.",
      });
    } else if (some && !doubts.length && !done.removed.length && !done.changed.length) {
      doubts.push({ ask: "The book already says so.", tell: "The book already says exactly that. Tell them nothing had to change." });
    }
  }

  const unsaid: string[] = [];
  // "No, it was 900, and remove the tea" needs no price for the tea.
  const settled = new Set([...done.changed, ...entries.filter((e) => e.id && done.removed.includes(e.id))].map((e) => e.title.toLowerCase()));
  for (const e of got.missing.filter((e) => !settled.has(e.title.toLowerCase()))) {
    const full = paidInFull(e, entries);
    if (full) got.entries.push(full);
    else unsaid.push(e.title);
  }
  done.added.push(...got.entries.map((e) => written(e, today)));
  const meant = done.changed.length || done.removed.length ? null : copiedFrom(done.added, heard, known(r), entries);
  if (meant) {
    const read = await whoHad(key, heard, meant.bill, meant.split, people, today, talk);
    if (read) return sharing(heard, meant, meant.edited ? { ...read, ask: BY_HAND } : read);
    // Nobody said that amount, so it isn't written down.
    done.added = [];
    doubts.push({
      ask: `Is that the bill from ${meant.bill.shop}? Say its name, or how much it was.`,
      tell: `They paid for something but didn't say how much. Ask them if they mean the bill from ${meant.bill.shop}, and to say its name or how much it was.`,
    });
  }
  if (unsaid.length) {
    doubts.push({
      ask: `How much was the ${unsaid.join(" and the ").toLowerCase()}?`,
      tell: `They paid for something (${unsaid.join(", ")}) but didn't say how much. Only ask them how much it was.`,
    });
  }

  const { aim } = got;
  if (aim?.by) done.goal = { amount: monthlyFor({ ...aim, by: aim.by }, today) / 100, aim: { ...aim, by: aim.by } };
  else if (got.goal !== null) done.goal = { amount: got.goal, aim: null };
  else if (aim) {
    doubts.push({
      ask: `By which month do you need the ₹${aim.amount.toLocaleString("en-IN")}?`,
      tell: `They want to save for something (${aim.title}) but didn't say until when. Only ask them by which month they need the money.`,
    });
  }

  const did = done.added.length || done.changed.length || done.removed.length || done.hand !== null || done.goal;
  if (!did) return tell(doubts.map((d) => d.tell).join(" ") || SITUATION.talk);
  return { ...done, question: doubts.map((d) => d.ask).join(" ") || null };
}

const MAX_PHOTO = 6_000_000;

/** A JPEG or PNG. A PDF could have a hundred pages, and each one costs credits. */
export async function readPhoto(form: FormData): Promise<{ photo: Blob; today: string }> {
  const [photo, today] = [form.get("photo"), form.get("today")];
  if (!(photo instanceof File) || !photo.size) throw new BadRequest("the photo is missing");
  if (photo.size > MAX_PHOTO) throw new BadRequest("the photo is too big");
  if (!isDay(today)) throw new BadRequest("today is missing");
  const start = [...new Uint8Array(await photo.slice(0, 4).arrayBuffer())].map((b) => b.toString(16).padStart(2, "0")).join("");
  const type = start.startsWith("ffd8ff") ? "image/jpeg" : start === "89504e47" ? "image/png" : null;
  if (!type) throw new BadRequest("not a JPEG or PNG");
  return { photo: new Blob([photo], { type }), today };
}

export const SPEAKERS: Record<Language, string> = {
  "mr-IN": "ishita_mr_conversational", "hi-IN": "ishita_enhi_companion", "en-IN": "simran_enhi_companion",
  "te-IN": "sravani_te_companion", "ta-IN": "nila_ta_customer", "kn-IN": "chaitra_kn_conversation",
  "gu-IN": "pooja_gu_conversational", "bn-IN": "roopa_bn_conversational", "ml-IN": "nimisha_ml_companion",
  "pa-IN": "anand_pa_conversation", "od-IN": "rashmita_or_companion",
};

export interface Speech {
  text: string;
  language: Language;
}

export function readSpeech(body: unknown): Speech {
  const { text, language } = (body ?? {}) as { text?: unknown; language?: unknown };
  if (typeof text !== "string" || !text.trim() || text.length > 600) throw new BadRequest("text is missing or too long");
  if (!isLanguage(language)) throw new BadRequest("language is not supported");
  return { text, language };
}

export async function say(key: string, { text, language }: Speech): Promise<Uint8Array<ArrayBuffer>> {
  const audio = await speak(key, text, language, SPEAKERS[language]);
  return Uint8Array.from(atob(audio), (c) => c.charCodeAt(0));
}

import type { Entry } from "./ledger.ts";
import { CATEGORIES, KINDS, type Fix } from "./money.ts";
import { chat } from "./sarvam.ts";
import { dishes } from "./split.ts";
import type { Turn } from "./talk.ts";
import {
  asCategory, asHeads, asKind, asName, asNumber, asPeople, asText, before, dated, DAY, daysAgo, DEFAULT_ENGINE, FIELDS,
  integer, NAMES, nullable, number, object, PEOPLE, text, type Engine,
} from "./understand.ts";

/** One entry that has to change. */
export interface Change {
  entry: Entry;
  /** null when they said that it is wrong, but not what is right. */
  fix: Fix | null;
}

export interface Found {
  /** The words that say which entry, like "the rent" or "the last one". null for a bare "no, it was 800". */
  named: string | null;
  /** 1 to 12, when they said in which month the entry is. */
  month: number | null;
  changes: Change[];
  /** Entries that have to go. */
  remove: Entry[];
}

const SCHEMA = object({
  named: nullable(text),
  month: nullable(integer),
  remove: { type: "array", items: integer },
  changes: {
    type: "array",
    items: object({
      number: integer,
      amount: nullable(number),
      title: nullable(text),
      category: nullable({ type: "string", enum: CATEGORIES }),
      kind: nullable({ type: "string", enum: KINDS }),
      payer: nullable(text),
      people: nullable(PEOPLE),
      equally: { type: "boolean" },
      heads: nullable(integer),
      my_share: nullable(number),
      day: DAY,
    }),
  },
});

/** Older entries can still be changed by pressing them. This keeps one sentence below its share of the daily limit. */
const MOST_LETTERS = 12_000;

/** Newest first, as many as fit. */
export function numbered(entries: Entry[]): { shown: Entry[]; lines: string } {
  const shown: Entry[] = [];
  let lines = "";
  for (const e of [...entries].reverse()) {
    const people = e.people.map((p) => (p.share === null ? p.name : `${p.name} ${p.share}`)).join(", ");
    const line = `#${shown.length + 1} | ${dated(e.day)} ${e.day.slice(0, 4)} | ${e.title}${dishes(e)} | ${e.amount} | ${e.kind}${people && ` | ${people}`}\n`;
    if (lines.length + line.length > MOST_LETTERS) break;
    lines += line;
    shown.push(e);
  }
  return { shown, lines };
}

const prompt = (today: string, lines: string, talk: Turn[], added: string[]) => `The speaker corrects their money book, or wants something taken out of it. Say which entries change, and how. Today is ${dated(today)}. They are Indian and mix Marathi, Hindi, English and other Indian languages. Copy amounts as spoken. Never add, split or subtract.

named: the words of this sentence that say which entry they mean, like "the rent", "dinner with Rahul", "शेवटची नोंद" or "the last one". null if it only says "it", "that" or "वो", or just gives another amount, person or day.
month: 1 to 12 if they say in which month the wrong entry is, like "the November petrol" or "last month's salary". Else null.
remove: the numbers of the entries that have to go. [] if none.
changes: one for each entry that stays and has to change. "The bus was 30 and the lunch was 150" are two. ${added.length ? `Leave out what this sentence says about ${added.join(" and ")}: that is a new payment and already written down. It changes nothing older.` : "Leave out any new payment in the same sentence."}

To find the number of an entry in the book below: it must fit everything they say about it, the thing (in any language, "भाडं" and "किराया" are Rent), the person, the amount, the day or the month. When several entries fit one thing they name, take the first of those, unless they say "all": then every one that fits. A thing in brackets after an entry was on that bill, so it names that entry too. "the last one" is #1 and "the last two" are #1 and #2. "that", or a correction that names nothing, means what Mudra wrote just before this, and if there is nothing before this, #1. If nothing in the book fits what they name, leave both lists empty. Never take another entry instead.

Fields of a change. Everything is null except what they correct. If they only say that it is wrong ("the auto wasn't 80"), everything is null.
- people: only if someone was there too, wasn't there, or has another part. Then everyone it was with, those from before too, without me. ${NAMES} share only if they say it now, else null.
- equally: true only if they say the bill is to be split equally after all.
${FIELDS}

The book, newest first:
${lines}${before(talk)}`;

/** Checks the model's reply. An entry that isn't in the list, or not in the month they said, is left out. */
export function cleanFound(raw: unknown, shown: Entry[], today: string): Found {
  const r = (raw ?? {}) as Record<string, unknown>;
  const month = asNumber(r.month);
  const at = (n: unknown): Entry | undefined => {
    const entry = shown[Number(n) - 1];
    return month && entry && Number(entry.day.slice(5, 7)) !== month ? undefined : entry;
  };
  const remove = new Set((Array.isArray(r.remove) ? r.remove : []).map(at).filter((e) => e !== undefined));
  const changes = new Map<Entry, Change>();
  for (const c of (Array.isArray(r.changes) ? r.changes : []) as Record<string, unknown>[]) {
    const day = (c?.day ?? {}) as Record<string, unknown>;
    const onlyMonth = asNumber(day.date) === null && asNumber(day.ago) === null && !day.weekday;
    const there = at(c?.number);
    // "The November petrol" says which one. It doesn't move it. "It was in November" does.
    const ago = there && month && onlyMonth ? null : daysAgo(there && month ? { month, ...day } : day, today);
    const entry = there ?? (ago === null ? undefined : shown[Number(c?.number) - 1]);
    if (!entry || remove.has(entry)) continue;
    const fix: Fix = {
      amount: asNumber(c.amount) || null, title: asText(c.title), category: asCategory(c.category), kind: asKind(c.kind), payer: asName(c.payer),
      people: Array.isArray(c.people) ? asPeople(c.people) : null, equally: c.equally === true, heads: asHeads(c.heads), my_share: asNumber(c.my_share), days_ago: ago,
    };
    // Money that came back is a payment of its own. The loan was not wrong.
    const repaid = (fix.kind === "got_back" || fix.kind === "paid_back") && entry.kind !== "got_back" && entry.kind !== "paid_back";
    if (repaid) continue;
    const { equally, ...rest } = fix;
    changes.set(entry, { entry, fix: equally || Object.values(rest).some((v) => v !== null) ? fix : null });
  }
  return { named: asText(r.named), month, changes: [...changes.values()], remove: [...remove] };
}

/** Finds what a correction is about in the whole book, not only among the latest entries. */
export async function findChanges(
  key: string, said: string, today: string, entries: Entry[], talk: Turn[], added: string[] = [], engine: Engine = DEFAULT_ENGINE,
): Promise<Found> {
  const { shown, lines } = numbered(entries);
  if (!shown.length) return { named: null, month: null, changes: [], remove: [] };
  const reply = await chat(key, {
    ...engine,
    max_tokens: 4000,
    messages: [
      { role: "system", content: prompt(today, lines, talk, added) },
      { role: "user", content: said },
    ],
    response_format: { type: "json_schema", json_schema: { name: "changes", strict: true, schema: SCHEMA } },
  });
  return cleanFound(JSON.parse(reply.content ?? "null"), shown, today);
}

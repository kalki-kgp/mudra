import { answer, isLanguage, type Answer, type Language } from "./assistant.ts";
import { addDays, type Entry, type Settings } from "./ledger.ts";
import { effect, type Effect } from "./money.ts";
import { speak, transcribe } from "./sarvam.ts";
import { BACKUP_ENGINE, clean, DEFAULT_ENGINE, understand, type Understood } from "./understand.ts";

export interface Request {
  audio: File | null;
  text: string;
  /** The speaker's own date, so "yesterday" is right near midnight. */
  today: string;
  entries: Entry[];
  settings: Settings;
}

export type Reply =
  | { type: "nothing"; heard: string }
  | { type: "logged"; heard: string; entries: (Entry & { effect: Effect })[] }
  | ({ type: "answer"; heard: string } & Answer);

export class BadRequest extends Error {}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ENTRIES = 5000;
/** 30 s, Saaras's limit, is well below this in any codec a phone records. */
const MAX_AUDIO = 6_000_000;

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
  if (typeof meta.today !== "string" || !DATE.test(meta.today)) throw new BadRequest("today is missing");

  const entries: Entry[] = [];
  for (const raw of (Array.isArray(meta.entries) ? meta.entries : []).slice(-MAX_ENTRIES)) {
    const day = (raw as { day?: unknown } | null)?.day;
    const [entry] = clean({ entries: [raw] }).entries;
    if (!entry || typeof day !== "string" || !DATE.test(day)) continue;
    const { days_ago: _, ...rest } = entry;
    entries.push({ ...rest, day });
  }
  const settings = (meta.settings ?? {}) as Record<string, unknown>;
  return {
    audio: file, text, today: meta.today, entries,
    settings: {
      opening: typeof settings.opening === "number" && Number.isFinite(settings.opening) ? settings.opening : 0,
      goal: number(settings.goal),
    },
  };
}

async function understandOrBackup(key: string, text: string, today: string, known: string[]): Promise<Understood> {
  try {
    return await understand(key, text, today, known, DEFAULT_ENGINE);
  } catch (error) {
    console.warn("understand: using the backup model", error);
    return understand(key, text, today, known, BACKUP_ENGINE);
  }
}

export async function listen(key: string, r: Request): Promise<Reply> {
  const heard = r.audio ? (await transcribe(key, r.audio, r.audio.name || "audio.m4a")).text : r.text;
  if (!heard) return { type: "nothing", heard: "" };
  const known = [...new Set(r.entries.flatMap((e) => e.people.map((p) => p.name)))].slice(-100);
  const got = await understandOrBackup(key, heard, r.today, known);
  if (got.intent === "ask") {
    return { type: "answer", heard, ...(await answer(key, heard, r.entries, r.settings, r.today)) };
  }
  if (got.intent === "none") return { type: "nothing", heard };
  return {
    type: "logged",
    heard,
    entries: got.entries.map(({ days_ago, ...e }) => ({
      ...e,
      day: addDays(r.today, -days_ago),
      effect: effect({ ...e, days_ago }),
    })),
  };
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

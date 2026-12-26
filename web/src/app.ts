import type { Language } from "../../server/src/assistant.ts";
import { addDays, month, openingFor, type Entry, type Verdict } from "../../server/src/ledger.ts";
import type { Done, Reply, Shared } from "../../server/src/listen.ts";
import { addsUp, allMine, entryFor, extras, ME, nobody, portions, SOMEONE, stillOpen, type Bill, type Eater, type Paper as Kept } from "../../server/src/split.ts";
import { TAKEN_BACK, type Turn as Said } from "../../server/src/talk.ts";
import { CATEGORIES, KINDS, toPaise, UNNAMED, type Category, type Kind } from "../../server/src/money.ts";
import {
  about, categoryName, dayText, dayTitle, detail, effectOf, emptyBook, exampleBook, KIND_NAMES, knowsMoney, lastOfMonth, line, loadMine,
  needsPerson, onPaceToKeep, partsProblem, peopleIn, pocket, rupees, saveMine, shownPaise, today, withPaper, type Book, type Line,
} from "./book.ts";
import { byId, h } from "./dom.ts";
import { MEANING, NEXT_MEANING, SAMPLES } from "./samples.ts";
import { record, Silent, Speaker, type Recording } from "./voice.ts";

const LANGUAGES = Object.keys(SAMPLES) as Language[];

// The book on screen

type Which = "example" | "mine";
const books: Record<Which, Book> = { example: exampleBook(today()), mine: loadMine() ?? emptyBook() };
let which: Which = books.mine.entries.length || books.mine.settings.opening !== null ? "mine" : "example";
const book = () => books[which];
/** False once this browser has refused to save. The book then lives as long as the page. */
let canSave = true;

let shownMonth = today().slice(0, 7);
let showsAllDays = false;
/** Ids of what was just logged, so the eye finds them in the list. */
let fresh = new Set<string>();

/** Every change to a book goes through here. Another tab may have changed the saved one, so that is read first. */
function change(name: Which, edit: (b: Book) => void): void {
  if (name === "mine" && canSave) books.mine = loadMine() ?? books.mine;
  edit(books[name]);
  if (name === "mine" && canSave && !saveMine(books.mine)) {
    canSave = false;
    snack("This browser won't let Mudra save. Your book will be gone when you close the page.");
  }
  if (name === which) renderBook();
}

function open(next: Which): void {
  which = next;
  talk = [];
  shownMonth = today().slice(0, 7);
  showsAllDays = false;
  fresh = new Set();
  leaveTurn();
  show({ at: "idle" });
  renderBook();
}

function remove(ids: string[], told: string): void {
  snack(told, takeOut(which, ids));
}

/** Returns what puts them back. */
function takeOut(from: Which, ids: string[]): () => void {
  let before: Line[] = [];
  change(from, (b) => {
    before = b.entries;
    b.entries = before.filter((e) => !ids.includes(e.id));
  });
  checkPaper();
  return () => {
    change(from, (b) => { b.entries = putBack(b.entries, before, ids); });
    focusOn(ids[0] ?? "", "entries-title");
  };
}

/** Only what was removed comes back, in its old place. Anything done since then stays. */
function putBack(now: Line[], before: Line[], ids: string[]): Line[] {
  const still = new Map(now.map((e) => [e.id, e]));
  const old = new Set(before.map((e) => e.id));
  return [
    ...before.filter((e) => ids.includes(e.id) || still.has(e.id)).map((e) => still.get(e.id) ?? e),
    ...now.filter((e) => !old.has(e.id)),
  ];
}

/** The page redraws its lists, so whoever uses a keyboard is put back where they were. */
function focusOn(key: string, otherwise: string): void {
  const target = document.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`) ?? byId(otherwise);
  target.focus({ preventScroll: true });
}

// One turn: hear it, understand it, then do it or answer it

type Turn = { /** The bill to look at meanwhile. */ paper?: Paper | null } & (
  | { at: "idle" | "listening" }
  | { at: "thinking"; heard: string | null }
  | ({ at: "done"; heard: string; question: string | null } & Did)
  | { at: "answered"; heard: string; text: string; language: Language; verdict: Verdict | null }
  | { at: "reading"; photo: HTMLCanvasElement }
  | { at: "bill"; paper: Paper; heard: string | null; question: string | null; also: string | null; did: Did | null; /** The bill itself is in the book now, or was changed there. */ wrote: boolean }
  | { at: "message"; text: string });

let turn: Turn = { at: "idle" };
/** The last few turns, so "no, it was 800" and "when, then?" make sense. A new visit starts a new talk. */
let talk: (Said & { at: number })[] = [];
const MOST_TURNS = 4;
/** After ten minutes a sentence starts a new talk. */
const recentTalk = () => talk.filter((t) => Date.now() - t.at < 600_000).map(({ said, reply }) => ({ said, reply }));
const remember = (into: Which, said: string, reply: string) => {
  if (into === which) talk = [...talk, { said, reply, at: Date.now() }].slice(-MOST_TURNS);
};
/** The last thing said was undone, so the next sentence must not lean on it. */
function forgetLast(did: Did): void {
  const last = talk.pop();
  if (last) talk.push({ ...last, reply: did.logged ? `${TAKEN_BACK} ${did.lines.map((l) => l.title).join(", ")} is not in the book` : "Put back as it was" });
}
const inWords = (e: Entry) => [`${e.title} ${rupees(shownPaise(e))}`, detail(e)].filter(Boolean).join(", ");
/** The turn on screen. An older one still finishes, so what was said is never lost. */
let current: Asked | null = null;
let voicePlaying = false;
let hasVoice = false;
const speaker = new Speaker((playing) => {
  voicePlaying = playing;
  renderVoice();
});

/** What a sentence did to the book, one line for each thing. */
interface Did {
  lines: { title: string; more: string; id?: string }[];
  /** The entries it wrote or changed. */
  ids: string[];
  logged: boolean;
  /** False when something has changed since then and so was left alone. null when the sentence did nothing. */
  undo: (() => boolean) | null;
}
const LEFT_ALONE = "It was changed again after that, so it stays as it is now.";

interface Asked {
  into: Which;
  recording?: Recording;
  cancel: AbortController;
}

class Refused extends Error {}
const FAILED = "That didn't work. Try again.";
const quote = (text: string) => `"${text.length > 60 ? `${text.slice(0, 57)}...` : text}"`;

/** Sentences go one at a time, because the next one may lean on what the last one wrote. */
let queue: Promise<unknown> = Promise.resolve();
async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const before = queue;
  const mine = before.then(work);
  queue = mine.catch(() => null);
  return mine;
}

/** Stops listening and speaking. A sentence already on its way still lands in its book. */
function leaveTurn(): void {
  current?.recording?.cancel();
  current = null;
  speaker.forget();
  hasVoice = false;
}

async function post(path: string, body: BodyInit, cancel: AbortController, json = false): Promise<Response> {
  const timer = setTimeout(() => cancel.abort(new DOMException("Too slow", "TimeoutError")), 40_000);
  const response = await fetch(path, {
    method: "POST", body, signal: cancel.signal, ...(json && { headers: { "Content-Type": "application/json" } }),
  }).finally(() => clearTimeout(timer));
  if (response.ok) return response;
  const { error } = (await response.json().catch(() => ({}))) as { error?: string };
  throw new Refused(error ?? "failed");
}

/** A bill read from a photo. What is said next may be about who had what on it. */
interface Paper extends Kept {
  into: Which;
  at: number;
  /** Its entry, once it is in the book, and the bill as that entry keeps it. */
  id: string | null;
  kept: Kept | null;
  /** The made-up bill, which comes with a sentence to try. */
  example: boolean;
}
let paper: Paper | null = null;

/** The bill that a sentence for this book can be about. */
function paperFor(into: Which): Paper | null {
  // As long as it is on the screen, people talk about it.
  if (!paper || paper.into !== into || (turn.paper !== paper && Date.now() - paper.at > 600_000)) return null;
  if (!paper.id) return paper;
  // Deleted, or shared in another way by hand, so the split no longer tells what the book says.
  const kept = books[into].entries.find((e) => e.id === paper!.id)?.paper;
  if (!kept || kept.edited) return null;
  return kept === paper.kept ? paper : Object.assign(paper, kept, { kept });
}
/** The bill that an older entry came from. */
function paperOf(into: Which, id: string | null): Paper | null {
  const kept = books[into].entries.find((e) => e.id === id)?.paper;
  return kept ? { ...kept, kept, into, id, at: Date.now(), example: false } : null;
}
/** After a change by hand the bill on the screen follows its entry, or leaves when the two no longer agree. */
function checkPaper(): void {
  if (!paper?.id) return;
  const shown = turn.paper === paper && turn.at === "bill";
  const now = paperFor(paper.into);
  if (!now) paper = null;
  if (shown) show(now ? { at: "bill", paper: now, heard: null, question: null, also: null, did: null, wrote: false } : { at: "idle" });
}

/** Smaller, upright, and without the place and time a phone writes into its photos. */
async function shrink(photo: Blob): Promise<HTMLCanvasElement> {
  const full = await createImageBitmap(photo);
  const scale = Math.min(1, 2000 / Math.max(full.width, full.height));
  const small = h("canvas", { width: Math.round(full.width * scale), height: Math.round(full.height * scale), className: "photo", role: "img", ariaLabel: "The photo" });
  small.getContext("2d")!.drawImage(full, 0, 0, small.width, small.height);
  full.close();
  return small;
}

async function readBill(getPhoto: () => Promise<Blob>, example = false): Promise<void> {
  leaveTurn();
  const mine: Asked = { into: which, cancel: new AbortController() };
  current = mine;
  const onScreen = () => mine === current;
  show({ at: "thinking", heard: null });
  try {
    const photo = await shrink(await getPhoto());
    if (!onScreen()) return;
    show({ at: "reading", photo });
    const form = new FormData();
    form.set("today", today());
    const file = await new Promise<Blob | null>((done) => photo.toBlob(done, "image/jpeg", 0.85));
    if (!file) throw new DOMException("The photo is empty", "InvalidStateError");
    form.set("photo", file, "bill.jpg");
    const { bill, why } = (await (await post("/api/bill", form, mine.cancel)).json()) as { bill: Bill | null; why?: string };
    if (!onScreen()) return;
    if (!bill) {
      return show({ at: "message", text: why === "not rupees" ? "This bill isn't in rupees, and Mudra only counts rupees." : "I can't see a bill in that photo. Try again from closer, in good light." });
    }
    paper = { bill, split: nobody(bill), into: mine.into, at: Date.now(), id: null, kept: null, example };
    show({ at: "bill", paper, heard: null, question: stillOpen(bill, paper.split), also: null, did: null, wrote: false });
  } catch (error) {
    if (onScreen()) show({ at: "message", text: explain(error) });
  }
}

/** Does to the book what was said about a bill, and shows both. */
function settle(p: Paper, { heard, bill, split, question, done, also }: Shared, seen: boolean): Did | null {
  const { bill: oldBill, split: oldSplit, id: oldId, kept: oldKept } = p;
  Object.assign(p, { bill, split, at: Date.now() });
  const acted = done && act(p.into, done, seen);
  // The same sentence can write other things too, like "Auto 80, and the biryani was Amit's".
  const now = JSON.stringify({ bill, split });
  const entry = acted && books[p.into].entries.find((e) => acted.ids.includes(e.id) && JSON.stringify(e.paper) === now);
  const wrote = !!entry || !!done?.removed.includes(oldId ?? "");
  if (wrote) Object.assign(p, { id: entry?.id ?? null, kept: entry?.paper ?? null });
  // Taking it back brings back the bill as it was before that sentence, too.
  const did = acted && {
    ...acted, undo: acted.undo && (() => {
      const all = acted.undo!();
      Object.assign(p, { bill: oldBill, split: oldSplit, id: oldId, kept: oldKept });
      return all;
    }),
  };
  if (seen) show({ at: "bill", paper: p, heard: heard || null, question, also, did, wrote });
  return did;
}

function explain(error: unknown): string {
  if (error instanceof Silent) return "I didn't hear anything. Press the coin and try again.";
  if (error instanceof Refused) {
    switch (error.message) {
      case "used_up_today": return "Mudra has used up today's Sarvam credits. It can listen again after midnight, India time. Until then you can add entries by hand.";
      case "your_share_is_used": return "You've used your share of today's Sarvam credits. You can talk to Mudra again after midnight, India time.";
      case "slow_down": case "busy": return "Too many at once. Try again in a minute.";
      default: return FAILED;
    }
  }
  if (error instanceof DOMException) {
    switch (error.name) {
      case "NotAllowedError": return "Your browser is blocking the microphone. Allow it for this page, or type below.";
      case "NotFoundError": return "I can't find a microphone. You can type below.";
      case "InvalidStateError": case "EncodingError": return "This browser can't open that photo. Try a JPEG or PNG.";
      case "TimeoutError": return "That took too long. Try again.";
    }
  }
  if (!navigator.onLine) return "You're offline. Mudra needs the internet to understand you.";
  return FAILED;
}

async function take(getWords: (mine: Asked) => Promise<Blob | string | null>): Promise<void> {
  const mine: Asked = { into: which, cancel: new AbortController() };
  current = mine;
  const onScreen = () => mine === current;
  const table = turn.paper;
  /** What is waiting for a reply. If that fails out of sight, it has to be told. */
  let waiting: string | null = null;
  let typed = "";
  try {
    const words = await getWords(mine);
    if (typeof words === "string") typed = words;
    if (!onScreen() || !words) return;
    show({ at: "thinking", heard: typeof words === "string" ? words : null, paper: table });

    waiting = typeof words === "string" ? quote(words) : "Your earlier sentence";
    const reply = await inTurn(async () => {
      mine.cancel.signal.throwIfAborted();
      const asked = books[mine.into];
      const about = paperFor(mine.into);
      const form = new FormData();
      // The latest bills come along, so "the biryani was mine" still makes sense tomorrow.
      const bills = new Set(asked.entries.filter((e) => e.paper).slice(-10));
      form.set("meta", JSON.stringify({
        today: today(), entries: asked.entries.map((e) => (e.paper && !bills.has(e) ? { ...e, paper: undefined } : e)), settings: asked.settings, talk: mine.into === which ? recentTalk() : [],
        bill: about && { bill: about.bill, split: about.split, id: about.id },
      }));
      if (typeof words === "string") form.set("text", words);
      else form.set("audio", words, `speech.${{ "audio/mp4": "m4a", "audio/ogg": "ogg" }[words.type] ?? "webm"}`);
      const got = (await (await post("/api/listen", form, mine.cancel)).json()) as Reply;
      waiting = null;
      if (got.type === "bill") {
        const meant = about && about.id === got.id ? about : paperOf(mine.into, got.id) ?? { bill: got.bill, split: got.split, into: mine.into, at: Date.now(), id: null, kept: null, example: false };
        // A bill that still waits for who had what stays the one to go back to.
        if (!about || about.id) paper = meant;
        const did = settle(meant, got, onScreen());
        const told = [...(did?.lines.map((l) => `${l.title}. ${l.more}`) ?? []), got.question, got.also].filter(Boolean).join(". ");
        remember(mine.into, got.heard, `${did?.logged ? "Written in the book: " : ""}${told}`);
        if (!onScreen()) snack(told, did?.undo ? () => { if (!did.undo?.()) snack(LEFT_ALONE); } : undefined);
      } else if (got.type === "done") {
        const did = act(mine.into, got, onScreen());
        const told = [...did.lines.map((l) => `${l.title}. ${l.more}`), got.question].filter(Boolean).join(". ");
        remember(mine.into, got.heard, `${did.logged ? "Written in the book: " : ""}${told}`);
        if (onScreen()) show({ at: "done", heard: got.heard, question: got.question, ...did });
        else snack([...did.lines.map((l) => `${l.title}.`), mine.into === "mine" ? "This is in My book." : "This is in the example book.", got.question].filter(Boolean).join(" "), did.undo ? () => { if (!did.undo?.()) snack(LEFT_ALONE); } : undefined);
      } else if (got.type === "answer") {
        remember(mine.into, got.heard, got.text);
        // The next sentence is on screen already, but this may be a question that needs an answer.
        if (!onScreen()) snack(`${quote(got.heard)}: ${got.text}`);
      }
      return got;
    });

    if (reply.type === "nothing") {
      const text = explain(new Silent());
      if (onScreen()) show({ at: "message", text, paper: table });
      else snack(text);
    } else if (reply.type === "answer" && onScreen()) {
      show({ at: "answered", heard: reply.heard, text: reply.text, language: reply.language, verdict: reply.verdict });
      // The answer is already on screen, so a missing voice is not an error.
      const voice = await post("/api/say", JSON.stringify({ text: reply.text, language: reply.language }), mine.cancel, true)
        .then((r) => r.blob()).catch(() => null);
      if (!onScreen() || !voice) return;
      hasVoice = true;
      await speaker.play(voice);
      renderVoice();
    }
  } catch (error) {
    const why = explain(error);
    const cancelled = error instanceof DOMException && error.name === "AbortError";
    if (onScreen()) {
      show({ at: "message", text: why, paper: table });
      // So it can be sent again without typing it again.
      if (typed && !typedText.value) typedText.value = typed;
    }
    else if (waiting && !cancelled) snack(`${waiting} didn't go through. ${why === FAILED ? "Try again." : why}`);
  }
}

/** Does to the book what was said, and says what changed. */
function act(into: Which, r: Done, seen: boolean): Did {
  const added = r.added.map(line);
  const next = new Map(r.changed.map((e) => [e.id, { ...line(e), id: e.id! }]));
  let before: Line[] = [];
  let had = books[into].settings;
  let opening = had.opening;
  change(into, (b) => {
    before = b.entries;
    had = b.settings;
    for (const e of before) if (next.has(e.id)) next.set(e.id, withPaper(e, next.get(e.id)!));
    b.entries = [...before.filter((e) => !r.removed.includes(e.id)).map((e) => next.get(e.id) ?? e), ...added];
    if (r.hand !== null) {
      opening = openingFor(r.hand, b.entries);
      b.settings = { ...b.settings, opening };
    }
    if (r.goal) b.settings = { ...b.settings, goal: r.goal.amount, aim: r.goal.aim };
    if (seen) {
      fresh = new Set([...added, ...before.filter((e) => next.has(e.id))].map((e) => e.id));
      shownMonth = today().slice(0, 7);
    }
  });
  const was = before.filter((e) => next.has(e.id));
  const gone = before.filter((e) => r.removed.includes(e.id));

  const lines = [
    ...added.map((e) => ({
      id: e.id, title: `${e.title} ${rupees(shownPaise(e))}`,
      more: [detail(e), e.day === today() ? null : dayTitle(e.day)].filter(Boolean).join(". ") || "In the book",
    })),
    ...was.map((old) => {
      const now = next.get(old.id)!;
      const moved = old.day !== now.day && `Moved from ${onDay(old.day)} to ${onDay(now.day)}`;
      return { id: old.id, title: inWords(now), more: [inWords(old) !== inWords(now) && `It was ${inWords(old)}`, moved].filter(Boolean).join(". ") || (old.category === now.category ? "The amounts stay the same" : `Now under ${categoryName(now.category)}`) };
    }),
    ...gone.map((e) => ({ title: `Taken out: ${e.title}`, more: `${inWords(e)}, ${onDay(e.day)}` })),
    ...(r.hand !== null ? [{ title: `${rupees(r.hand * 100)} in hand`, more: "Mudra counts on from here" }] : []),
    ...(r.goal ? [goalLine(r.goal)] : []),
  ];
  const did = added.length + was.length + gone.length > 0 || r.hand !== null || r.goal !== null;
  if (!did) return { lines: [{ title: "That entry is gone", more: "It isn't in the book any more" }], ids: [], logged: false, undo: null };
  return {
    lines, ids: [...added, ...was].map((e) => e.id), logged: added.length > 0,
    undo: () => {
      let all = true;
      const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b) || (all = false);
      change(into, (b) => {
        const old = new Map(was.map((e) => [e.id, e]));
        const mine = new Set(added.map((e) => e.id));
        const left = b.entries.filter((e) => !mine.has(e.id)).map((e) => {
          const first = old.get(e.id);
          return first && same(e, next.get(e.id)) ? first : e;
        });
        const still = new Set(b.entries.map((e) => e.id));
        if ([...old.keys(), ...mine].some((id) => !still.has(id))) all = false;
        b.entries = putBack(left, before, gone.map((e) => e.id));
        if (r.hand !== null && same(b.settings.opening, opening)) b.settings = { ...b.settings, opening: had.opening };
        if (r.goal && same([b.settings.goal, b.settings.aim ?? null], [r.goal.amount, r.goal.aim])) b.settings = { ...b.settings, goal: had.goal, aim: had.aim ?? null };
      });
      return all;
    },
  };
}

function goalLine({ amount, aim }: NonNullable<Done["goal"]>): { title: string; more: string } {
  if (aim) return { title: `${aim.title}: ${rupees(aim.amount * 100)}`, more: `Keep ${rupees(amount * 100)} a month until ${dayText(aim.by, { month: "long", year: "numeric" })}` };
  return amount ? { title: `Goal: ${rupees(amount * 100)} a month`, more: "Mudra checks it before you buy" }
    : { title: "No savings goal", more: "Say one whenever you like" };
}
/** The day in the middle of a sentence. */
const onDay = (day: string) => (day >= addDays(today(), -1) && day <= today() ? dayTitle(day).toLowerCase() : dayTitle(day));

function press(): void {
  if (turn.at === "listening") return current?.recording?.finish();
  if (turn.at === "thinking" || turn.at === "reading") {
    current?.cancel.abort();
    leaveTurn();
    return turn.paper ? showAgain(turn.paper) : show({ at: "idle" });
  }
  leaveTurn();
  speaker.allow();
  show({ at: "listening", paper: turn.paper });
  void take((mine) => {
    mine.recording = record((level) => coin.style.setProperty("--level", level.toFixed(2)));
    return mine.recording.audio;
  });
}

/** Back to a bill that is still being split. */
const showAgain = (p: Paper) => show({ at: "bill", paper: p, heard: null, question: stillOpen(p.bill, p.split) ?? (p.id ? null : "Who paid most of it?"), also: null, did: null, wrote: false });

function say(text: string): void {
  leaveTurn();
  speaker.allow();
  void take(async () => text);
}

// The counter: what is happening in this turn

const coin = byId<HTMLButtonElement>("coin");
const stage = byId("stage");
const typedText = byId<HTMLInputElement>("typed-text");

const COIN = {
  idle: ["Speak", "Speak"],
  listening: ["Listening", "Listening. Press when you're done"],
  thinking: ["Thinking", "Thinking. Press to cancel"],
  reading: ["Reading", "Reading the bill. Press to cancel"],
  bill: ["Speak", "Speak"],
  done: ["Speak", "Speak"],
  answered: ["Speak", "Speak"],
  message: ["Speak", "Speak"],
} as const;

function show(next: Turn): void {
  turn = next;
  const [label, name] = COIN[next.at];
  coin.dataset.state = next.at === "reading" ? "thinking" : next.at;
  coin.setAttribute("aria-label", name);
  byId("coin-label").textContent = label;
  // The button that was pressed is about to go, so whoever uses a keyboard goes on from the result.
  const inUse = document.activeElement?.closest("#stage, #samples, #snap") != null;
  byId("samples").hidden = next.at !== "idle";
  byId("snap").hidden = next.at === "listening" || next.at === "thinking" || next.at === "reading" || next.at === "bill" || next.at === "answered";
  stage.replaceChildren(...stageFor(next));
  if (inUse) stage.focus({ preventScroll: true });
  renderVoice();
  // On a phone the text box is below the coin, so the result could appear above the screen.
  if (next.at !== "idle" && stage.getBoundingClientRect().top < 0) stage.scrollIntoView({ block: "start", behavior: glide() });
}
const glide = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth");

const heard = (text: string) => h("p", { className: "heard" }, `"${text}"`);

function stageFor(t: Turn): HTMLElement[] {
  // The bill stays in sight, because people read it while they say who had what.
  return t.at === "bill" ? billStage(t) : [...wordsFor(t), ...(t.paper ? [sheet(t.paper)] : [])];
}

function wordsFor(t: Exclude<Turn, { at: "bill" }>): HTMLElement[] {
  switch (t.at) {
    case "idle":
      return [
        h("h1", {}, "Ask before you buy"),
        h("p", { className: "lead" }, "Say what you spent, lent or earned, in any of 11 languages. Mudra keeps the book, so it can tell you what you can afford."),
        ...[backToBill()].filter((button) => button !== null),
      ];
    case "listening":
      return [h("p", { className: "big" }, "Go on, I'm listening"), h("p", { className: "lead" }, "It stops when you go quiet.")];
    case "thinking":
      return t.heard ? [heard(t.heard)] : [h("p", { className: "big" }, "One moment")];
    case "reading":
      return [t.photo, h("p", { className: "big" }, "Reading the bill")];
    case "done":
      return [
        heard(t.heard),
        h("ul", { className: "logged" }, ...t.lines.map((l) =>
          h("li", {}, h("span", { className: "big" }, l.title), h("span", {}, l.more)))),
        ...(t.question ? [h("p", { className: "ask" }, t.question)] : []),
        h("p", { className: "after" }, ...(t.logged ? sayNext(t.heard, "fix") : []), t.undo !== null && h("button", {
          type: "button", className: "on-gold",
          onclick: () => {
            snack(t.undo?.() ? "Back as it was." : LEFT_ALONE);
            forgetLast(t);
            show({ at: "idle" });
          },
        }, "Undo"), backToBill(), tryAnother()),
      ];
    case "answered":
      return [
        heard(t.heard),
        h("p", { className: t.text.length > 70 ? "big answer long" : "big answer", lang: t.language }, t.text),
        ...(t.verdict ? [working(t.verdict)] : []),
        h("p", { className: "after" }, ...(t.verdict && t.verdict.verdict !== "yes" ? sayNext(t.heard, "when") : []), h("button", {
          type: "button", className: "on-gold", id: "voice", hidden: true,
          onclick: () => { if (voicePlaying) speaker.stop(); else void speaker.again(); },
        }), backToBill(), tryAnother()),
      ];
    case "message":
      return [h("p", { className: "big" }, t.text), h("p", { className: "after" }, backToBill(), tryAnother())];
  }
}

function billStage({ paper: p, heard: said, question, also, did, wrote }: Extract<Turn, { at: "bill" }>): HTMLElement[] {
  // When the user paid, everyone else owes their part. Else there is only one thing to know: what they owe.
  const people = wrote && p.id && !p.split.payer ? portions(p.bill, p.split).filter((one) => one.paise > 0) : [];
  const twin = said || wrote || p.id ? null : books[p.into].entries.find((e) => e.day === p.bill.day && e.amount === p.bill.total);
  const friend = peopleIn(books[p.into]).find((one) => one.name !== UNNAMED)?.name ?? "Rahul";
  const first = p.bill.lines.length > 1 && (p.bill.category === "food" || p.bill.category === "groceries") ? `"${p.bill.lines[0]!.name} was mine, ${friend} and I shared the rest"` : `"half is ${friend}'s"`;
  const undo = did?.undo;
  /** With several people, what each one pays is in the table below. */
  const lineOf = (l: Did["lines"][number]) => (people.length > 1 && l.id === p.id
    ? [`${p.bill.shop} ${rupees(toPaise(p.bill.total))}`, did!.logged ? dayTitle(p.bill.day) : l.more] : [l.title, l.more]);
  return [
    ...(said ? [heard(said)] : []),
    ...(did?.lines ?? []).map(lineOf).map(([title, more]) => h("p", {}, h("span", { className: "big" }, title!), h("br"), more!)),
    ...(question ? [h("p", { className: wrote ? "ask" : "big" }, question)] : []),
    ...(also ? [h("p", { className: "ask" }, also)] : []),
    ...(!said && !wrote && !p.id ? [h("p", { className: "lead" }, `Say it, like ${first}.`)] : []),
    ...(twin ? [h("p", { className: "ask" }, `Your book already has ${twin.title} for ${rupees(toPaise(twin.amount))} on that day.`)] : []),
    ...(people.length > 1 ? [h("table", { className: "working" },
      h("caption", { className: "unseen" }, "What each one's part is"),
      h("tbody", {}, ...people.map((one) => h("tr", {}, h("th", { scope: "row" }, one.name === ME ? "Your part" : one.name === UNNAMED ? "Your friends owe you" : `${one.name} owes you`), h("td", {}, rupees(one.paise))))))] : []),
    // The bill is there to look things up, and it can be long. So the buttons come before it.
    h("p", { className: "after" },
      ...(p.example && !said ? [nextButton(SAMPLES[exampleLanguage()].next.bill, exampleLanguage(), NEXT_MEANING.bill)] : []),
      undo ? h("button", {
        type: "button", className: "on-gold",
        onclick: () => {
          const all = undo();
          snack(all ? "Back as it was." : LEFT_ALONE);
          forgetLast(did);
          if (all) return showAgain(p);
          paper = null;
          show({ at: "idle" });
        },
      }, "Undo") : null,
      p.id || wrote ? null : h("button", {
        type: "button", className: "on-gold",
        onclick: () => {
          const split = allMine(p.bill);
          const entry = entryFor(p.bill, split)!;
          const done = settle(p, {
            type: "bill", heard: "", id: null, bill: p.bill, split, question: null, also: null,
            done: { type: "done", heard: "", added: [{ ...entry, paper: { bill: p.bill, split }, effect: effectOf(entry) }], changed: [], removed: [], hand: null, goal: null, question: null },
          }, true);
          if (done) remember(p.into, "All of this bill was mine", `Written in the book: ${done.lines.map((l) => `${l.title}. ${l.more}`).join(". ")}`);
        },
      }, "All mine"), wrote || p.id ? tryAnother() : h("button", {
        type: "button", className: "on-gold",
        onclick: () => {
          paper = null;
          leaveTurn();
          show({ at: "idle" });
        },
      }, "Cancel")),
    sheet(p, wrote),
  ];
}

/** The bill as it was read, with who had what. named: its name is above it already. */
function sheet({ bill, split, edited }: Paper, named = false): HTMLElement {
  const more = extras(bill);
  const begun = !edited && split.who.some((who) => who.length > 0);
  const row = (name: string, paise: number, small: string | null = null, className = "") =>
    h("tr", { className }, h("th", { scope: "row" }, name, small !== null && h("small", {}, small)), h("td", {}, rupees(paise)));
  return h("div", { className: "sheet", tabIndex: 0, role: "region", ariaLabel: "The bill" },
    h("table", {},
      h("caption", { className: named ? "unseen" : "" }, h("strong", {}, bill.shop), h("br"), `${dayTitle(bill.day)}, under ${categoryName(bill.category)}`),
      h("tbody", {},
        ...bill.lines.map((l, i) => row(l.count > 1 ? `${l.name}\u00a0×\u00a0${l.count}` : l.name, toPaise(l.amount), begun ? whoText(split.who[i]!, l.count) : null)),
        more !== 0 && row(!addsUp(bill) ? "Difference" : Math.abs(more) < 100 ? "Round off" : more > 0 ? "Tax and charges" : "Discount", more),
        row("Paid", toPaise(bill.total), bill.lines.length || !begun ? null : whoText(split.who[0]!), "sum"))),
    !addsUp(bill) && h("p", {}, "These lines don't add up to what was paid. If Mudra read something wrong, say what is right."));
}

/** "You 1, Rahul 3", or "Rahul 70%" */
function whoText(who: Eater[], count = 1): string {
  const pieces = (n: number | null) => (n === null ? "" : Number.isInteger(n) ? ` ${n}` : ` ${Math.round((n / count) * 100)}%`);
  const friends = who.filter((e) => e.name === UNNAMED).length;
  const names = who.filter((e) => e.name !== UNNAMED).map((e) => `${e.name === ME ? "You" : e.name === SOMEONE ? "someone else" : e.name}${pieces(e.pieces)}`);
  return [...names, ...(friends ? [friends > 1 ? `${friends} friends` : who.length > 1 ? "a friend" : "Friends"] : [])].join(", ") || "Not said yet";
}

const nextButton = (text: string, language: Language, meaning: string) =>
  h("button", { type: "button", className: "next", onclick: () => say(text) },
    h("span", { lang: language }, text), language !== "en-IN" && h("small", {}, meaning));

/** After an example, the sentence most people would say next. It shows that Mudra remembers. */
function sayNext(said: string, what: "fix" | "when"): HTMLElement[] {
  const example = LANGUAGES.find((l) => SAMPLES[l].says[what === "fix" ? 0 : 1] === said);
  if (!example) return [];
  return [nextButton(SAMPLES[example].next[what], example, NEXT_MEANING[what])];
}

/** A bill that still waits for who had what, while something else is on the screen. */
function backToBill(): HTMLElement | null {
  const open = paperFor(which);
  return open && !open.id ? h("button", { type: "button", className: "on-gold", onclick: () => { leaveTurn(); showAgain(open); } }, "Back to the bill") : null;
}

const tryAnother = () => h("button", {
  type: "button", className: "on-gold",
  onclick: () => {
    leaveTurn();
    show({ at: "idle" });
    byId("sample-list").querySelector("button")?.focus({ preventScroll: true });
  },
}, "Show examples");

function renderVoice(): void {
  const button = document.getElementById("voice");
  if (!button) return;
  button.hidden = !hasVoice;
  button.textContent = voicePlaying ? "Stop" : "Hear it again";
}

/** The sums behind "can I buy it", as code worked them out. */
function working(v: Verdict): HTMLElement {
  const end = lastOfMonth(today().slice(0, 7));
  // The usual spending is an estimate, so paise beside it would only be noise. Without it the sum is exact.
  const whole = (paise: number) => (v.restOfMonth ? Math.round(paise / 100) * 100 : paise);
  const [inHand, price, left] = [whole(v.inHand), whole(v.price), whole(v.left)];
  // Worked back from the rounded rows, so the column adds up to the rupee.
  const rest = inHand - price - left;
  const row = (name: string, paise: number, className = "") =>
    h("tr", { className }, h("th", { scope: "row" }, name), h("td", {}, rupees(paise)));
  const buyIn = (name: string, month: string | null) =>
    month && h("tr", {}, h("th", { scope: "row" }, name), h("td", {}, dayText(`${month}-01`, { month: "long", year: "numeric" })));
  return h("table", { className: "working" },
    h("caption", { className: "unseen" }, "How Mudra worked it out"),
    h("tbody", {},
      row("In hand now", inHand),
      row("If you buy it", -price),
      rest !== 0 && row("Your usual spending until month end", -rest),
      row(`Left on ${dayText(end, { day: "numeric", month: "long" })}`, left, "sum"),
      v.goal > 0 && row("Your savings goal", v.goal),
      buyIn("Pause the goal, and you can buy it in", v.sooner),
      buyIn(v.goal > 0 ? "Keep the goal, and you can buy it in" : "You can buy it in", v.from)));
}

// The book

function renderBook(): void {
  for (const radio of document.querySelectorAll<HTMLInputElement>('input[name="book"]')) radio.checked = radio.value === which;
  byId("note").textContent = which === "example"
    ? "This is a made-up month to try things on. Switch to My book to keep your own."
    : "Saved in this browser.";
  renderHand();
  renderPeople();
  renderSpending();
  renderEntries();
}

function renderHand(): void {
  const b = book();
  const m = month(b.entries, today());
  const keep = onPaceToKeep(b, today());
  const goal = b.settings.goal * 100;
  const aim = b.settings.aim;
  const pace = keep === null ? null
    : keep < 0 ? `At this pace you'll spend ${about(-keep)} more than you earn this month.`
    : !goal ? `At this pace you'll keep ${about(keep)} this month.`
    : keep >= goal ? `At this pace you'll keep ${about(keep)} this month, enough for your ${about(goal)} goal.`
    : `At this pace you'll keep ${about(keep)} this month, ${about(goal - keep)} short of your goal.`;
  const paise = pocket(b.entries, b.settings);
  const inHand = h("dd", {}, rupees(paise));
  inHand.style.setProperty("--letters", String(rupees(paise).length));
  const figure = (name: string, paise: number) => h("div", {}, h("dt", {}, name), h("dd", {}, about(paise)));
  byId("hand").replaceChildren(
    h("dl", {},
      h("div", { className: "in-hand" }, h("dt", {}, "In hand"), inHand),
      figure("Spent this month", m.now.spend),
      figure("Earned this month", m.now.income)),
    ...(aim ? [h("p", {}, `${aim.title}: ${rupees(aim.amount * 100)} by ${dayText(aim.by, { month: "long", year: "numeric" })}. That takes ${about(goal)} a month.`)] : []),
    ...(pace ? [h("p", {}, pace)] : []),
    ...(!knowsMoney(b.entries, b.settings) ? [h("p", {}, "Mudra can't tell you what you can afford until it knows how much money you have now. ",
      h("button", { type: "button", className: "quiet", onclick: openSettings }, "Set it"))] : []),
  );
}

function renderPeople(): void {
  const people = peopleIn(book());
  const group = (title: string, some: typeof people) => some.length === 0 ? [] : [
    h("h3", {}, h("span", {}, title), h("span", {}, rupees(some.reduce((sum, p) => sum + Math.abs(p.paise), 0)))),
    ...some.map(personRow),
  ];
  byId("people").replaceChildren(...(people.length
    ? [...group("They owe you", people.filter((p) => p.paise > 0)), ...group("You owe", people.filter((p) => p.paise < 0))]
    : [h("p", { className: "empty" }, "Nobody owes anybody.")]));
}

function personRow({ name, paise }: { name: string; paise: number }): HTMLElement {
  const theirs = book().entries.filter((e) => effectOf(e).debts.some((d) => d.name.toLowerCase() === name.toLowerCase())).reverse();
  return h("details", { className: "person" },
    h("summary", {}, h("span", {}, name), h("span", { className: "amount" }, rupees(Math.abs(paise)))),
    h("ul", {}, ...theirs.slice(0, 5).map((e) =>
      h("li", {}, `${e.title}, ${dayText(e.day, { day: "numeric", month: "short" })}. ${detail(e) ?? ""}`))),
    h("button", {
      type: "button", className: "quiet",
      onclick: () => {
        const settled = line({
          day: today(), kind: paise > 0 ? "got_back" : "paid_back", amount: Math.abs(paise) / 100, title: "Settled",
          category: "other", people: [{ name, share: null }], heads: null, my_share: null,
        });
        const from = which;
        fresh = new Set([settled.id]);
        change(from, (b) => { b.entries.push(settled); });
        snack(paise > 0 ? `${name} paid you ${rupees(paise)}.` : `You paid ${name} ${rupees(-paise)}.`, () => {
          change(from, (b) => { b.entries = b.entries.filter((e) => e.id !== settled.id); });
          byId("people-title").focus({ preventScroll: true });
        });
        byId("people-title").focus({ preventScroll: true });
      },
    }, paise > 0 ? "They paid me back" : "I paid it back"));
}

function renderSpending(): void {
  const b = book();
  const thisMonth = today().slice(0, 7);
  const months = [...new Set([thisMonth, ...b.entries.map((e) => e.day.slice(0, 7))])].sort().reverse();
  if (!months.includes(shownMonth)) shownMonth = thisMonth;
  const select = byId<HTMLSelectElement>("month");
  select.hidden = months.length < 2;
  select.replaceChildren(...months.map((m) =>
    h("option", { value: m, selected: m === shownMonth }, dayText(`${m}-01`, { month: "long", year: "numeric" }))));

  // Up to the same day last month, so a month that is half over isn't compared with a whole one.
  const until = shownMonth === thisMonth ? today() : lastOfMonth(shownMonth);
  const { now, before } = month(b.entries, until);
  // A category with nothing this month still counts if it had something last month.
  const names = [...new Set([...Object.keys(now.categories), ...Object.keys(before.categories)])] as Category[];
  const rows = names.map((c): [Category, number] => [c, now.categories[c] ?? 0])
    .sort(([a, x], [b, y]) => y - x || (before.categories[b] ?? 0) - (before.categories[a] ?? 0));
  if (!rows.length) {
    return byId("spending").replaceChildren(h("p", { className: "empty" },
      shownMonth === thisMonth ? "Nothing spent yet." : "Nothing spent that month."));
  }

  const compares = before.count > 0;
  const longest = Math.max(...rows.map(([c, paise]) => Math.max(paise, before.categories[c] ?? 0)));
  const lastStart = `${addDays(`${shownMonth}-01`, -1).slice(0, 7)}-01`;
  const sameDay = [addDays(lastStart, Number(until.slice(8)) - 1), lastOfMonth(lastStart.slice(0, 7))].sort()[0]!;
  // Rows become grids on a narrow screen, which would hide the table from a screen reader without the roles.
  const table = h("table", { className: "bars", role: "table" },
    h("caption", { className: "unseen" }, "Spending by category"),
    h("thead", { role: "rowgroup" }, h("tr", { role: "row" },
      h("th", { role: "columnheader" }, h("span", { className: "unseen" }, "Category")),
      h("td", { className: "track", aria: { hidden: "true" } }),
      h("th", { role: "columnheader" }, shownMonth === thisMonth ? "So far" : "Spent"),
      compares && h("th", { role: "columnheader", className: "then" },
        h("i", { className: "tick" }), `By ${dayText(sameDay, { day: "numeric", month: "short" })}`))),
    h("tbody", { role: "rowgroup" }, ...rows.map(([category, paise]) => {
      const then = before.categories[category] ?? 0;
      const bar = h("span", { className: "bar" });
      bar.style.inlineSize = `${(paise / longest) * 100}%`;
      const tick = h("i", { className: "tick" });
      tick.style.insetInlineStart = `${(then / longest) * 100}%`;
      return h("tr", { role: "row" },
        h("th", { role: "rowheader" }, categoryName(category)),
        h("td", { className: "track", aria: { hidden: "true" } }, h("div", {}, paise > 0 && bar, compares && then > 0 && tick)),
        h("td", { role: "cell", className: "now" }, paise ? about(paise) : "nothing"),
        compares && h("td", { role: "cell", className: "then" }, then ? about(then) : "nothing"));
    })));
  byId("spending").replaceChildren(table);
}

const DAYS_AT_FIRST = 5;

function renderEntries(): void {
  const byDay = new Map<string, Line[]>();
  for (const e of [...book().entries].reverse()) byDay.set(e.day, [...(byDay.get(e.day) ?? []), e]);
  const days = [...byDay].sort(([a], [b]) => b.localeCompare(a));
  if (!days.length) {
    return byId("entries").replaceChildren(h("p", { className: "empty" }, "Press the coin and say what you spent. It shows up here."));
  }
  const shown = showsAllDays ? days : days.slice(0, DAYS_AT_FIRST);
  byId("entries").replaceChildren(
    ...shown.flatMap(([day, lines]) => [
      h("h3", {}, dayTitle(day)),
      h("ul", { className: "lines" }, ...lines.map((e) => h("li", {}, entryRow(e)))),
    ]),
    ...(shown.length < days.length ? [h("button", {
      type: "button", className: "quiet more",
      onclick: () => {
        showsAllDays = true;
        renderEntries();
        focusOn(days[DAYS_AT_FIRST]?.[1][0]?.id ?? "", "entries-title");
      },
    }, `Show all ${days.length} days`)] : []),
  );
}

function entryRow(e: Line): HTMLElement {
  const x = effectOf(e);
  const more = detail(e);
  const button = h("button", {
    type: "button", className: fresh.has(e.id) ? "entry fresh" : "entry", onclick: () => openEditor(e),
  },
    h("span", {}, e.title, more && h("small", {}, more)),
    h("span", { className: x.in ? "amount in" : "amount" }, x.in ? `+${rupees(x.in)}` : rupees(shownPaise(e))));
  button.dataset.key = e.id;
  return button;
}

// Dialogs

const dialog = byId<HTMLDialogElement>("dialog");
const field = (name: string, control: HTMLElement) => h("label", { className: "field" }, h("span", {}, name), control);
const moneyInput = (rupeeValue: number | null, more: Partial<HTMLInputElement> = {}) => h("input", {
  type: "number", inputMode: "decimal", min: "0", step: "0.01", value: rupeeValue === null ? "" : String(rupeeValue), ...more,
});

/** save gives the key of what to focus afterwards, or null to keep the dialog open. */
function openDialog(title: string, save: () => string | null, ...body: (HTMLElement | false)[]): void {
  dialog.replaceChildren(h("form", {
    onsubmit: (event: Event) => {
      event.preventDefault();
      const key = save();
      if (key === null) return;
      dialog.close();
      focusOn(key, "entries-title");
    },
  },
    h("h2", { id: "dialog-title" }, title),
    ...body,
    h("p", { className: "actions" },
      h("button", { type: "button", className: "quiet", onclick: () => dialog.close() }, "Cancel"),
      h("button", { type: "submit", className: "main" }, "Save"))));
  dialog.showModal();
}

function openSettings(): void {
  const name = which;
  const b = books[name];
  const hand = moneyInput(knowsMoney(b.entries, b.settings) ? pocket(b.entries, b.settings) / 100 : null, { placeholder: "0" });
  const goal = moneyInput(b.settings.goal || null, { placeholder: "0", step: "1" });
  const asShown = hand.value;
  openDialog("Settings", () => {
    change(name, ({ entries, settings }) => {
      // Entries keep counting from here, so the money before them is what makes today's figure right.
      if (hand.value !== asShown && hand.value !== "") {
        settings.opening = Math.round(Number(hand.value) * 100 - pocket(entries, { opening: 0, goal: 0 })) / 100;
      }
      const monthly = Number(goal.value) || 0;
      // A goal typed here replaces the one worked out from what they are saving for.
      if (monthly !== settings.goal) settings.aim = null;
      settings.goal = monthly;
    });
    return "settings";
  },
    field("Money you have now, in rupees", hand),
    field("Save each month, in rupees", goal),
    b.entries.length > 0 && h("button", {
      type: "button", className: "danger",
      onclick: () => {
        dialog.close();
        remove(b.entries.map((e) => e.id), "Every entry is deleted.");
        byId("entries-title").focus({ preventScroll: true });
      },
    }, "Delete every entry"));
}

function openEditor(entry: Line | null): void {
  const name = which;
  const e: Line = entry ?? line({
    day: today(), kind: "spent", amount: 0, title: "", category: "food", people: [], heads: null, my_share: null,
  });
  const amount = moneyInput(e.amount || null, { required: true, min: "0.01" });
  const title = h("input", { type: "text", value: e.title, required: true, pattern: ".*\\S.*", maxLength: 60, placeholder: "Dinner" });
  title.title = "Say what it was for";
  const kind = h("select", {}, ...KINDS.map((k) => h("option", { value: k, selected: k === e.kind }, KIND_NAMES[k])));
  const category = h("select", {}, ...CATEGORIES.map((c) => h("option", { value: c, selected: c === e.category }, categoryName(c))));
  const day = h("input", { type: "date", value: e.day, max: today(), required: true });

  const rows = h("div", { className: "rows" });
  const addPerson = (name = "", share: number | null = null) => {
    const who = h("input", { type: "text", value: name, placeholder: "Name", ariaLabel: "Name", maxLength: 40 });
    rows.append(h("div", { className: "person-edit" }, who, moneyInput(share, { placeholder: "Equal part", ariaLabel: "Their part in rupees" })));
    return who;
  };
  e.people.forEach((p) => addPerson(p.name, p.share));
  if (!e.people.length) addPerson();
  const mine = moneyInput(e.my_share, { placeholder: "Equal part" });
  const myPart = field("My part of the bill, in rupees", mine);
  const people = h("fieldset", {}, h("legend", {}, "People"), rows,
    h("button", { type: "button", className: "quiet", onclick: () => addPerson().focus() }, "Add a person"), myPart);
  const kindNow = () => kind.value as Kind;
  const fit = () => {
    people.hidden = !needsPerson(kindNow());
    people.dataset.parts = String(kindNow() === "split");
    myPart.hidden = kindNow() !== "split" && kindNow() !== "they_paid";
  };
  kind.onchange = fit;
  fit();

  const read = (): Line => {
    const splits = kindNow() === "split";
    const shared = splits || kindNow() === "they_paid";
    const named = !needsPerson(kindNow()) ? [] : [...rows.children].flatMap((row) => {
      const [who, share] = row.querySelectorAll("input");
      return who?.value.trim() ? [{ name: who.value.trim(), share: splits && share?.value ? Number(share.value) : null }] : [];
    });
    return {
      id: e.id, day: day.value, kind: kindNow(), amount: Number(amount.value), title: title.value.trim(),
      category: category.value as Category, people: named, heads: shared ? e.heads : null,
      my_share: shared && mine.value ? Number(mine.value) : null,
    };
  };

  openDialog(entry ? "Change entry" : "Add an entry", () => {
    const next = read();
    amount.setCustomValidity(partsProblem(next) ?? "");
    if (!amount.reportValidity()) return null;
    fresh = new Set([next.id]);
    change(name, (b) => {
      const at = b.entries.findIndex((x) => x.id === next.id);
      if (at < 0) b.entries.push(next);
      else b.entries[at] = withPaper(b.entries[at], next);
    });
    checkPaper();
    return next.id;
  },
    field("Rupees", amount), field("What for", title), field("Type", kind), people, field("Category", category), field("Day", day),
    entry !== null && h("button", {
      type: "button", className: "danger",
      onclick: () => {
        dialog.close();
        remove([e.id], `${e.title} is deleted.`);
        byId("entries-title").focus({ preventScroll: true });
      },
    }, "Delete this entry"));
  dialog.addEventListener("input", () => amount.setCustomValidity(""));
}

const MOST_NOTES = 3;
/** Notes stack, so a late one never takes away an Undo. */
function snack(text: string, undo?: () => void): void {
  const box = byId("snack");
  const note = h("div", {}, h("p", {}, text), undo !== undefined && h("button", {
    type: "button",
    onclick: () => {
      note.remove();
      undo();
      if (document.activeElement === document.body) stage.focus({ preventScroll: true });
    },
  }, "Undo"));
  box.append(note);
  if (box.children.length > MOST_NOTES) box.firstElementChild?.remove();
  setTimeout(() => note.remove(), 8_000);
}

// Example sentences

const languagePick = byId<HTMLSelectElement>("sample-language");

function renderSamples(): void {
  const picked = languagePick.value as Language | "mix";
  const from: Language[] = picked === "mix" ? ["mr-IN", "hi-IN", "en-IN"] : [picked, picked, picked];
  const list = from.map((language, i) => {
    const text = SAMPLES[language].says[i]!;
    return h("li", {}, h("button", { type: "button", onclick: () => say(text) },
      h("span", { lang: language }, text),
      language !== "en-IN" && h("small", {}, MEANING[i]!)));
  });
  list.splice(2, 0, h("li", {}, h("button", { type: "button", className: "try-bill", onclick: () => void readBill(async () => (await fetch(EXAMPLE_BILL)).blob(), true) },
    h("img", { src: EXAMPLE_BILL, alt: "", width: 48, height: 60 }),
    h("span", {}, "A dinner bill", h("small", {}, "A made-up photo, to try who had what")))));
  byId("sample-list").replaceChildren(...list);
}
const EXAMPLE_BILL = "/bill.jpg";
/** The language of the sentence to try, when none was picked. */
const exampleLanguage = () => (languagePick.value === "mix" ? "mr-IN" : (languagePick.value as Language));

languagePick.append(h("option", { value: "mix" }, "A few languages"), ...LANGUAGES.map((l) => h("option", { value: l }, SAMPLES[l].name)));
languagePick.value = LANGUAGES.find((l) => l !== "en-IN" && l.slice(0, 2) === navigator.language.slice(0, 2)) ?? "mix";

// Start

coin.onclick = press;
byId("dock").onclick = () => {
  byId("counter").scrollIntoView({ behavior: glide() });
  coin.focus({ preventScroll: true });
  if (turn.at !== "listening" && turn.at !== "thinking") press();
};
languagePick.onchange = renderSamples;
const photoPick = byId<HTMLInputElement>("photo");
photoPick.onchange = () => {
  const [photo] = photoPick.files ?? [];
  // Emptied, so the same photo can be picked again.
  if (photo) void readBill(async () => photo);
  photoPick.value = "";
};
byId<HTMLSelectElement>("month").onchange = (e) => {
  shownMonth = (e.target as HTMLSelectElement).value;
  renderSpending();
};
byId("open-settings").onclick = openSettings;
byId("add").onclick = () => openEditor(null);
byId<HTMLFormElement>("typed").onsubmit = (e) => {
  e.preventDefault();
  const text = typedText.value.trim();
  if (!text) return;
  typedText.value = "";
  // Puts a phone's keyboard away, so the answer has room.
  if (matchMedia("(pointer: coarse)").matches) typedText.blur();
  say(text);
};
for (const radio of document.querySelectorAll<HTMLInputElement>('input[name="book"]')) {
  radio.onchange = () => open(radio.value as Which);
}
// Another tab of this browser may have changed the book.
window.addEventListener("storage", () => {
  books.mine = loadMine() ?? emptyBook();
  if (which === "mine") renderBook();
});
// The floating button is for when the coin is out of sight. The coin itself can be pressed too, so half of it is enough.
new IntersectionObserver(([seen]) => { byId("dock").hidden = seen!.intersectionRatio > 0.3; }, { threshold: [0, 0.3, 1] }).observe(coin);

renderSamples();
show({ at: "idle" });
renderBook();

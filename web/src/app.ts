import type { Language } from "../../server/src/assistant.ts";
import { addDays, month, type Verdict } from "../../server/src/ledger.ts";
import type { Reply } from "../../server/src/listen.ts";
import { CATEGORIES, KINDS, type Category, type Kind } from "../../server/src/money.ts";
import {
  about, categoryName, dayText, dayTitle, detail, effectOf, exampleBook, KIND_NAMES, lastOfMonth, line, loadMine,
  needsPerson, onPaceToKeep, peopleIn, pocket, rupees, saveMine, today, type Book, type Line,
} from "./book.ts";
import { byId, h } from "./dom.ts";
import { MEANING, SAMPLES } from "./samples.ts";
import { record, Silent, Speaker, type Recording } from "./voice.ts";

// The book on screen

type Which = "example" | "mine";
const books: Record<Which, Book> = { example: exampleBook(today()), mine: loadMine() };
let which: Which = books.mine.entries.length || books.mine.settings.opening ? "mine" : "example";
const book = () => books[which];

let shownMonth = today().slice(0, 7);
let showsAllDays = false;
/** Ids of what was just logged, so the eye finds them in the list. */
let fresh = new Set<string>();

function changed(): void {
  if (which === "mine" && !saveMine(books.mine)) {
    snack("This browser won't let Mudra save. Your book will be gone when you close the page.");
  }
  renderBook();
}

function open(next: Which): void {
  which = next;
  shownMonth = today().slice(0, 7);
  showsAllDays = false;
  fresh = new Set();
  stopTurn();
  show({ at: "idle" });
  renderBook();
}

function remove(ids: string[], told: string): void {
  const from = book();
  const before = from.entries;
  from.entries = before.filter((e) => !ids.includes(e.id));
  changed();
  snack(told, () => {
    from.entries = before;
    changed();
  });
}

// One turn: hear it, understand it, then log it or answer it

type Turn =
  | { at: "idle" | "listening" }
  | { at: "thinking"; heard: string | null }
  | { at: "logged"; heard: string; entries: Line[] }
  | { at: "answered"; heard: string; text: string; language: Language; verdict: Verdict | null }
  | { at: "message"; text: string };

let turn: Turn = { at: "idle" };
let turnNumber = 0;
let recording: Recording | null = null;
let request: AbortController | null = null;
let voicePlaying = false;
let hasVoice = false;
const speaker = new Speaker((playing) => {
  voicePlaying = playing;
  renderVoice();
});

class Refused extends Error {}

function stopTurn(): void {
  turnNumber++;
  recording?.cancel();
  recording = null;
  request?.abort();
  request = null;
  speaker.forget();
  hasVoice = false;
}

async function post(path: string, body: BodyInit, json = false): Promise<Response> {
  const controller = new AbortController();
  request = controller;
  const timer = setTimeout(() => controller.abort(new DOMException("Too slow", "TimeoutError")), 40_000);
  const response = await fetch(path, {
    method: "POST", body, signal: controller.signal, ...(json && { headers: { "Content-Type": "application/json" } }),
  }).finally(() => clearTimeout(timer));
  if (response.ok) return response;
  const { error } = (await response.json().catch(() => ({}))) as { error?: string };
  throw new Refused(error ?? "failed");
}

function explain(error: unknown): string {
  if (error instanceof Silent) return "I didn't hear anything. Press the coin and try again.";
  if (error instanceof Refused) {
    switch (error.message) {
      case "used_up_today": return "Mudra has used up today's Sarvam credits. It can listen again after midnight, India time. Until then you can add entries by hand.";
      case "your_share_is_used": return "You've used your share of today's Sarvam credits. You can talk to Mudra again after midnight, India time.";
      case "slow_down": case "busy": return "Too many at once. Try again in a minute.";
      default: return "That didn't work. Try again.";
    }
  }
  if (error instanceof DOMException) {
    switch (error.name) {
      case "NotAllowedError": return "Your browser is blocking the microphone. Allow it for this page, or type below.";
      case "NotFoundError": return "I can't find a microphone. You can type below.";
      case "TimeoutError": return "That took too long. Try again.";
    }
  }
  if (!navigator.onLine) return "You're offline. Mudra needs the internet to understand you.";
  return "That didn't work. Try again.";
}

async function take(getWords: () => Promise<Blob | string | null>): Promise<void> {
  const mine = turnNumber;
  try {
    const words = await getWords();
    if (mine !== turnNumber || !words) return;
    show({ at: "thinking", heard: typeof words === "string" ? words : null });

    const into = book();
    const form = new FormData();
    const entries = into.entries.map(({ id: _, ...e }) => e);
    form.set("meta", JSON.stringify({ today: today(), entries, settings: into.settings }));
    if (typeof words === "string") form.set("text", words);
    else form.set("audio", words, `speech.${{ "audio/mp4": "m4a", "audio/ogg": "ogg" }[words.type] ?? "webm"}`);
    const reply = (await (await post("/api/listen", form)).json()) as Reply;
    if (mine !== turnNumber) return;

    if (reply.type === "nothing") {
      show({ at: "message", text: reply.heard ? `I heard "${reply.heard}", but no amount of money in it.` : explain(new Silent()) });
    } else if (reply.type === "logged") {
      const lines = reply.entries.map(line);
      into.entries.push(...lines);
      fresh = new Set(lines.map((l) => l.id));
      shownMonth = today().slice(0, 7);
      show({ at: "logged", heard: reply.heard, entries: lines });
      changed();
    } else {
      show({ at: "answered", heard: reply.heard, text: reply.text, language: reply.language, verdict: reply.verdict });
      // The answer is already on screen, so a missing voice is not an error.
      const voice = await post("/api/say", JSON.stringify({ text: reply.text, language: reply.language }), true)
        .then((r) => r.blob()).catch(() => null);
      if (mine !== turnNumber || !voice) return;
      hasVoice = true;
      await speaker.play(voice);
      renderVoice();
    }
  } catch (error) {
    if (mine === turnNumber) show({ at: "message", text: explain(error) });
  }
}

function press(): void {
  if (turn.at === "listening") return recording?.finish();
  const wasThinking = turn.at === "thinking";
  stopTurn();
  if (wasThinking) return show({ at: "idle" });
  speaker.allow();
  show({ at: "listening" });
  void take(() => {
    recording = record((level) => coin.style.setProperty("--level", level.toFixed(2)));
    return recording.audio;
  });
}

function say(text: string): void {
  stopTurn();
  speaker.allow();
  void take(async () => text);
}

// The counter: what is happening in this turn

const coin = byId<HTMLButtonElement>("coin");
const stage = byId("stage");

const COIN = {
  idle: ["Speak", "Speak"],
  listening: ["Listening", "Listening. Press when you're done"],
  thinking: ["Thinking", "Thinking. Press to cancel"],
  logged: ["Speak", "Speak"],
  answered: ["Speak", "Speak"],
  message: ["Speak", "Speak"],
} as const;

function show(next: Turn): void {
  turn = next;
  const [label, name] = COIN[next.at];
  coin.dataset.state = next.at;
  coin.setAttribute("aria-label", name);
  byId("coin-label").textContent = label;
  byId("samples").hidden = next.at !== "idle";
  stage.replaceChildren(...stageFor(next));
  renderVoice();
}

const heard = (text: string) => h("p", { className: "heard" }, `"${text}"`);

function stageFor(t: Turn): HTMLElement[] {
  switch (t.at) {
    case "idle":
      return [
        h("h1", {}, "Ask before you buy"),
        h("p", { className: "lead" }, "Say what you spent, lent or earned, in any of 11 languages. Mudra keeps the book, so it can tell you what you can afford."),
      ];
    case "listening":
      return [h("p", { className: "big" }, "Go on, I'm listening"), h("p", { className: "lead" }, "It stops when you go quiet.")];
    case "thinking":
      return t.heard ? [heard(t.heard)] : [h("p", { className: "big" }, "One moment")];
    case "logged":
      return [
        heard(t.heard),
        h("ul", { className: "logged" }, ...t.entries.map((e) =>
          h("li", {},
            h("span", { className: "big" }, `${e.title} ${rupees(effectOf(e).in || effectOf(e).out || effectOf(e).spend)}`),
            h("span", {}, [detail(e), e.day === today() ? null : dayTitle(e.day)].filter(Boolean).join(". ") || "In the book")))),
        h("p", { className: "after" }, h("button", {
          type: "button", className: "on-gold",
          onclick: () => {
            remove(t.entries.map((e) => e.id), "Taken out of the book.");
            show({ at: "idle" });
          },
        }, "Undo"), tryAnother()),
      ];
    case "answered":
      return [
        heard(t.heard),
        h("p", { className: "big answer", lang: t.language }, t.text),
        ...(t.verdict ? [working(t.verdict)] : []),
        h("p", { className: "after" }, h("button", {
          type: "button", className: "on-gold", id: "voice", hidden: true,
          onclick: () => { if (voicePlaying) speaker.stop(); else void speaker.again(); },
        }), tryAnother()),
      ];
    case "message":
      return [h("p", { className: "big" }, t.text), h("p", { className: "after" }, tryAnother())];
  }
}

const tryAnother = () => h("button", {
  type: "button", className: "on-gold",
  onclick: () => { stopTurn(); show({ at: "idle" }); },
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
  const row = (name: string, paise: number, className = "") =>
    h("tr", { className }, h("th", { scope: "row" }, name), h("td", {}, about(paise).replace("-", "−")));
  return h("table", { className: "working" },
    h("caption", { className: "unseen" }, "How Mudra worked it out"),
    h("tbody", {},
      row("In hand now", v.inHand),
      row("If you buy it", -v.price),
      row("Your usual spending until month end", -v.restOfMonth),
      row(`Left on ${dayText(end, { day: "numeric", month: "long" })}`, v.left, "sum"),
      v.goal > 0 && row("Your savings goal", v.goal)));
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
  const pace = keep === null ? null
    : keep < 0 ? `At this pace you'll spend ${about(-keep)} more than you earn this month.`
    : !goal ? `At this pace you'll keep ${about(keep)} this month.`
    : keep >= goal ? `At this pace you'll keep ${about(keep)} this month, enough for your ${about(goal)} goal.`
    : `At this pace you'll keep ${about(keep)} this month, ${about(goal - keep)} short of your goal.`;
  const figure = (name: string, paise: number) => h("div", {}, h("dt", {}, name), h("dd", {}, about(paise)));
  byId("hand").replaceChildren(
    h("dl", {},
      h("div", { className: "in-hand" }, h("dt", {}, "In hand"), h("dd", {}, rupees(pocket(b.entries, b.settings)).replace("-", "−"))),
      figure("Spent this month", m.now.spend),
      figure("Earned this month", m.now.income)),
    ...(pace ? [h("p", {}, pace)] : []),
    ...(!b.entries.length && !b.settings.opening ? [h("p", {}, "Start with the money you have now, so Mudra's advice is right. ",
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
        const from = book();
        from.entries.push(settled);
        fresh = new Set([settled.id]);
        changed();
        snack(paise > 0 ? `${name} paid you ${rupees(paise)}.` : `You paid ${name} ${rupees(-paise)}.`, () => {
          from.entries = from.entries.filter((e) => e !== settled);
          changed();
        });
      },
    }, paise > 0 ? `${name} paid me back` : `I paid ${name} back`));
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
  const rows = (Object.entries(now.categories) as [Category, number][]).sort(([, x], [, y]) => y - x);
  if (!rows.length) return byId("spending").replaceChildren(h("p", { className: "empty" }, "Nothing spent yet."));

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
        h("td", { className: "track", aria: { hidden: "true" } }, h("div", {}, bar, compares && then > 0 && tick)),
        h("td", { role: "cell", className: "now" }, about(paise)),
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
      },
    }, `Show all ${days.length} days`)] : []),
  );
}

function entryRow(e: Line): HTMLElement {
  const x = effectOf(e);
  const more = detail(e);
  return h("button", {
    type: "button", className: fresh.has(e.id) ? "entry fresh" : "entry", onclick: () => openEditor(e),
  },
    h("span", {}, e.title, more && h("small", {}, more)),
    h("span", { className: x.in ? "amount in" : "amount" }, x.in ? `+${rupees(x.in)}` : rupees(x.out || x.spend)));
}

// Dialogs

const dialog = byId<HTMLDialogElement>("dialog");
const field = (name: string, control: HTMLElement) => h("label", { className: "field" }, h("span", {}, name), control);
const moneyInput = (rupeeValue: number | null, more: Partial<HTMLInputElement> = {}) => h("input", {
  type: "number", inputMode: "decimal", min: "0", step: "0.01", value: rupeeValue === null ? "" : String(rupeeValue), ...more,
});

function openDialog(title: string, save: () => void, ...body: (HTMLElement | false)[]): void {
  dialog.replaceChildren(h("form", {
    method: "dialog",
    onsubmit: () => save(),
  },
    h("h2", { id: "dialog-title" }, title),
    ...body,
    h("p", { className: "actions" },
      h("button", { type: "button", className: "quiet", onclick: () => dialog.close() }, "Cancel"),
      h("button", { type: "submit", className: "main" }, "Save"))));
  dialog.showModal();
}

function openSettings(): void {
  const { settings } = book();
  const opening = moneyInput(settings.opening || null, { placeholder: "0", step: "1" });
  const goal = moneyInput(settings.goal || null, { placeholder: "0", step: "1" });
  openDialog("Settings", () => {
    settings.opening = Number(opening.value) || 0;
    settings.goal = Number(goal.value) || 0;
    changed();
  },
    field("Money you started with, in rupees", opening),
    field("Save each month, in rupees", goal),
    book().entries.length > 0 && h("button", {
      type: "button", className: "danger",
      onclick: () => {
        dialog.close();
        remove(book().entries.map((e) => e.id), "Every entry is deleted.");
      },
    }, "Delete every entry"));
}

function openEditor(entry: Line | null): void {
  const e: Line = entry ?? line({
    day: today(), kind: "spent", amount: 0, title: "", category: "food", people: [], heads: null, my_share: null,
  });
  const amount = moneyInput(e.amount || null, { required: true, min: "0.01" });
  const title = h("input", { type: "text", value: e.title, required: true, maxLength: 60, placeholder: "Dinner" });
  const kind = h("select", {}, ...KINDS.map((k) => h("option", { value: k, selected: k === e.kind }, KIND_NAMES[k])));
  const category = h("select", {}, ...CATEGORIES.map((c) => h("option", { value: c, selected: c === e.category }, categoryName(c))));
  const day = h("input", { type: "date", value: e.day, max: today(), required: true });

  const rows = h("div", { className: "rows" });
  const addPerson = (name = "", share: number | null = null) => rows.append(h("div", { className: "person-edit" },
    h("input", { type: "text", value: name, placeholder: "Name", ariaLabel: "Name", maxLength: 40 }),
    moneyInput(share, { placeholder: "Equal part", ariaLabel: "Their part in rupees" })));
  e.people.forEach((p) => addPerson(p.name, p.share));
  if (!e.people.length) addPerson();
  const people = h("fieldset", {}, h("legend", {}, "People"), rows,
    h("button", { type: "button", className: "quiet", onclick: () => addPerson() }, "Add a person"));
  const fit = () => {
    people.hidden = !needsPerson(kind.value as Kind);
    people.dataset.parts = String(kind.value === "split");
  };
  kind.onchange = fit;
  fit();

  openDialog(entry ? "Change entry" : "Add an entry", () => {
    const named = !needsPerson(kind.value as Kind) ? [] : [...rows.children].flatMap((row) => {
      const [name, share] = row.querySelectorAll("input");
      return name?.value.trim()
        ? [{ name: name.value.trim(), share: kind.value === "split" && share?.value ? Number(share.value) : null }] : [];
    });
    const shares = kind.value === "split" || kind.value === "they_paid";
    Object.assign(e, {
      amount: Number(amount.value), title: title.value.trim(), kind: kind.value, category: category.value, day: day.value,
      people: named, heads: shares ? e.heads : null, my_share: shares ? e.my_share : null,
    });
    if (!entry) book().entries.push(e);
    fresh = new Set([e.id]);
    changed();
  },
    field("Rupees", amount), field("What for", title), field("Type", kind), people, field("Category", category), field("Day", day),
    entry !== null && h("button", {
      type: "button", className: "danger",
      onclick: () => {
        dialog.close();
        remove([e.id], `${e.title} is deleted.`);
      },
    }, "Delete this entry"));
}

let snackTimer = 0;
function snack(text: string, undo?: () => void): void {
  const box = byId("snack");
  const hide = () => box.replaceChildren();
  clearTimeout(snackTimer);
  box.replaceChildren(h("p", {}, text), ...(undo ? [h("button", {
    type: "button",
    onclick: () => {
      hide();
      undo();
    },
  }, "Undo")] : []));
  snackTimer = window.setTimeout(hide, 8_000);
}

// Example sentences

const languagePick = byId<HTMLSelectElement>("sample-language");
const LANGUAGES = Object.keys(SAMPLES) as Language[];

function renderSamples(): void {
  const picked = languagePick.value as Language | "mix";
  const from: Language[] = picked === "mix" ? ["mr-IN", "hi-IN", "en-IN"] : [picked, picked, picked];
  byId("sample-list").replaceChildren(...from.map((language, i) => {
    const text = SAMPLES[language].says[i]!;
    return h("li", {}, h("button", { type: "button", onclick: () => say(text) },
      h("span", { lang: language }, text),
      language !== "en-IN" && h("small", {}, MEANING[i]!)));
  }));
}

languagePick.append(h("option", { value: "mix" }, "A few languages"), ...LANGUAGES.map((l) => h("option", { value: l }, SAMPLES[l].name)));
languagePick.value = LANGUAGES.find((l) => l !== "en-IN" && l.slice(0, 2) === navigator.language.slice(0, 2)) ?? "mix";

// Start

coin.onclick = press;
byId("dock").onclick = () => {
  byId("counter").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  if (turn.at !== "listening") press();
};
languagePick.onchange = renderSamples;
byId<HTMLSelectElement>("month").onchange = (e) => {
  shownMonth = (e.target as HTMLSelectElement).value;
  renderSpending();
};
byId("open-settings").onclick = openSettings;
byId("add").onclick = () => openEditor(null);
byId<HTMLFormElement>("typed").onsubmit = (e) => {
  e.preventDefault();
  const input = byId<HTMLInputElement>("typed-text");
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  say(text);
};
for (const radio of document.querySelectorAll<HTMLInputElement>('input[name="book"]')) {
  radio.onchange = () => open(radio.value as Which);
}
// Another tab of this browser may have changed the book.
window.addEventListener("storage", () => {
  books.mine = loadMine();
  if (which === "mine") renderBook();
});
new IntersectionObserver(([seen]) => { byId("dock").hidden = seen!.isIntersecting; }).observe(coin);

renderSamples();
show({ at: "idle" });
renderBook();

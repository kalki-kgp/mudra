const BASE = "https://api.sarvam.ai";

export class SarvamError extends Error {
  readonly status: number;
  constructor(status: number, detail: string) {
    super(`Sarvam ${status}: ${detail}`);
    this.status = status;
  }
}

/** Without a body it only asks. */
async function call(key: string, path: string, body?: BodyInit, json = false): Promise<unknown> {
  const res = await fetch(BASE + path, {
    method: body ? "POST" : "GET",
    headers: { "api-subscription-key": key, ...(json ? { "Content-Type": "application/json" } : {}) },
    body,
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) throw new SarvamError(res.status, (await res.text()).slice(0, 300));
  return res.json();
}

export interface Transcript {
  text: string;
  language: string | null;
}

/** Saaras: speech in any Indian language, mixed freely with English. */
export async function transcribe(key: string, audio: Blob, name: string): Promise<Transcript> {
  const form = new FormData();
  form.set("model", "saaras:v4");
  form.set("mode", "codemix");
  form.set("file", audio, name);
  const r = (await call(key, "/speech-to-text", form)) as {
    transcript?: string;
    language_code?: string | null;
  };
  return { text: (r.transcript ?? "").trim(), language: r.language_code ?? null };
}

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}
export interface Message {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
}
/** A question about a photo, for the models that can see. */
export interface Shown {
  role: "user";
  content: ({ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } })[];
}
export interface ChatOptions {
  model: string;
  messages: (Message | Shown)[];
  max_tokens: number;
  reasoning_effort?: string | null;
  response_format?: unknown;
  tools?: unknown[];
  tool_choice?: unknown;
}

/** "ோ" and "য়" can be stored as one sign or as two. A quote is only found in a sentence when both are stored the same way. */
export const oneWay = (text: string) => text.normalize("NFC");

export async function chat(key: string, options: ChatOptions): Promise<Message> {
  const r = (await call(
    key, "/v2/chat/completions", JSON.stringify({ temperature: 0, ...options }), true,
  )) as { choices?: { message: Message }[] };
  const message = r.choices?.[0]?.message;
  if (!message) throw new SarvamError(502, "empty reply");
  return { ...message, ...(message.content && { content: oneWay(message.content) }) };
}

/** Bulbul: returns MP3 audio as base64. */
export async function speak(key: string, text: string, language: string, speaker: string): Promise<string> {
  const r = (await call(key, "/text-to-speech", JSON.stringify({
    text, language_code: language, model: "bulbul:v4-flash", speaker,
    output_audio_codec: "mp3", speech_sample_rate: 24000,
  }), true)) as { audios?: string[] };
  const audio = r.audios?.[0];
  if (!audio) throw new SarvamError(502, "no audio");
  return audio;
}

const pause = (ms: number) => new Promise((go) => setTimeout(go, ms));
/** Most photos take 3 to 5 seconds. */
const LONGEST_READ = 18_000;

/** Document AI: finds the fields of a schema on a photo of one page. */
export async function extract(key: string, photo: Blob, schema: object): Promise<unknown> {
  const form = new FormData();
  form.set("file", photo, photo.type === "image/png" ? "page.png" : "page.jpg");
  form.set("schema", JSON.stringify(schema));
  const { job_id } = (await call(key, "/doc-ai/v1/job/extract", form)) as { job_id?: string };
  if (!job_id) throw new SarvamError(502, "no job");
  const job = `/doc-ai/v1/job/${encodeURIComponent(job_id)}`;
  const end = Date.now() + LONGEST_READ;
  for (let wait = 1_800; Date.now() + wait < end; wait = 700) {
    await pause(wait);
    const { status } = (await call(key, `${job}/status`)) as { status?: string };
    if (status === "completed" || status === "partially_completed") return ((await call(key, `${job}/results`)) as { result?: unknown }).result;
    if (status === "failed" || status === "rejected") throw new SarvamError(502, `the photo was ${status}`);
  }
  throw new SarvamError(504, "reading the photo took too long");
}

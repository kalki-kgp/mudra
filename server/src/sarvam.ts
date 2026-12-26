const BASE = "https://api.sarvam.ai";

export class SarvamError extends Error {
  readonly status: number;
  constructor(status: number, detail: string) {
    super(`Sarvam ${status}: ${detail}`);
    this.status = status;
  }
}

async function call(key: string, path: string, body: BodyInit, json: boolean): Promise<unknown> {
  const res = await fetch(BASE + path, {
    method: "POST",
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
  const r = (await call(key, "/speech-to-text", form, false)) as {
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
export interface ChatOptions {
  model: string;
  messages: Message[];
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

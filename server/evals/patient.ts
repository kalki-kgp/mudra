// Sarvam allows so many calls a minute. That says nothing about a model, so a refused call is sent again.
// Without this, half of a graded list would be answered by the backup model. Refused calls count too, so all of them wait together.
// BACKUP=1 grades the backup model instead. It answers most people on a busy day, because the first one takes about ten calls a minute.
import { BACKUP_ENGINE, DEFAULT_ENGINE } from "../src/understand.ts";

const send = globalThis.fetch;
const swapped = (body: unknown) => (process.env.BACKUP && typeof body === "string" ? body.replace(`"model":"${DEFAULT_ENGINE.model}"`, `"model":"${BACKUP_ENGINE.model}"`) : body) as BodyInit;
const pause = (ms: number) => new Promise((go) => setTimeout(go, ms));
let free = 0;
globalThis.fetch = async (url, init) => {
  for (let tries = 0; ; tries++) {
    while (performance.now() < free) await pause(free - performance.now() + Math.random() * 1_000);
    const reply = await send(url, { ...init, ...(init?.body && { body: swapped(init.body) }), signal: AbortSignal.timeout(25_000) });
    if (reply.status !== 429 || tries === 30) return reply;
    free = performance.now() + (Number(reply.headers.get("retry-after")) || 5) * 1_000;
  }
};

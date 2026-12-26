// Sarvam allows so many calls a minute. That says nothing about a model, so a refused call waits here and tries
// again. Without this, half of a graded list would be answered by the backup model.
const send = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  for (let tries = 0; ; tries++) {
    const reply = await send(url, { ...init, signal: AbortSignal.timeout(25_000) });
    if (reply.status !== 429 || tries === 15) return reply;
    await new Promise((go) => setTimeout(go, 4_000 + Math.random() * 4_000));
  }
};

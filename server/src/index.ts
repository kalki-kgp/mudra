import { readBill } from "./bill.ts";
import { price } from "./budget.ts";
import { BadRequest, listen, readPhoto, readRequest, readSpeech, say } from "./listen.ts";
import { charge, type MeterEnv } from "./meter.ts";
import { SarvamError } from "./sarvam.ts";

export { Meter } from "./meter.ts";

interface Env extends MeterEnv {
  SARVAM_API_KEY: string;
  LIMIT: RateLimit;
}

const fail = (status: number, error: string) => Response.json({ error }, { status });

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith("/api/")) return fail(404, "not_found");
    if (request.method !== "POST") return fail(405, "post_only");
    // Another website may not spend our credits through its visitors' browsers.
    if (request.headers.get("sec-fetch-site") === "cross-site") return fail(403, "other_site");
    const ip = request.headers.get("cf-connecting-ip") ?? "local";
    if (!(await env.LIMIT.limit({ key: ip })).success) return fail(429, "slow_down");
    try {
      if (pathname === "/api/listen") {
        const said = await readRequest(await request.formData());
        const no = await charge(env, ip, price.words + (said.paper || said.entries.some((e) => e.paper) ? price.bills : 0) + (said.audio ? price.speech(said.audio.size) : 0));
        return no ? fail(429, no) : Response.json(await listen(env.SARVAM_API_KEY, said));
      }
      if (pathname === "/api/bill") {
        const { photo, today } = await readPhoto(await request.formData());
        const no = await charge(env, ip, price.photo);
        if (no) return fail(429, no);
        const read = await readBill(env.SARVAM_API_KEY, photo, today);
        return Response.json(typeof read === "string" ? { bill: null, why: read } : { bill: read });
      }
      if (pathname === "/api/say") {
        const speech = readSpeech(await request.json());
        const no = await charge(env, ip, price.voice(speech.text.length));
        if (no) return fail(429, no);
        const audio = await say(env.SARVAM_API_KEY, speech);
        return new Response(audio, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
      }
      return fail(404, "not_found");
    } catch (error) {
      if (error instanceof BadRequest || error instanceof SyntaxError || error instanceof TypeError) {
        return fail(400, error.message);
      }
      console.error(error);
      return fail(502, error instanceof SarvamError && error.status === 429 ? "busy" : "sarvam_failed");
    }
  },
} satisfies ExportedHandler<Env>;

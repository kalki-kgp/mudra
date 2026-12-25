import { BadRequest, listen, readRequest, say } from "./listen.ts";
import { SarvamError } from "./sarvam.ts";

interface Env {
  SARVAM_API_KEY: string;
  LIMIT: RateLimit;
}

const fail = (status: number, error: string) => Response.json({ error }, { status });

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith("/api/")) return fail(404, "not_found");
    if (request.method !== "POST") return fail(405, "post_only");
    const ip = request.headers.get("cf-connecting-ip") ?? "local";
    if (!(await env.LIMIT.limit({ key: ip })).success) return fail(429, "slow_down");
    try {
      if (pathname === "/api/listen") {
        return Response.json(await listen(env.SARVAM_API_KEY, await readRequest(await request.formData())));
      }
      if (pathname === "/api/say") {
        const audio = await say(env.SARVAM_API_KEY, await request.json());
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

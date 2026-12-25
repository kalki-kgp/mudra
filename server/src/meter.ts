import { DurableObject } from "cloudflare:workers";
import { dayInIndia, refusal, type Limits, type Refusal } from "./budget.ts";

/** One object per day. It runs one call at a time, so two visitors can't both take the last credit. */
export class Meter extends DurableObject {
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as Cloudflare.Env);
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS spent (visitor TEXT PRIMARY KEY, paise REAL NOT NULL)");
  }

  async take(visitor: string, cost: number, limits: Limits): Promise<Refusal | null> {
    const { sql } = this.ctx.storage;
    const { everyone, one } = sql.exec<{ everyone: number; one: number }>(
      `SELECT COALESCE(SUM(paise), 0) AS everyone,
              COALESCE(SUM(CASE WHEN visitor = ? THEN paise END), 0) AS one FROM spent`, visitor,
    ).one();
    const no = refusal(everyone, one, cost, limits);
    if (no) return no;
    sql.exec(
      "INSERT INTO spent VALUES (?, ?) ON CONFLICT (visitor) DO UPDATE SET paise = paise + excluded.paise",
      visitor, cost,
    );
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + 2 * 86_400_000);
    return null;
  }

  /** Two days later nobody needs the day's counts. */
  override async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}

export interface MeterEnv {
  METER: DurableObjectNamespace<Meter>;
  DAY_CREDITS: number;
  VISITOR_CREDITS: number;
}

/** Visitors are told apart by a hash that changes every day, so no address is stored. */
export async function charge(env: MeterEnv, ip: string, cost: number): Promise<Refusal | null> {
  const day = dayInIndia(Date.now());
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${day} ${ip}`));
  const visitor = [...new Uint8Array(hash, 0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return env.METER.getByName(day).take(visitor, cost, { day: env.DAY_CREDITS, visitor: env.VISITOR_CREDITS });
}

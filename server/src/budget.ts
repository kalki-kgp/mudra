// Keeps the public link from spending all the Sarvam credits in one day.

/** Paise per call. 100 paise is one Sarvam credit. Each is a little above Sarvam's price. */
export const price = {
  /** The language models behind one sentence. Most cost 5, and a correction in a very long book up to 18. */
  words: 20,
  /** With bills in the book, one more call to see which one is meant, and one for each bill in the sentence. */
  bills: 15,
  /** Document AI is 100 paise a page. The model that checks a page that doesn't add up takes less than 5. */
  photo: 105,
  /** Saaras is 49 paise a minute. Phones record speech at 4 kB a second or more. */
  speech: (bytes: number) => Math.min(30, bytes / 4000) * (49 / 60),
  /** Bulbul is 200 paise for 1,000 characters. */
  voice: (characters: number) => characters * 0.2,
};

export interface Limits {
  /** Credits everyone together may use in a day. */
  day: number;
  /** Credits one visitor may use in a day, so one person cannot take it all. */
  visitor: number;
}

export type Refusal = "used_up_today" | "your_share_is_used";

/** Spent amounts and the cost of this call are in paise. null means go ahead. */
export function refusal(byAll: number, byVisitor: number, cost: number, limits: Limits): Refusal | null {
  if (byAll + cost > limits.day * 100) return "used_up_today";
  if (byVisitor + cost > limits.visitor * 100) return "your_share_is_used";
  return null;
}

/** The limit starts again at midnight in India, wherever the server runs. */
export const dayInIndia = (now: number) => new Date(now + 5.5 * 3_600_000).toISOString().slice(0, 10);

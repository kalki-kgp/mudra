/** One earlier turn, so "make it 800" and "when can I buy them?" make sense. */
export interface Turn {
  said: string;
  reply: string;
}

/** How a reply begins once the payment it wrote down has been undone. */
export const TAKEN_BACK = "Taken back.";
